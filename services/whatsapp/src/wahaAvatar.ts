// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { WahaClient } from './waha'

const maximum = 128 * 1024
const entries = new Map<string, { value: Promise<string | undefined>, expires: number }>()

export async function avatar (
  api: WahaClient,
  request: typeof fetch,
  cacheKey: string,
  path: string,
  mock: boolean
): Promise<string | undefined> {
  const saved = entries.get(cacheKey)
  if (saved !== undefined && saved.expires > Date.now()) return await saved.value
  if (entries.size >= 256) {
    const first = entries.keys().next()
    if (first.done !== true) entries.delete(first.value)
  }
  const value = (async () => {
    const data = await api.feature<{ url?: string, testPng?: string }>(path)
    return await safeAvatar(data, request, mock)
  })().catch(() => {
    entries.delete(cacheKey)
    return undefined
  })
  entries.set(cacheKey, { value, expires: Date.now() + 86400000 })
  return await value
}

export async function safeAvatar (
  data: { url?: string, testPng?: string },
  request: typeof fetch,
  mock: boolean
): Promise<string | undefined> {
  if (mock && typeof data.testPng === 'string' && /^[a-z0-9+/=]{1,2000}$/i.test(data.testPng)) {
    return 'data:image/png;base64,' + data.testPng
  }
  if (data.url === undefined || data.url === '') return undefined
  const url = new URL(data.url)
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    !/^(?:[a-z0-9-]+\.)*whatsapp\.net$/i.test(url.hostname)
  ) {
    return undefined
  }
  const result = await request(url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
  const mime = result.headers.get('content-type')?.split(';')[0]
  if (!result.ok || !['image/png', 'image/jpeg', 'image/webp'].includes(mime ?? '') || result.body == null) {
    await result.body?.cancel()
    return undefined
  }
  const reader = result.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const part = await reader.read()
    if (part.done) break
    length += part.value.byteLength
    if (length > maximum) {
      await reader.cancel()
      return undefined
    }
    chunks.push(part.value)
  }
  return 'data:' + mime + ';base64,' + Buffer.concat(chunks).toString('base64')
}
