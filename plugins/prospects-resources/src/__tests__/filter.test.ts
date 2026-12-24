// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/consistent-type-assertions */
import type { Prospect } from '@hcengineering/prospects'
import { matchesProspectFilter, readProspectFilter } from '../filter'

test.each([
  ['country', 'Malaysia'],
  ['industry', 'Manufacturing'],
  ['source', 'Trade Fair'],
  ['status', 'new']
])('a statistics link filters the directory by %s', (field, value) => {
  const filter = readProspectFilter({ statsField: field, statsValue: value })
  expect(filter).toEqual({ field, value })
  const card = { [field]: ' ' + value + ' ' } as unknown as Prospect
  expect(matchesProspectFilter(card, filter, new Date(0))).toBe(true)
  expect(matchesProspectFilter({} as Prospect, filter, new Date(0))).toBe(false)
})
