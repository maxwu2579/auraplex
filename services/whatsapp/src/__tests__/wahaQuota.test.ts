// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { quotaStatus, withinNewChatQuota } from '../wahaQuota'
import type { WahaClient } from '../waha'

it('shares a quota snapshot and leaves established chats and groups available', async () => {
  const optionalFeature = jest.fn(async (path: string) =>
    path.endsWith('timelock') ? { isActive: true } : { totalQuota: 10, usedQuota: 8 }
  )
  const api = {
    feature: async () => ({ engine: 'MOCK' }),
    optionalFeature,
    historyMessages: async (_session: string, chat: string) => (chat.startsWith('15550111') ? [{}] : [])
  } as unknown as WahaClient
  const send = jest.fn(async () => 'sent')
  expect(await quotaStatus(api, api, 'quota-fixture', '15550222222@c.us')).toMatchObject({
    remaining: 2,
    locked: true,
    newChat: true
  })
  await expect(withinNewChatQuota(api, api, 'quota-fixture', '15550222222@c.us', send)).rejects.toThrow('NewChatLocked')
  await expect(withinNewChatQuota(api, api, 'quota-fixture', '15550111111@c.us', send)).resolves.toBe('sent')
  await expect(withinNewChatQuota(api, api, 'quota-fixture', '15550111111@g.us', send)).resolves.toBe('sent')
  expect(optionalFeature).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenCalledTimes(2)
})
