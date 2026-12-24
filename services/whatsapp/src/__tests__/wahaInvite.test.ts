// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { groupInvite, inviteCode } from '../wahaInvite'
import type { WahaClient } from '../waha'

it('requires a real invitation host and a fresh preview for the same session', async () => {
  const link = 'https://chat.whatsapp.com/TestInviteCode012345'
  expect(inviteCode(link)).toBe('TestInviteCode012345')
  expect(() => inviteCode(link + '?source=elsewhere')).toThrow('InvalidParameters')
  expect(() => inviteCode('https://chat.whatsapp.com.example.test/TestInviteCode012345')).toThrow()
  const feature = jest.fn(async (path: string) =>
    path.includes('join-info') ? { subject: 'Demo', size: 5 } : { id: '15550123456@g.us' }
  )
  const api = { feature } as unknown as WahaClient
  await expect(groupInvite(api, fetch, 'one', { op: 'joinInvite', link }, true)).rejects.toThrow('Forbidden')
  await expect(groupInvite(api, fetch, 'one', { op: 'inviteInfo', link }, true)).resolves.toMatchObject({
    name: 'Demo',
    size: 5
  })
  await expect(groupInvite(api, fetch, 'two', { op: 'joinInvite', link }, true)).rejects.toThrow('Forbidden')
  await expect(groupInvite(api, fetch, 'one', { op: 'joinInvite', link }, true)).resolves.toMatchObject({
    joined: '15550123456@g.us'
  })
  await groupInvite(api, fetch, 'one', { op: 'inviteInfo', link }, true)
  await expect(groupInvite(api, fetch, 'one', { op: 'joinInvite', link }, true)).rejects.toThrow('TooFast')
})
