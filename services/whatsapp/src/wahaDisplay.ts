// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { WhatsappMessageDisplay } from '@hcengineering/whatsapp'

export function readWahaDisplay (message: Record<string, unknown>): WhatsappMessageDisplay {
  const reply = message.replyTo as { body?: unknown, hasMedia?: unknown } | null | undefined
  const data = message._data as { type?: unknown, message?: Record<string, unknown> } | undefined
  const type = String(message.type ?? data?.type ?? '')
  const poll =
    ['poll', 'poll_creation'].includes(type) ||
    Object.keys(data?.message ?? {}).some((key) => /^pollCreationMessage(V[0-9]+)?$/.test(key))
  const revoked =
    ['revoked', 'revoke'].includes(type) || message.body === '[Revoked]' || message.body === '（已撤回 / Revoked）'
  const sticker = type === 'sticker' || data?.message?.stickerMessage != null
  return {
    ...(sticker ? { sticker: true } : {}),
    ...(reply != null
      ? {
          quote:
            typeof reply.body === 'string' && reply.body.trim() !== ''
              ? reply.body.slice(0, 240)
              : reply.hasMedia === true
                ? '📎'
                : '…'
        }
      : {}),
    ...(poll ? { poll: true } : {}),
    ...(revoked ? { revoked: true } : {})
  }
}

export interface GroupMessageDisplay {
  group: string
  id: string
  display: WhatsappMessageDisplay
}

export function updateGroupDisplay (
  previous: GroupMessageDisplay[],
  group: string,
  id: string,
  patch: WhatsappMessageDisplay
): GroupMessageDisplay[] {
  const row = previous.find((item) => item.group === group && item.id === id)
  return [...previous.filter((item) => item !== row).slice(-499), { group, id, display: { ...row?.display, ...patch } }]
}
