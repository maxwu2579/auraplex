// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { systemAccount, type Ref } from '@hcengineering/core'
import materials, { normalizeCode, type Material } from '@hcengineering/materials'
import {
  csvPriceRows,
  parseReferencePrices,
  pdfPriceLines,
  referencePriceStatus,
  type PriceSource
} from '../referencePriceImport'

const material = (code: string, fields: Partial<Material> = {}): Material => ({
  _id: code as Ref<Material>,
  _class: materials.class.Material,
  space: core.space.Workspace,
  modifiedOn: 0,
  modifiedBy: systemAccount.primarySocialId,
  code,
  normalizedCode: normalizeCode(code),
  name: 'Fixture part',
  model: '',
  brand: '',
  category: '',
  group: '',
  rack: '',
  level: '',
  unit: '',
  notes: '',
  stock: 0,
  ...fields
})
const lines = (texts: string[]): PriceSource[] => texts.map((text, i) => ({ text, file: 'fixture.pdf', row: i + 1 }))

test('reconstructs lines and split codes from unordered fake PDF blocks', () => {
  const texts = pdfPriceLines([
    { x: 92, y: 96.3, text: 'RM 1,234.50' },
    { x: 137, y: 84, text: 'FOC' },
    { x: 2, y: 97.5, text: 'fa' },
    { x: 30, y: 97, text: '01' },
    { x: 15, y: 96.9, text: 'ke_' },
    { x: 66, y: 97, text: '20.25' },
    { x: 2, y: 84.5, text: 'TEST-02' }
  ])
  expect(texts).toEqual(['fa ke_ 01 20.25 RM 1,234.50', 'TEST-02 FOC'])
  const rows = parseReferencePrices(lines(texts), [material('FAKE-01'), material('TEST_02')])
  expect(rows.map(({ code, options }) => [code, options[0].amount])).toEqual([
    ['FAKE-01', 1234.5],
    ['TEST_02', 0]
  ])
})

test('matches codes with an apostrophe when the PDF prints a curly quote', () => {
  const rows = parseReferencePrices(lines(['ROLL-200’s-K roller 15.00']), [material("ROLL-200's-K")])
  expect(rows.map(({ code, options }) => [code, options[0]?.amount])).toEqual([["ROLL-200's-K", 15]])
})

test('skips a known code without a price, displays unknown codes and rejects ambiguous directory codes', () => {
  const rows = parseReferencePrices(
    lines(['TEST-01 fixture X12', 'NONE-404 20', 'AA-02 0', 'AA-03 8', 'AA-04 -3.00']),
    [material('TEST-01'), material('AA-02'), material('AA-03'), material('AA_03'), material('AA-04')]
  )
  expect(rows.map(({ code, options, ambiguous }) => [code, options[0]?.amount, ambiguous])).toEqual([
    ['NONE-404', undefined, false],
    ['AA-02', 0, undefined],
    ['AA-03', undefined, true]
  ])
})

test('does not change a material when its code is part of an unknown code', () => {
  const rows = parseReferencePrices(lines(['TEST-01_EXTRA 20', 'OTHER-TEST-01 17']), [material('TEST-01')])
  expect(rows.map(({ code, material }) => [code, material])).toEqual([
    ['TEST-01_EXTRA', undefined],
    ['OTHER-TEST-01', undefined]
  ])
})

test('lists distinct conflicting amounts and defaults to the last occurrence', () => {
  const rows = parseReferencePrices(lines(['TEST-01 3.50', 'TEST-01 RM0', 'TEST-01 3.50']), [material('TEST-01')])
  expect(rows[0].options.map(({ amount, source }) => [amount, source.row])).toEqual([
    [0, 2],
    [3.5, 3]
  ])
  expect(referencePriceStatus(rows[0], 3.5, 'MYR', 2026, 12)).toBe('conflict')
})

test('considers currency and effective year and month when checking whether a price changed', () => {
  const row = parseReferencePrices(lines(['TEST-01 20']), [
    material('TEST-01', { referencePrice: 20, referenceYear: 2026, referenceMonth: 12, referenceCurrency: 'MYR' })
  ])[0]
  expect(referencePriceStatus(row, 20, 'MYR', 2026, 12)).toBe('same')
  expect(referencePriceStatus(row, 20, 'MYR', 2026, 11)).toBe('change')
  expect(referencePriceStatus(row, 20, 'SGD', 2026, 12)).toBe('change')
  expect(referencePriceStatus({ ...row, material: material('TEST-01') }, 20, 'MYR', 2026, 12)).toBe('new')
})

test('reads quoted CSV prices, separator variants and quoted line breaks', () => {
  expect(csvPriceRows('\uFEFFCode,Name,Price\r\nTEST-01,"Fake ""part""\nname","1,234.50"\r\n')).toEqual([
    ['Code', 'Name', 'Price'],
    ['TEST-01', 'Fake "part"\nname', '1,234.50']
  ])
  expect(csvPriceRows('Code;Price\nTEST-01;FOC')).toEqual([
    ['Code', 'Price'],
    ['TEST-01', 'FOC']
  ])
  expect(csvPriceRows('Code\tPrice\nTEST-01\tFOC')).toEqual([
    ['Code', 'Price'],
    ['TEST-01', 'FOC']
  ])
})
