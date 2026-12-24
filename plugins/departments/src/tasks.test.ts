// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { stepCountdown } from './tasks'
import { normalizeOrderStep } from '@hcengineering/core'
import type { AccountUuid } from '@hcengineering/core'
import type { DepartmentAccess } from './index'
import { managedTaskPeople, taskSection, type ScheduledTask } from './tasks'

const actor = 'fake-actor' as AccountUuid
const member = 'fake-member' as AccountUuid
const unrelated = 'fake-other' as AccountUuid
const now = 1000
const end = 2000

test.each(['order', 'issue', 'todo', 'approval'] as const)(
  '%s shares due, overdue and closed classification',
  (kind) => {
    const source: any = {}
    const item: ScheduledTask = { source, kind, title: 'Fake item', href: '/test', assignee: actor }
    expect(taskSection({ ...item, due: now - 1 }, actor, now, end)).toBe(0)
    expect(taskSection({ ...item, due: now + 1 }, actor, now, end)).toBe(1)
    expect(taskSection({ ...item, due: now - 1, done: true }, actor, now, end)).toBeUndefined()
    expect(taskSection({ ...item, due: now - 1 }, unrelated, now, end)).toBeUndefined()
  }
)

test('only includes people in departments the actor leads, even when the person belongs to several', () => {
  const teams = [
    { administrators: [actor], employees: [member] },
    { supervisors: [actor], employees: [member] },
    { employees: [actor, unrelated] },
    { administrators: [actor], employees: [unrelated], archived: true }
  ] as unknown as DepartmentAccess[]
  expect(managedTaskPeople(teams, actor)).toEqual({ manages: true, people: new Set([actor, member]) })
  expect(managedTaskPeople(teams, unrelated)).toEqual({ manages: false, people: new Set() })
})

test('sub-step estimates follow Singapore dates, including the first minute after midnight', () => {
  const startedOn = Date.parse('2026-12-20T23:59:00+08:00')
  const step = { startedOn, estimateDays: 3, done: false }
  expect(stepCountdown(step, startedOn)).toEqual({ state: 'remaining', count: 3 })
  for (const [i, count] of [2, 1, 1, 2].entries()) {
    expect(stepCountdown(step, startedOn + 60000 + i * 86400000)).toEqual({
      state: i < 2 ? 'remaining' : 'overdue',
      count
    })
  }
  expect(stepCountdown({ ...step, startedOn: undefined }, startedOn)?.state).toBe('estimate')
  expect(stepCountdown({ ...step, done: true }, startedOn)?.state).toBe('done')
  expect(stepCountdown({ ...step, estimateDays: undefined }, startedOn)).toBeUndefined()
  expect(normalizeOrderStep('Legacy')).toEqual({ name: 'Legacy' })
})
