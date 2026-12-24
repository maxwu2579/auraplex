// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Blob, MeasureContext, WorkspaceIds } from '@hcengineering/core'
import { getMetadata } from '@hcengineering/platform'
import serverToken from '@hcengineering/server-token'
import type { StorageAdapter } from '@hcengineering/storage'
import type { Request, Response } from 'express'
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdtemp, rmdir, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export const problemFilePrefix = 'problem-file-'
export const problemFileType = 'application/x-auraplex-problem-file'
const nonceSize = 12
const tagSize = 16
export const problemFileOverhead = nonceSize + tagSize

function key (secret: string): Buffer {
  return createHmac('sha256', secret).update('auraplex-problem-attachments-v1').digest()
}

function secret (): string {
  const value = getMetadata(serverToken.metadata.Secret)
  if (value === undefined || value === '') throw new Error('Problem file secret is not configured')
  return value
}

function associatedData (workspace: string, file: string): Buffer {
  return Buffer.from(JSON.stringify([workspace, file]))
}

export function encryptProblemFile (
  input: AsyncIterable<Buffer> | Buffer,
  workspace: string,
  file: string,
  serverSecret = secret()
): Readable {
  const nonce = randomBytes(nonceSize)
  const cipher = createCipheriv('aes-256-gcm', key(serverSecret), nonce)
  cipher.setAAD(associatedData(workspace, file))
  async function * parts (): AsyncGenerator<Buffer> {
    yield nonce
    const chunks = Buffer.isBuffer(input) ? [input] : input
    for await (const chunk of chunks) yield cipher.update(chunk)
    yield cipher.final()
    yield cipher.getAuthTag()
  }
  return Readable.from(parts())
}

async function header (stream: AsyncIterable<Buffer>, length: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > length) throw new Error('Unexpected problem file header size')
    chunks.push(chunk)
  }
  if (size !== length) throw new Error('Incomplete problem file header')
  return Buffer.concat(chunks)
}

export async function decryptProblemFile (
  storage: StorageAdapter,
  ctx: MeasureContext,
  workspace: WorkspaceIds,
  file: Blob,
  output: string,
  serverSecret = secret()
): Promise<void> {
  const size = file.size - problemFileOverhead
  if (file.contentType !== problemFileType || size < 0) throw new Error('Invalid protected problem file')
  const [nonce, tag] = await Promise.all([
    storage.partial(ctx, workspace, file._id, 0, nonceSize).then(async (stream) => await header(stream, nonceSize)),
    storage
      .partial(ctx, workspace, file._id, file.size - tagSize, tagSize)
      .then(async (stream) => await header(stream, tagSize))
  ])
  const decipher = createDecipheriv('aes-256-gcm', key(serverSecret), nonce)
  decipher.setAAD(associatedData(workspace.uuid, file._id))
  decipher.setAuthTag(tag)
  const stream = size === 0 ? Readable.from([]) : await storage.partial(ctx, workspace, file._id, nonceSize, size)
  await pipeline(stream, decipher, createWriteStream(output, { mode: 0o600, flags: 'wx' }))
}

export async function downloadProblemFile (
  storage: StorageAdapter,
  ctx: MeasureContext,
  workspace: WorkspaceIds,
  file: Blob,
  req: Request,
  res: Response
): Promise<void> {
  if (file.contentType !== problemFileType || file.size < problemFileOverhead) {
    res.status(404).end()
    return
  }
  res.attachment(decodeURIComponent(basename(req.path)))
  res.setHeader('Content-Type', 'application/octet-stream')
  res.setHeader('Content-Security-Policy', "default-src 'none';")
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', file.size - problemFileOverhead)
    res.end()
    return
  }
  // Authenticate the entire file before serving it. HulyLake and other blob
  // endpoints can only retrieve ciphertext, even with a valid workspace token.
  const dir = await mkdtemp(join(tmpdir(), 'auraplex-problem-'))
  const output = join(dir, 'attachment')
  try {
    await decryptProblemFile(storage, ctx, workspace, file, output)
    await new Promise<void>((resolve, reject) => {
      res.sendFile(output, { acceptRanges: false, cacheControl: false, lastModified: false }, (err) => {
        if (err != null) reject(err)
        else resolve()
      })
    })
  } finally {
    await unlink(output).catch(() => {})
    await rmdir(dir).catch(() => {})
  }
}
