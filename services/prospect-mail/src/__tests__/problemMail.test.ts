// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { AccountUuid, TxOperations } from '@hcengineering/core'
import { sendProblemMail } from '../problemMail'

test('sends one mail for each receiving lead, owner fallback or informed supervisor across repeated polls', async () => {
  const now = Date.parse('2026-12-07T08:00:00Z')
  const entry = {
    _id: 'fixture-problem',
    number: 'PRB-0001',
    reporter: 'fixture-reporter',
    description: 'Fixture short of stock',
    source: { title: 'Fixture job' },
    history: [
      {
        kind: 'report',
        time: now,
        departmentName: 'FIXTURE DESIGN',
        recipients: ['fixture-lead', 'fixture-lead'],
        informed: ['fixture-lead', 'fixture-cc', 'fixture-owner'],
        notifyOwners: true
      }
    ]
  }
  const db = {
    findAll: jest.fn().mockResolvedValue([entry]),
    findOne: jest.fn().mockResolvedValue(undefined)
  } as unknown as TxOperations
  const keys = new Set()
  const records = {
    claim: async (...parts: string[]) => {
      const key = parts.join('/')
      if (keys.has(key)) return false
      keys.add(key)
      return true
    }
  }
  const send = jest.fn().mockResolvedValue(undefined)
  const owners = async (): Promise<AccountUuid[]> => ['fixture-owner' as AccountUuid]
  const failed = jest.fn()
  const run = async (): Promise<void> => {
    await sendProblemMail(db, records, send, owners, 'fixture', 'https://fixture.test/', now, failed)
  }
  await run()
  await run()
  expect(send.mock.calls.map(([account, subject]) => [account, subject])).toEqual([
    ['fixture-lead', 'Auraplex · PRB-0001'],
    ['fixture-owner', 'Auraplex · PRB-0001'],
    ['fixture-cc', 'Auraplex · PRB-0001 · 知会 / FYI']
  ])
  expect(send.mock.calls[0][2]).toContain('https://fixture.test/workbench/fixture/today-tasks?problem=fixture-problem')
  expect(send.mock.calls[0][2]).toContain(entry.description)
  expect(failed).not.toHaveBeenCalled()
})
