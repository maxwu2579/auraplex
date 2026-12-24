// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type */
import type { Ref } from '@hcengineering/core'
import type { Material } from '..'
import type { PurchaseOrder } from '../purchasing'
import { purchaseTrend } from '../purchaseTrend'

const material = 'fixture-material' as Ref<Material>
const another = 'fixture-other' as Ref<Material>
const item = (quantity: number, unitPrice?: number, link = material) => ({
  id: 'fixture-line',
  name: 'Fixture',
  quantity,
  unitPrice,
  material: link
})
const order = (
  year: number,
  month: number,
  lines: PurchaseOrder['lines'],
  status: PurchaseOrder['status'] = 'received'
) => ({ receivedOn: new Date(year, month - 1, 5).getTime(), status, lines })
const today = new Date(2026, 1, 26)

test('groups received purchases across a year boundary, includes empty months and weights known prices', () => {
  const orders = [
    order(2025, 11, [item(2, 0), item(0.5, 10), item(9, 99, another)]),
    order(2025, 11, [item(1.5, 5), item(5)]),
    order(2026, 2, [item(3)]),
    order(2026, 2, [item(8, 25)], 'shipping')
  ]
  expect(purchaseTrend(orders, material, 'all', today)).toEqual([
    { month: '2025-11', quantity: 9, orders: 2, averagePrice: 3.125 },
    { month: '2025-12', quantity: 0, orders: 0, averagePrice: null },
    { month: '2026-01', quantity: 0, orders: 0, averagePrice: null },
    { month: '2026-02', quantity: 3, orders: 1, averagePrice: null }
  ])
})

test('applies 12- and 24-month ranges and gives an empty state when there are no matching receipts', () => {
  const orders = [order(2024, 5, [item(7, 20)]), order(2025, 4, [item(1, 0)])]
  const recent = purchaseTrend(orders, material, 12, today)
  const longer = purchaseTrend(orders, material, 24, today)
  expect(recent).toHaveLength(12)
  expect(longer).toHaveLength(24)
  expect(recent[0].month).toBe('2025-03')
  expect(recent.find((row) => row.month === '2025-04')?.averagePrice).toBe(0)
  expect(longer.find((row) => row.month === '2024-05')?.quantity).toBe(7)
  expect(purchaseTrend(orders, another, 12, today)).toEqual([])
})

test('counts historical purchases by the workbook date without requiring a stock movement', () => {
  const historical = { ...order(2026, 1, [item(2)]), orderDate: '2025-12-31', source: 'historical' as const }
  expect(purchaseTrend([historical], material, 'all', today)[0]).toEqual({
    month: '2025-12',
    quantity: 2,
    orders: 1,
    averagePrice: null
  })
})
