// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { receiptStatus } from '../purchasing'

test('distinguishes unstocked, partially stocked and wholly stocked purchase orders', () => {
  expect(receiptStatus([{}, {}])).toBe('pending')
  expect(receiptStatus([{ stockedOn: 1 }, {}])).toBe('partial')
  expect(receiptStatus([{ stockedOn: 1 }, { stockedOn: 2 }])).toBe('stocked')
})
