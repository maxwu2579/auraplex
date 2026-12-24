// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
export interface MessageDraft {
  action: 'reply' | 'edit'
  id: string
  text: string
}
export type MessageScope = { channel: string } | { group: string }
export function newestPin<T extends { pinnedUntil?: number, pinnedOn?: number, revoked?: boolean }> (
  messages: T[],
  now: number
): T | undefined {
  return messages.reduce<T | undefined>(
    (pin, message) =>
      message.revoked !== true &&
      (message.pinnedUntil ?? 0) > now &&
      (pin === undefined || (message.pinnedOn ?? 0) > (pin.pinnedOn ?? 0))
        ? message
        : pin,
    undefined
  )
}

export const revokedPlaceholder = '（已撤回 / Revoked）'

export function canEditMessage (outgoing: boolean, sentOn: number, now: number): boolean {
  const age = now - sentOn
  return outgoing && sentOn > 0 && age >= 0 && age <= 15 * 60_000
}

export function quotePreview (text: string): string {
  const characters = Array.from(text.trim().replace(/\s+/g, ' '))
  return characters.slice(0, 50).join('') + (characters.length > 50 ? '…' : '')
}
