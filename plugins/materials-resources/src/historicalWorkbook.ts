// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { normalizeCode, parseQuantity } from '@hcengineering/materials'
import { readWorkbookSheet } from './stockWorkbook'

export interface HistoricalRow {
  code: string
  description: string
  row: number
  date: string
  quantity: number
  unit: string
  supplier: string
  status: string
  purpose: string
  pic: string
  remark: string
}

const dayMs = 86400000
function dateParts (year: number, month: number, day: number): string | undefined {
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCDate() !== day) return
  return date.toISOString().slice(0, 10)
}

export function historicalDate (value: string, type: string, date1904 = false): string | undefined {
  const text = value.trim()
  if ((type === 'n' || /^\d{5,6}$/.test(text)) && /^\d+(\.\d+)?$/.test(text)) {
    const days = Math.floor(Number(text))
    if (days < (date1904 ? 0 : 1) || (!date1904 && days === 60) || days > 2957003) return
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, days < 60 ? 31 : 30)
    const date = new Date(epoch + days * dayMs)
    return dateParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
  }
  const ymd = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日|T\d{2}:\d{2}.*)?$/.exec(text)
  if (ymd !== null) return dateParts(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]))
  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(text)
  if (dmy !== null) {
    const first = Number(dmy[1])
    const second = Number(dmy[2])
    const year = Number(dmy[3])
    return dateParts(
      year < 100 ? (year >= 70 ? 1900 : 2000) + year : year,
      second > 12 ? first : second,
      second > 12 ? second : first
    )
  }
  const dayFirst = /^(\d{1,2})[- ]([A-Za-z]{3,9})[- ,]+(\d{2}|\d{4})$/.exec(text)
  const monthFirst = /^([A-Za-z]{3,9})[- ](\d{1,2})[- ,]+(\d{2}|\d{4})$/.exec(text)
  const parts =
    dayFirst !== null
      ? [dayFirst[1], dayFirst[2], dayFirst[3]]
      : monthFirst !== null
        ? [monthFirst[2], monthFirst[1], monthFirst[3]]
        : undefined
  if (parts === undefined) return
  const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
  const [day, month, textYear] = parts
  const year = Number(textYear)
  return dateParts(
    year < 100 ? (year >= 70 ? 1900 : 2000) + year : year,
    months.indexOf(month.slice(0, 3).toLowerCase()) + 1,
    Number(day)
  )
}

export function readHistoricalWorkbook (data: Uint8Array): {
  code: string
  rows: HistoricalRow[]
  invalidRows: number[]
} {
  const { rows, date1904 } = readWorkbookSheet(data, 'SHEET 1', '未找到 SHEET 1 工作表')
  const byNumber = new Map(rows.map((row) => [row.number, row.cells]))
  const code = byNumber.get(3)?.C?.text.trim() ?? ''
  const description = byNumber.get(4)?.C?.text.trim() ?? ''
  if (code === '') throw new Error('物料编号 C3 为空')
  if (code.length > 120 || description.length > 350) throw new Error('物料编号或描述过长')
  if (normalizeCode(byNumber.get(2)?.B?.text ?? '') !== 'AURAPLEX PRODUCTION SHEET') {
    throw new Error('缺少生产记录表标题')
  }
  const header = byNumber.get(9)
  if (
    ![
      ['A', 'NO.'],
      ['B', 'DATE REPEAT ORDER'],
      ['C', 'QTY'],
      ['E', 'SUPPLIER'],
      ['F', 'STATUS'],
      ['G', 'PURPOSE'],
      ['H', 'PIC'],
      ['I', 'REMARK']
    ].every(([col, label]) => normalizeCode(header?.[col]?.text ?? '').replace(/\s+/g, ' ') === label)
  ) {
    throw new Error('第 9 行的采购表头格式不对')
  }
  const result: HistoricalRow[] = []
  const invalidRows: number[] = []
  for (const { number, cells } of rows) {
    if (number < 10) continue
    const field = (column: string): string => cells[column]?.text.trim() ?? ''
    if (['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].every((column) => field(column) === '')) continue
    const date = historicalDate(field('B'), cells.B?.type ?? '', date1904)
    const rawQuantity = field('C')
    const quantity = parseQuantity(
      /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(rawQuantity) ? rawQuantity.replace(/,/g, '') : rawQuantity
    )
    if (
      date === undefined ||
      quantity === undefined ||
      quantity <= 0 ||
      [
        ['D', 100],
        ['E', 500],
        ['F', 1000],
        ['G', 1500],
        ['H', 500],
        ['I', 2000]
      ].some(([col, max]) => field(String(col)).length > Number(max))
    ) {
      invalidRows.push(number)
      continue
    }
    result.push({
      code,
      description,
      row: number,
      date,
      quantity,
      unit: field('D'),
      supplier: field('E'),
      status: field('F'),
      purpose: field('G'),
      pic: field('H'),
      remark: field('I')
    })
  }
  return { code, rows: result, invalidRows }
}

export function historicalFiles (files: Iterable<File>): File[] {
  return Array.from(files)
    .filter((file) => /\.xlsx$/i.test(file.name) && !file.name.startsWith('~$'))
    .sort((a, b) => filePath(a).localeCompare(filePath(b)))
}

function filePath (file: File): string {
  return file.webkitRelativePath !== '' ? file.webkitRelativePath : file.name
}
