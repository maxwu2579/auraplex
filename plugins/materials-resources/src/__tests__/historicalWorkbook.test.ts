// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import { DOMParser as XMLParser } from '@xmldom/xmldom'
import { createWorkbook, type Cell } from '../xlsx'
import { historicalDate, historicalFiles, readHistoricalWorkbook } from '../historicalWorkbook'

globalThis.DOMParser = XMLParser as unknown as typeof DOMParser
const header = ['No.', 'Date Repeat Order', 'Qty', '', 'Supplier', 'Status', 'Purpose', 'PIC', 'Remark']
function workbook (code?: string, columns: Cell[] = header): Uint8Array {
  return createWorkbook([
    {
      name: 'SHEET 1',
      rows: [
        [],
        ['', 'AURAPLEX PRODUCTION SHEET'],
        ['', '', code],
        ['', '', 'Fixture part'],
        [],
        [],
        [],
        [],
        columns,
        [1, 46225, 2, 'PCS', 'Test Vendor', 'RECEIVED', 'Fixture purpose', 'Test Staff', 'Test remarks'],
        [2],
        [3, '13/12/2025', 3.5, 'PCS', 'Test Vendor'],
        [4, '31/02/2026', 3]
      ]
    }
  ])
}

test('reads generated Excel dates, text dates and real quantities while ignoring blank serial rows', () => {
  const result = readHistoricalWorkbook(workbook('FAKE-UNMATCHED'))
  expect(result.code).toBe('FAKE-UNMATCHED')
  expect(result.rows).toEqual([
    {
      code: 'FAKE-UNMATCHED',
      description: 'Fixture part',
      row: 10,
      date: historicalDate('46225', 'n'),
      quantity: 2,
      unit: 'PCS',
      supplier: 'Test Vendor',
      status: 'RECEIVED',
      purpose: 'Fixture purpose',
      pic: 'Test Staff',
      remark: 'Test remarks'
    },
    {
      code: 'FAKE-UNMATCHED',
      description: 'Fixture part',
      row: 12,
      date: '2025-12-13',
      quantity: 3.5,
      unit: 'PCS',
      supplier: 'Test Vendor',
      status: '',
      purpose: '',
      pic: '',
      remark: ''
    }
  ])
  expect(result.invalidRows).toEqual([13])
  expect(historicalDate('1', 'n', true)).toBe('1904-01-02')
  expect(historicalDate('60', 'n')).toBeUndefined()
  expect(historicalDate('3-Dec-26', 'inlineStr')).toBe('2026-12-03')
})

test('checks the specified part number and header and filters temporary/non-Excel files', () => {
  expect(() => readHistoricalWorkbook(workbook())).toThrow('C3')
  expect(() => readHistoricalWorkbook(workbook('FAKE', ['Not the header']))).toThrow('第 9 行')
  const fake = (name: string, path: string) => ({ name, webkitRelativePath: path }) as File
  expect(
    historicalFiles([
      fake('z.XLSX', 'nested/z.XLSX'),
      fake('~$lock.xlsx', 'nested/~$lock.xlsx'),
      fake('readme.txt', 'nested/readme.txt'),
      fake('a.xlsx', 'first/a.xlsx')
    ]).map((file) => file.name)
  ).toEqual(['a.xlsx', 'z.XLSX'])
})
