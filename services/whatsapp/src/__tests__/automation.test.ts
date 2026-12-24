// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import { matchesWhatsappEvent, reserveWhatsappReply, type WhatsappReservation } from '@hcengineering/core'
import { canTriggerAutomation } from '../automation'
import type { IncomingMessage } from '../webhook'

test('off-hours uses the Singapore clock, weekend, case-insensitive keywords and first customer status', () => {
  const condition = { waSchedule: 'offHours' as const, waKeywords: '报价，PRICE', waNew: true }
  const matches = (time: string, text = 'Price please', first = true): boolean =>
    matchesWhatsappEvent(condition, { at: Date.parse(time), text, first })
  expect(matches('2026-11-30T10:00:00+08:00')).toBe(false)
  expect(
    matchesWhatsappEvent(
      { waSchedule: 'weekend' },
      {
        at: Date.parse('2026-11-30T10:00:00+08:00'),
        text: 'Hi',
        first: true,
        holiday: true
      }
    )
  ).toBe(true)
  expect(matches('2026-11-30T18:00:00+08:00')).toBe(true)
  expect(matches('2026-11-29T11:00:00+08:00', '求报价')).toBe(true)
  expect(matches('2026-11-30T20:00:00+08:00', 'Hi')).toBe(false)
  expect(matches('2026-11-30T20:00:00+08:00', '报价', false)).toBe(false)
})

test('limits one reply per rule/customer and 30 attempts per phone through rolling windows', () => {
  const now = Date.UTC(2026, 10, 30, 10)
  const history: WhatsappReservation[] = Array.from({ length: 30 }, (_, index) => ({
    phone: 'number',
    customer: String(index),
    rule: 'rule',
    at: now - 1000 * index
  }))
  const next = { phone: 'number', customer: '0', rule: 'rule', at: now }
  expect(reserveWhatsappReply(history, { ...next, phone: 'different' })).toEqual({ block: 'cooldown' })
  expect(reserveWhatsappReply(history, { ...next, customer: 'new' })).toEqual({ block: 'hourlyLimit' })
  expect(reserveWhatsappReply(history, { ...next, customer: 'new', phone: 'different' })).toHaveProperty('history')
  expect(reserveWhatsappReply(history, { ...next, at: now + 3600_000 })).toEqual({ block: 'cooldown' })
  expect(reserveWhatsappReply(history, { ...next, at: now + 12 * 3600_000 })).toHaveProperty('history')
})

test('group messages, imports, calls and sent messages do not trigger rules', () => {
  const message = { wamid: 'fake', phone: '15550100001' } as IncomingMessage
  expect(canTriggerAutomation(message)).toBe(true)
  expect(canTriggerAutomation({ ...message, phone: '15550100000@g.us' })).toBe(false)
  expect(canTriggerAutomation({ ...message, historical: true })).toBe(false)
  expect(canTriggerAutomation({ ...message, outgoing: true })).toBe(false)
  expect(canTriggerAutomation({ ...message, wamid: 'call:fake' })).toBe(false)
})
