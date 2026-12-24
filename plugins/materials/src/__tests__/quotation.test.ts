// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { isFreeLine, quotationFilename, quotationMaterialSearch, quoteTotals } from '../quotation'

test('rounds line subtotals and calculates percentage and fixed discounts with free items', () => {
  const paid = [
    { quantity: 1.25, unitPrice: 12.34 },
    { quantity: 2, unitPrice: 5.23 }
  ]
  const free = { quantity: 3, unitPrice: 0 }
  expect(isFreeLine(free)).toBe(true)
  expect(isFreeLine(paid[0])).toBe(false)
  expect(quoteTotals([...paid, free], { kind: 'percent', value: 10 })).toEqual({
    amounts: [15.43, 10.46, 0],
    subtotal: 25.89,
    discount: 2.59,
    total: 23.3
  })
  expect(quoteTotals(paid, { kind: 'amount', value: 2 })).toMatchObject({ total: 23.89 })
  expect(quoteTotals(paid, { kind: 'amount', value: 90 })).toMatchObject({ total: 0, discount: 25.89 })
  expect(quoteTotals([free])).toEqual({ amounts: [0], subtotal: 0, discount: 0, total: 0 })
})

test('shows optional line subtotals separately and excludes them from discounts and totals', () => {
  expect(
    quoteTotals(
      [
        { quantity: 2, unitPrice: 20 },
        { quantity: 1, unitPrice: 100, optional: true }
      ],
      { kind: 'percent', value: 10 }
    )
  ).toEqual({ amounts: [40, 100], subtotal: 40, discount: 4, total: 36 })
})

test('joins normalized keywords across searchable fields, requiring every keyword', () => {
  const item = { code: 'ZX_-120', name: 'Fixture Pump', model: 'M_19', category: 'Tools', brand: 'Brand-A' }
  expect(quotationMaterialSearch(item, 'zx120 PUmp m-19 tools brand_a')).toBe(true)
  expect(quotationMaterialSearch(item, 'fixture   missing')).toBe(false)
})

test('builds an export filename with a Windows-safe customer abbreviation', () => {
  expect(
    quotationFilename({
      number: 'ARQ2031-0042',
      category: 'PARTS',
      signerInitials: 'FP',
      customer: '  ac/m:e?*[]\\|<>. Holdings'
    })
  ).toBe('ARQ2031-0042-PARTS-FP-ACME')
  expect(
    quotationFilename({
      number: 'ARQ2031-0042',
      category: 'SERVICE',
      signerInitials: 'FP',
      customer: 'abcdefghijklmnopqrstu Next'
    })
  ).toBe('ARQ2031-0042-SERVICE-FP-ABCDEFGHIJKLMNOPQRST')
})

test('material, free and kit lines all price at their own quantity, with zero-price gifts', () => {
  const lines = [
    { kind: 'material', quantity: 2, unitPrice: 12 },
    { kind: 'material', quantity: 4, unitPrice: 0 },
    { kind: 'free', quantity: 1, unitPrice: 10 },
    { kind: 'kit', quantity: 3, unitPrice: 100, parts: [{ unitPrice: 75 }] }
  ]
  expect(quoteTotals(lines)).toMatchObject({ amounts: [24, 0, 10, 300], total: 334 })
})
