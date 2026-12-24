// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { defaultPriceCurrency, normalizeCode, type Material } from '@hcengineering/materials'

export interface PriceSource {
  file: string
  section?: string | number
  row: number
  text: string
}

interface PriceOption {
  amount: number
  source: PriceSource
}

export interface PriceImportRow {
  key: string
  code: string
  material?: Material
  options: PriceOption[]
  ambiguous?: boolean
}

export const priceImportStatuses = ['new', 'change', 'same', 'conflict', 'unmatched'] as const
export type PriceImportStatus = (typeof priceImportStatuses)[number]

interface TextBlock {
  x: number
  y: number
  text: string
}

export function pdfPriceLines (blocks: TextBlock[]): string[] {
  const rows: Array<{ y: number, blocks: TextBlock[] }> = []
  for (const block of blocks.filter(({ text }) => text.trim() !== '').sort((a, b) => b.y - a.y)) {
    const row = rows[rows.length - 1]
    if (row === undefined || row.y - block.y > 2) rows.push({ y: block.y, blocks: [block] })
    else row.blocks.push(block)
  }
  return rows.map(({ blocks }) =>
    blocks
      .sort((a, b) => a.x - b.x)
      .map(({ text }) => text)
      .join(' ')
  )
}

interface CodeNode {
  children: Map<string, CodeNode>
  materials: Material[]
}
const codeCharacter = /[\p{L}\p{N}_-]/u
const separator = /[\s_-]/
// PDFs usually turn a typed ' into a curly quote, so codes like 200's must still match.
const straightQuotes = (value: string): string => value.replace(/[‘’ʼ`]/g, "'")
const canonicalCode = (value: string): string => normalizeCode(straightQuotes(value)).replace(/[\s_-]/g, '')

function buildCodeIndex (materials: Material[]): CodeNode {
  const root: CodeNode = { children: new Map(), materials: [] }
  for (const material of materials) {
    const code = canonicalCode(material.code)
    if (code === '') continue
    let node = root
    for (const ch of code) {
      let child = node.children.get(ch)
      if (child === undefined) {
        child = { children: new Map(), materials: [] }
        node.children.set(ch, child)
      }
      node = child
    }
    node.materials.push(material)
  }
  return root
}

function findCode (line: string, root: CodeNode): { materials: Material[], start: number, end: number } | undefined {
  const chars = Array.from(line)
  let offset = 0
  for (let start = 0; start < chars.length; start++) {
    const first = chars[start]
    const rawStart = offset
    offset += first.length
    if (separator.test(first) || codeCharacter.test(chars[start - 1] ?? '')) continue
    let longest: ReturnType<typeof findCode>
    let node = root
    let rawEnd = rawStart
    for (let end = start; end < chars.length; end++) {
      const ch = chars[end]
      rawEnd += ch.length
      if (separator.test(ch)) continue
      const next = node.children.get(ch)
      if (next === undefined) break
      node = next
      if (node.materials.length > 0 && !codeCharacter.test(chars[end + 1] ?? '')) {
        longest = { materials: node.materials, start: rawStart, end: rawEnd }
      }
    }
    if (longest !== undefined) return longest
  }
  return undefined
}

function lastAmount (afterCode: string): number | undefined {
  // Ignore embedded quantities such as X12 or 12PCS and consume grouped numbers as one token.
  const amounts =
    /(?<![\p{L}\p{N}_.,+-])(?:FOC|(?:RM\s*)?([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.([0-9]{1,2}))?)(?![\p{L}\p{N}_.,%])/gu
  let last: number | undefined
  for (const match of afterCode.matchAll(amounts)) {
    const whole = match[1]
    last = whole === undefined ? 0 : Number(whole.replaceAll(',', '') + (match[2] === undefined ? '' : '.' + match[2]))
  }
  return last !== undefined && last <= 1e6 ? last : undefined
}

export function parseReferencePrices (lines: PriceSource[], materials: Material[]): PriceImportRow[] {
  const index = buildCodeIndex(materials)
  const rows = new Map<string, PriceImportRow>()
  for (const source of lines) {
    const line = normalizeCode(straightQuotes(source.text))
    const match = findCode(line, index)
    if (match === undefined || match.materials.length !== 1) {
      const code =
        match === undefined
          ? line
            .match(/[\p{L}\p{N}_-]+/gu)
            ?.find(
              (word) =>
                !/^RM\d+$/.test(word) && canonicalCode(word).length >= 4 && /\p{L}/u.test(word) && /\d/.test(word)
            )
          : line.slice(match.start, match.end)
      if (code !== undefined) {
        const key = 'unmatched:' + canonicalCode(code)
        rows.set(key, { key, code, options: [], ambiguous: match !== undefined })
      }
      continue
    }
    const amount = lastAmount(line.slice(match.end))
    if (amount === undefined) continue
    const material = match.materials[0]
    const key = material._id
    let row = rows.get(key)
    if (row === undefined) {
      row = { key, code: material.code, material, options: [] }
      rows.set(key, row)
    }
    const previous = row.options.findIndex((option) => option.amount === amount)
    if (previous >= 0) row.options.splice(previous, 1)
    row.options.push({ amount, source })
  }
  return [...rows.values()]
}

export function referencePriceStatus (
  row: PriceImportRow,
  amount: number | undefined,
  currency: string,
  year: number,
  month: number
): PriceImportStatus {
  const item = row.material
  if (item === undefined) return 'unmatched'
  if (row.options.length > 1) return 'conflict'
  if (item.referencePrice === undefined) return 'new'
  const unchanged =
    item.referencePrice === amount &&
    (item.referenceCurrency ?? defaultPriceCurrency) === currency &&
    (item.referenceYear ?? year) === year &&
    item.referenceMonth === month
  return unchanged ? 'same' : 'change'
}

export function csvPriceRows (input: string): string[][] {
  const sample = input.match(/^(?:"(?:[^"]|"")*"|[^"\r\n])*/)?.[0] ?? ''
  const separators = sample.replace(/"(?:[^"]|"")*"/g, '').match(/[,;\t]/g) ?? []
  const delimiter = [',', ';', '\t'].reduce((best, candidate) =>
    separators.filter((char) => char === candidate).length > separators.filter((char) => char === best).length
      ? candidate
      : best
  )
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endRow = (): void => {
    rows.push([...row, cell])
    row = []
    cell = ''
  }
  const text = input.replace(/^\uFEFF/, '')
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += ch
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      endRow()
      if (ch === '\r' && text[i + 1] === '\n') i++
    } else cell += ch
  }
  if (quoted) throw new Error('CSV 文件格式有误')
  if (row.length > 0 || cell !== '') endRow()
  return rows
}
