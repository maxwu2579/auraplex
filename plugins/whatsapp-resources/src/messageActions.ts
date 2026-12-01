// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
export type MessageDraft = { action: 'reply' | 'edit', id: string, text: string }
export type MessageScope = { channel: string } | { group: string }
export const revokedPlaceholder = '（已撤回 / Revoked）'

export function canEditMessage (outgoing: boolean, sentOn: number, now: number): boolean {
  const age = now - sentOn
  return outgoing && sentOn > 0 && age >= 0 && age <= 15 * 60_000
}

export function quotePreview (text: string): string {
  const characters = Array.from(text.trim().replace(/\s+/g, ' '))
  return characters.slice(0, 50).join('') + (characters.length > 50 ? '…' : '')
}
