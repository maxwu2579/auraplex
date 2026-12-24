// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { WahaClient } from './waha'

export class FeatureError extends Error {
  constructor (
    readonly status: number,
    readonly code: string
  ) {
    super(code)
  }
}

export const invalid = (): never => {
  throw new FeatureError(400, 'InvalidParameters')
}
export const denied = (): never => {
  throw new FeatureError(403, 'Forbidden')
}
export const unsupported = (): never => {
  throw new FeatureError(422, 'Unsupported')
}

export function field (value: unknown, max = 160): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) return invalid()
  return value.trim()
}

export function phoneNumber (value: unknown): string {
  const phone = field(value, 40).replace(/[+ ()-]/g, '')
  if (!/^[1-9]\d{6,14}$/.test(phone)) return invalid()
  return phone
}

const engineMatrix: Record<string, readonly string[]> = {
  sessionLifecycle: ['WEBJS', 'NOWEB', 'WPP', 'GOWS'],
  screenshot: ['WEBJS', 'WPP'],
  stickerSend: ['WEBJS', 'NOWEB', 'WPP', 'GOWS'],
  customPreview: ['NOWEB', 'GOWS'],
  profile: ['WEBJS', 'NOWEB', 'WPP', 'GOWS'],
  serviceStatus: ['WEBJS', 'NOWEB', 'WPP', 'GOWS'],
  joinInvite: ['WEBJS', 'NOWEB', 'WPP', 'GOWS'],
  block: ['WEBJS', 'WPP'],
  quota: ['WEBJS', 'WPP', 'NOWEB', 'GOWS'],
  timelock: ['WEBJS', 'NOWEB', 'GOWS'],
  forward: ['WEBJS', 'WPP', 'NOWEB'],
  star: ['WEBJS', 'WPP', 'NOWEB'],
  event: ['GOWS'],
  archive: ['WEBJS', 'WPP', 'NOWEB'],
  pin: ['WEBJS', 'NOWEB'],
  about: ['WEBJS', 'WPP'],
  saveContact: ['WEBJS', 'NOWEB', 'GOWS']
}
const engines = ['WEBJS', 'WPP', 'NOWEB', 'GOWS', 'MOCK']
const engineCache = new Map<string, { value: string, expires: number }>()

export async function wahaEngine (api: WahaClient, key: string): Promise<string> {
  const cached = engineCache.get(key)
  if (cached !== undefined && cached.expires > Date.now()) return cached.value
  const version = await api.feature<{ engine?: unknown }>('/api/server/version').catch(() => undefined)
  const value = typeof version?.engine === 'string' ? version.engine.toUpperCase() : ''
  if (engineCache.size > 1000) engineCache.clear()
  engineCache.set(key, { value, expires: Date.now() + (value === '' ? 5000 : 60000) })
  return value
}

export function supports (engine: string, feature: string): boolean {
  return engines.includes(engine) && (engine === 'MOCK' || (engineMatrix[feature]?.includes(engine) ?? true))
}

export class Pacing {
  private readonly recent = new Map<string, number[]>()
  reserveBurst (key: string, limit: number, window: number, now = Date.now()): void {
    const current = (this.recent.get(key) ?? []).filter((at) => at > now - window)
    if (current.length >= limit) throw new FeatureError(429, 'TooFast')
    if (this.recent.size >= 1000 && !this.recent.has(key)) {
      for (const [id, times] of this.recent) if (times.every((at) => at <= now - window)) this.recent.delete(id)
      if (this.recent.size >= 1000) throw new FeatureError(429, 'TooFast')
    }
    this.recent.set(key, [...current, now])
  }

  private readonly next = new Map<string, number>()
  reserve (key: string, interval: number, now = Date.now()): void {
    if ((this.next.get(key) ?? 0) > now) throw new FeatureError(429, 'TooFast')
    if (this.next.size > 1000) for (const [id, until] of this.next) if (until <= now) this.next.delete(id)
    this.next.set(key, now + interval)
  }
}

export function messagePath (chatPath: string, id: string): string {
  return chatPath + '/messages/' + encodeURIComponent(id)
}
