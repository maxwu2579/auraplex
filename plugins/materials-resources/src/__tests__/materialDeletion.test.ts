// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { type Ref } from '@hcengineering/core'
import { type Product } from '@hcengineering/materials'
import { bomProductCounts, deleteMaterials } from '../materialDeletion'

test('deletes eligible materials in order and returns the skipped materials', async () => {
  const remove = jest.fn()
  const result = await deleteMaterials(['first', 'stocked', 'last'], (item) => item === 'stocked', remove)
  expect(remove.mock.calls).toEqual([['first'], ['last']])
  expect(result).toEqual({ deleted: 2, skipped: ['stocked'] })
})

test('stops after an error and reports how many deletions succeeded', async () => {
  const remove = jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('fixture failure'))
  const result = await deleteMaterials(['first', 'second', 'last'], () => false, remove)
  expect(remove.mock.calls).toEqual([['first'], ['second']])
  expect(result).toEqual({ deleted: 1, skipped: [], failed: 'second' })
})

test('counts distinct products per normalized BOM code and ignores unusable codes', () => {
  const first = 'product-a' as Ref<Product>
  const second = 'product-b' as Ref<Product>
  const result = bomProductCounts([
    { attachedTo: first, code: ' Ａ-1 ', codeProblem: false },
    { attachedTo: first, code: 'a-1', codeProblem: false },
    { attachedTo: second, code: 'A-1', codeProblem: false },
    { attachedTo: second, code: 'b-2', codeProblem: false },
    { attachedTo: second, code: 'invalid', codeProblem: true },
    { attachedTo: second, code: ' ', codeProblem: false }
  ])
  expect([...result]).toEqual([
    ['A-1', 2],
    ['B-2', 1]
  ])
})
