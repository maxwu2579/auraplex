// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// Helpers for the pages without sign-in: anyone can call them, so what they keep in memory is limited
// in a way that strangers cannot use against the screens and visitors that hold a valid key.
import type { Request } from 'express'

export interface GuardedCache<T> {
  /** Reads at most once per ttl. */
  get: (key: string) => Promise<T>
  /** The last answer, also when it is too old to be used on its own. */
  last: (key: string) => T | undefined
  /** Asks again next time. */
  forget: (key: string) => void
  /** Someone showed a valid key for this entry: it is the last to make room. */
  trust: (key: string) => void
}

interface Entry<T> {
  expires: number
  value: Promise<T>
  known?: T
  trusted: boolean
}

export function createGuardedCache<T> (limit: number, ttl: number, load: (key: string) => Promise<T>): GuardedCache<T> {
  const entries = new Map<string, Entry<T>>()
  const makeRoom = (): void => {
    if (entries.size < limit) return
    // The first is the one read longest ago.
    let oldest: string | undefined
    for (const [key, entry] of entries) {
      if (!entry.trusted) {
        entries.delete(key)
        return
      }
      oldest ??= key
    }
    if (oldest !== undefined) entries.delete(oldest)
  }
  return {
    get: async (key) => {
      const now = Date.now()
      const found = entries.get(key)
      if (found !== undefined && found.expires > now) return await found.value
      entries.delete(key)
      makeRoom()
      const entry: Entry<T> = {
        expires: now + ttl,
        value: load(key),
        known: found?.known,
        trusted: found?.trusted ?? false
      }
      entries.set(key, entry)
      const value = await entry.value
      entry.known = value
      return value
    },
    last: (key) => entries.get(key)?.known,
    forget: (key) => {
      const entry = entries.get(key)
      if (entry !== undefined) entry.expires = 0
    },
    trust: (key) => {
      const entry = entries.get(key)
      if (entry !== undefined) entry.trusted = true
    }
  }
}

/** Counts events per caller; true while there are fewer than the maximum in the window. */
export function createLimiter (
  max: number,
  windowMs: number
): { allowed: (id: string) => boolean, count: (id: string) => void } {
  const counters = new Map<string, { until: number, count: number }>()
  const current = (id: string): number => {
    const found = counters.get(id)
    return found !== undefined && found.until > Date.now() ? found.count : 0
  }
  return {
    allowed: (id) => current(id) < max,
    count: (id) => {
      const now = Date.now()
      const count = current(id)
      if (count > 0) {
        ;(counters.get(id) as { count: number }).count++
        return
      }
      if (counters.size >= 10_000) for (const [key, it] of counters) if (it.until <= now) counters.delete(key)
      counters.set(id, { until: now + windowMs, count: 1 })
    }
  }
}

/**
 * The address of the caller. Each proxy adds the address it was called from at the end of
 * x-forwarded-for, and everything before that can be made up by the caller, so only the entry of
 * the outermost own proxy counts: 1 for a single proxy, 2 for a CDN in front of it, 0 without any.
 */
export function clientAddress (req: Request, proxies: number): string {
  const list = String(req.headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((it) => it.trim())
    .filter((it) => it !== '')
  const forwarded = proxies > 0 ? list[Math.max(0, list.length - proxies)] : undefined
  return forwarded ?? req.socket.remoteAddress ?? ''
}
