// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { createHmac, timingSafeEqual } from 'node:crypto'

const idPattern = /^[A-Za-z0-9_:-]{1,128}$/

export function recordingKey (workspace: string, meeting: string, id: string): string {
  if (![workspace, meeting, id].every((value) => idPattern.test(value))) throw new Error('Invalid recording reference')
  return workspace + '/' + meeting + '/' + id
}

function signature (room: string, account: string, secret: string): Buffer {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['office-recording', room, account]))
    .digest()
}

export function attendanceMarker (room: string, account: string, secret: string): string {
  return account + '.' + signature(room, account, secret).toString('base64url')
}

export function attendingAccount (room: string, marker: string | undefined, secret: string): string | undefined {
  if (marker === undefined) return undefined
  const [account, hash, ...rest] = marker.split('.')
  if (!idPattern.test(account) || hash === undefined || hash.length !== 43 || rest.length !== 0) return undefined
  const given = Buffer.from(hash, 'base64url')
  const expected = signature(room, account, secret)
  return given.length === expected.length && timingSafeEqual(given, expected) ? account : undefined
}

export async function canViewRecording (
  owner: boolean,
  account: string,
  wasPresent: (account: string) => Promise<boolean>
): Promise<boolean> {
  if (owner) return true
  if (!idPattern.test(account)) return false
  return await wasPresent(account)
}
