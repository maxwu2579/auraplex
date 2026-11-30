// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { dashboardLayout, dashboardScope } from '../dashboard'

test('an employee cannot widen scope with dashboard filters', () => {
  const teams = [
    { id: 'shop', leads: ['lead'], members: ['lead', 'employee'], createdOn: 10 },
    { id: 'sales', leads: ['other'], members: ['other', 'employee'], createdOn: 12 }
  ]
  expect(dashboardScope('employee', false, teams).people).toEqual(new Set(['employee']))
  expect(dashboardScope('employee', false, teams, 'other').people).toEqual(new Set())
  expect(dashboardScope('lead', false, teams).people).toEqual(new Set(['lead', 'employee']))
  expect(dashboardScope('lead', false, teams, undefined, 'sales').people).toEqual(new Set())
  expect(dashboardScope('primary-owner', true, teams).people).toBeUndefined()
  expect(dashboardScope('employee', false, [...teams].reverse()).primary).toBe('shop')
})

test('layout validation creates a separate list and rejects hidden cards', () => {
  const defaultTiles = [{ id: 'todoDone', size: 'wide' }]
  const personal = dashboardLayout(defaultTiles, ['todoDone'])
  expect(personal).toEqual(defaultTiles)
  personal?.pop()
  expect(defaultTiles).toHaveLength(1)
  expect(dashboardLayout(defaultTiles, ['orderNew'])).toBeUndefined()
})
