// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Ref } from '@hcengineering/core'
import type { Material } from '../index'
import { purchaseMaterialDeleted, receiptStatus } from '../purchasing'

test('distinguishes unstocked, partially stocked and wholly stocked purchase orders', () => {
  expect(receiptStatus([{}, {}])).toBe('pending')
  expect(receiptStatus([{ stockedOn: 1 }, {}])).toBe('partial')
  expect(receiptStatus([{ stockedOn: 1 }, { stockedOn: 2 }])).toBe('stocked')
})

test('distinguishes deleted material links from unlinked or active purchase lines', () => {
  const existing = 'fixture-existing' as Ref<Material>
  const deleted = 'fixture-deleted' as Ref<Material>
  const available = new Set([existing])
  expect(purchaseMaterialDeleted({ material: deleted }, available)).toBe(true)
  expect(purchaseMaterialDeleted({ material: existing }, available)).toBe(false)
  expect(purchaseMaterialDeleted({}, available)).toBe(false)
})
