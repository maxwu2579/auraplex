// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// TVs waiting to be connected. With Redis every front instance sees them; without it they are kept in
// memory, which is enough for a single instance.
import { randomBytes, randomInt } from 'crypto'
import type { PictureStore } from './pictureCache'

export interface TvTarget {
  workspace: string
  key: string
}
export interface Pairings {
  /** Undefined when there is no room for another waiting TV. */
  create: () => Promise<{ id: string, code: string } | undefined>
  /** Undefined: unknown or expired. The target is handed out once. */
  collect: (id: string) => Promise<{ target?: TvTarget } | undefined>
  /** False: no TV waits with this code. */
  claim: (code: string, target: TvTarget) => Promise<boolean>
}
export type PairingStore = Pick<PictureStore, 'get' | 'set' | 'add' | 'take'>

export const pairSeconds = 10 * 60
const maxInMemory = 10_000
const prefix = 'auraplex:tv:'

/** The few commands of Redis that are needed here, for a front that runs alone. */
export function memoryStore (): PairingStore {
  const entries = new Map<string, { expires: number, value: Buffer }>()
  const read = (key: string): Buffer | null => {
    const found = entries.get(key)
    if (found === undefined) return null
    if (found.expires > Date.now()) return found.value
    entries.delete(key)
    return null
  }
  const write = (key: string, value: Buffer, seconds: number): void => {
    entries.set(key, { expires: Date.now() + seconds * 1000, value })
  }
  return {
    get: async (key) => read(key),
    set: async (key, value, seconds) => {
      write(key, value, seconds)
    },
    add: async (key, value, seconds) => {
      if (entries.size >= maxInMemory) {
        const now = Date.now()
        for (const [id, it] of entries) if (it.expires <= now) entries.delete(id)
        if (entries.size >= maxInMemory) return false
      }
      if (read(key) !== null) return false
      write(key, value, seconds)
      return true
    },
    take: async (key) => {
      const value = read(key)
      entries.delete(key)
      return value
    }
  }
}

export function createPairings (store: PairingStore = memoryStore()): Pairings {
  const codeKey = (code: string): string => prefix + 'code:' + code
  const idKey = (id: string): string => prefix + 'id:' + id
  const waiting = Buffer.from('{}')
  return {
    create: async () => {
      const id = randomBytes(24).toString('hex')
      for (let attempt = 0; attempt < 20; attempt++) {
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
        if (!(await store.add(codeKey(code), Buffer.from(id), pairSeconds))) continue
        await store.set(idKey(id), waiting, pairSeconds)
        return { id, code }
      }
    },
    collect: async (id) => {
      if (!/^[0-9a-f]{48}$/.test(id)) return undefined
      const value = await store.get(idKey(id))
      if (value === null) return undefined
      const { workspace, key } = JSON.parse(value.toString())
      if (typeof workspace !== 'string' || typeof key !== 'string') return {}
      // Only one of two requests at the same time gets it.
      return (await store.take(idKey(id))) === null ? undefined : { target: { workspace, key } }
    },
    claim: async (code, target) => {
      if (!/^\d{6}$/.test(code)) return false
      // Taking the code away makes sure that nobody else connects the same TV.
      const id = await store.take(codeKey(code))
      if (id === null) return false
      if ((await store.get(idKey(id.toString()))) === null) return false
      await store.set(idKey(id.toString()), Buffer.from(JSON.stringify(target)), pairSeconds)
      return true
    }
  }
}
