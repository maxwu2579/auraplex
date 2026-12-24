// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { createHash } from 'node:crypto'
import { denied, field, invalid, Pacing } from './wahaFeatures'
import { safeAvatar } from './wahaAvatar'
import type { WahaClient } from './waha'

const pace = new Pacing()
const previews = new Map<string, number>()

export function inviteCode (value: unknown): string {
  const match = /^https:\/\/chat\.whatsapp\.com\/([A-Za-z0-9_-]{16,64})\/?$/.exec(field(value, 150))
  return match?.[1] ?? invalid()
}

export async function groupInvite (
  api: WahaClient,
  request: typeof fetch,
  session: string,
  input: Record<string, unknown>,
  mock: boolean
): Promise<{ name?: string, size?: number, image?: string, joined?: string }> {
  const code = inviteCode(input.link)
  const key = createHash('sha256')
    .update(session + ':' + code)
    .digest('hex')
  const base = '/api/' + session + '/groups/'
  if (input.op === 'joinInvite') {
    const expiry = previews.get(key)
    if (expiry === undefined || expiry <= Date.now()) return denied()
    pace.reserveBurst(session, 3, 60_000)
    previews.delete(key)
    const result = await api.feature<{ id?: string }>(base + 'join', 'POST', { code }, true)
    return { joined: typeof result.id === 'string' && /^[0-9-]{5,40}@g\.us$/.test(result.id) ? result.id : undefined }
  }
  pace.reserveBurst(session, 3, 60_000)
  const value = await api.feature<Record<string, unknown>>(
    base + 'join-info?' + new URLSearchParams({ code }).toString(),
    'GET',
    undefined,
    true
  )
  const rawName = value.subject ?? value.name ?? value.Subject
  const count = value.size ?? value.participantCount ?? value.ParticipantCount ?? value.Size
  const participants = value.participants ?? value.Participants
  const image = await safeAvatar(
    {
      url:
        typeof value.picture === 'string'
          ? value.picture
          : typeof value.pictureUrl === 'string'
            ? value.pictureUrl
            : undefined,
      testPng: typeof value.testPng === 'string' ? value.testPng : undefined
    },
    request,
    mock
  ).catch(() => undefined)
  if (previews.size >= 1000) previews.delete(previews.keys().next().value ?? '')
  previews.set(key, Date.now() + 5 * 60_000)
  return {
    name: typeof rawName === 'string' ? rawName.slice(0, 160) : undefined,
    size:
      typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
        ? count
        : Array.isArray(participants)
          ? participants.length
          : undefined,
    image
  }
}
