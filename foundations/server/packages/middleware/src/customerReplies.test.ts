// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { replyDue, unownedReplies } from './customerReplies'

test('Friday claims are due at the end of Tuesday in Singapore', () => {
  expect(replyDue(Date.parse('2026-11-27T14:00:00+08:00'))).toBe(Date.parse('2026-12-01T23:59:59.999+08:00'))
})

test('a Friday callback is due at the end of Monday in Singapore', () => {
  expect(replyDue(Date.parse('2026-11-27T14:00:00+08:00'), 1)).toBe(Date.parse('2026-11-30T23:59:59.999+08:00'))
})

test('only supervisors of the WhatsApp account’s department see an unassigned reply', async () => {
  const data: Record<string, any[]> = {
    'departments:class:CustomerWork': [],
    'whatsapp:class:Message': [
      { owner: 'sender', attachedTo: 'channel', content: 'Hello\nSecond line', sendOn: 1, wamid: 'yes' }
    ],
    'contact:class:Channel': [{ _id: 'channel', attachedTo: 'contact' }],
    'contact:class:Contact': [{ _id: 'contact', _class: 'contact:class:Person', name: 'Example' }]
  }
  const options = {
    find: async (cls: string) => data[cls] ?? [],
    owner: false,
    employees: new Set(['sender']),
    mail: false,
    whatsapp: true,
    teams: [{ members: new Set(['sender', 'boss']), managers: ['boss'], prospects: false }]
  }
  expect(await unownedReplies({ ...options, actor: 'employee' })).toEqual([])
  expect(await unownedReplies({ ...options, actor: 'boss' })).toEqual([
    expect.objectContaining({ customer: 'contact', message: 'Hello' })
  ])
})
