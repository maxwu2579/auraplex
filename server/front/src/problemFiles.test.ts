// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/consistent-type-assertions */
import type { Blob, MeasureContext, Ref, WorkspaceIds } from '@hcengineering/core'
import type { StorageAdapter } from '@hcengineering/storage'
import { mkdtemp, readFile, rmdir, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { decryptProblemFile, encryptProblemFile, problemFileOverhead, problemFileType } from './problemFiles'

test.each([Buffer.from('Fixture attachment\n假数据'), Buffer.alloc(0)])(
  'encrypts and restores a fake problem attachment',
  async (content) => {
    const workspace = { uuid: 'fixture-workspace' } as WorkspaceIds
    const id = 'problem-file-fixture' as Ref<Blob>
    const secret = 'unit-test-only'
    const encrypted = await encryptProblemFile(content, workspace.uuid, id, secret).toArray()
    const bytes = Buffer.concat(encrypted)
    expect(bytes.length).toBe(content.length + problemFileOverhead)
    expect(bytes).not.toEqual(content)
    const storage = {
      partial: async (_ctx: unknown, _ws: unknown, _id: unknown, offset: number, length: number) =>
        Readable.from([bytes.subarray(offset, offset + length)])
    } as unknown as StorageAdapter
    const file = { _id: id, size: bytes.length, contentType: problemFileType } as Blob
    const ctx = {} as MeasureContext
    const dir = await mkdtemp(join(tmpdir(), 'auraplex-problem-test-'))
    const output = join(dir, 'fake')
    const invalid = join(dir, 'invalid')
    try {
      await decryptProblemFile(storage, ctx, workspace, file, output, secret)
      expect(await readFile(output)).toEqual(content)
      await expect(
        decryptProblemFile(storage, ctx, workspace, { ...file, _id: 'other-fake' as Ref<Blob> }, invalid, secret)
      ).rejects.toThrow()
    } finally {
      await unlink(invalid).catch(() => {})
      await unlink(output).catch(() => {})
      await rmdir(dir)
    }
  }
)
