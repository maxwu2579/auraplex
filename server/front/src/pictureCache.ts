// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// Keeps small, unprotected pictures in Redis. It is optional: without an address, or while Redis is
// away or slow, pictures come from the storage as before. Who may see a picture is checked before this is asked.
import { createClient, RESP_TYPES } from '@redis/client'

export interface CachedPicture {
  contentType: string
  etag: string
  modifiedOn: number
  data: Buffer
}

/** The commands used here and by the TV pairing, so the tests need no server. */
export interface PictureStore {
  get: (key: string) => Promise<Buffer | null>
  set: (key: string, value: Buffer, seconds: number) => Promise<void>
  /** Only when the key is free; false otherwise. */
  add: (key: string, value: Buffer, seconds: number) => Promise<boolean>
  /** Reads and removes in one step. */
  take: (key: string) => Promise<Buffer | null>
}

export interface PictureCache {
  get: (key: string) => Promise<CachedPicture | undefined>
  set: (key: string, picture: CachedPicture) => void
}

/** Only small pictures: a phone photo in full size does not belong in memory. */
export const maxCachedPicture = 256 * 1024
const keepSeconds = 24 * 60 * 60
const prefix = 'auraplex:picture:'

export function pictureKey (workspace: string, file: string, size: number, format: string): string {
  return [workspace, encodeURIComponent(file), size, format].join('/')
}

function encode ({ data, ...head }: CachedPicture): Buffer {
  return Buffer.concat([Buffer.from(JSON.stringify(head) + '\n'), data])
}

function decode (value: Buffer): CachedPicture | undefined {
  const end = value.indexOf(10)
  if (end < 0) return undefined
  const { contentType, etag, modifiedOn } = JSON.parse(value.subarray(0, end).toString())
  if (
    typeof contentType !== 'string' ||
    !contentType.startsWith('image/') ||
    typeof etag !== 'string' ||
    typeof modifiedOn !== 'number'
  ) {
    return undefined
  }
  return { contentType, etag, modifiedOn, data: value.subarray(end + 1) }
}

export function createPictureCache (store: Pick<PictureStore, 'get' | 'set'> | undefined, timeout = 200): PictureCache {
  return {
    get: async (key) => {
      if (store === undefined) return undefined
      let timer: NodeJS.Timeout | undefined
      try {
        const late = new Promise<null>((resolve) => {
          timer = setTimeout(() => {
            resolve(null)
          }, timeout)
        })
        const value = await Promise.race([store.get(prefix + key), late])
        return value === null ? undefined : decode(value)
      } catch {
        return undefined
      } finally {
        clearTimeout(timer)
      }
    },
    set: (key, picture) => {
      if (store === undefined || picture.data.length > maxCachedPicture) return
      store.set(prefix + key, encode(picture), keepSeconds).catch(() => {})
    }
  }
}

/** The address may hold a password: it is never logged. */
export function connectPictureStore (url: string | undefined, log: (message: string) => void): PictureStore | undefined {
  if (url === undefined || url === '') return undefined
  try {
    const client = createClient({
      url,
      // Fail at once instead of queueing while Redis is away.
      disableOfflineQueue: true,
      socket: { connectTimeout: 3000, reconnectStrategy: (retries) => Math.min(1000 * (retries + 1), 30_000) }
    })
    let away = false
    client.on('ready', () => {
      away = false
      log('picture cache connected')
    })
    client.on('error', (err: any) => {
      if (!away) {
        log('picture cache unavailable, pictures come from the storage: ' + String(err?.code ?? err?.name ?? 'error'))
      }
      away = true
    })
    client.connect().catch(() => {})
    const buffers = client.withTypeMapping({ [RESP_TYPES.BLOB_STRING]: Buffer })
    return {
      get: async (key) => (await buffers.get(key)) as unknown as Buffer | null,
      set: async (key, value, seconds) => {
        await client.set(key, value, { expiration: { type: 'EX', value: seconds } })
      },
      add: async (key, value, seconds) =>
        (await client.set(key, value, { condition: 'NX', expiration: { type: 'EX', value: seconds } })) !== null,
      take: async (key) => (await buffers.getDel(key)) as unknown as Buffer | null
    }
  } catch {
    log('picture cache address is not valid')
    return undefined
  }
}
