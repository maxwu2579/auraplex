// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { createHash } from 'node:crypto'
import core, {
  SortingOrder,
  type Doc,
  type DocumentClassQuery,
  type DomainParams,
  type TxCUD
} from '@hcengineering/core'
import { purchaseClass, validDate, validQty, type MaterialsWrite } from './materialPurchases'
import { materialClass, materialStockScope } from './materialRemoval'

const normalizeCode = (code: string): string => code.normalize('NFKC').trim().toUpperCase()
const text = (value: unknown, limit: number): value is string => typeof value === 'string' && value.length <= limit
interface HistoryRow {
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

function validRow (item: HistoryRow): boolean {
  return (
    item != null &&
    text(item.code, 120) &&
    normalizeCode(item.code) !== '' &&
    text(item.description, 350) &&
    Number.isSafeInteger(item.row) &&
    item.row >= 10 &&
    item.row <= 1048576 &&
    validDate(item.date) &&
    validQty(item.quantity) &&
    text(item.unit, 100) &&
    text(item.supplier, 500) &&
    text(item.status, 1000) &&
    text(item.purpose, 1500) &&
    text(item.pic, 500) &&
    text(item.remark, 2000)
  )
}

export function historyFingerprint (item: Pick<HistoryRow, 'code' | 'date' | 'quantity' | 'supplier' | 'row'>): string {
  return createHash('sha256')
    .update(
      JSON.stringify([normalizeCode(item.code), item.date, item.quantity, normalizeCode(item.supplier), item.row])
    )
    .digest('hex')
}

export async function importHistoricalPurchases (
  args: DomainParams,
  access: MaterialsWrite
): Promise<{ imported?: number, skipped?: number, error?: string }> {
  if (!Array.isArray(args.rows) || args.rows.length === 0 || args.rows.length > 50 || !args.rows.every(validRow)) {
    return { error: 'invalid' }
  }
  const rows: HistoryRow[] = args.rows
  const code = normalizeCode(rows[0].code)
  if (rows.some((row) => normalizeCode(row.code) !== code)) return { error: 'invalid' }
  const { actor, factory, findOne, apply } = access
  const space = core.space.Workspace
  for (let attempt = 0; attempt < 8; attempt++) {
    const material = await findOne(materialClass, { normalizedCode: code, space })
    const latest = await findOne(
      purchaseClass,
      { historyCode: code, space },
      { sort: { historySequence: SortingOrder.Descending } }
    )
    let sequence = latest?.historySequence ?? 0
    const txes: TxCUD<Doc>[] = []
    const absent: DocumentClassQuery<Doc>[] = []
    const seen = new Set<string>()
    for (const item of rows) {
      const fingerprint = historyFingerprint(item)
      if (seen.has(fingerprint)) continue
      seen.add(fingerprint)
      if ((await findOne(purchaseClass, { historyFingerprint: fingerprint, space })) !== undefined) continue
      let number: string
      do {
        number = 'HIST-' + code + '-' + ++sequence
      } while ((await findOne(purchaseClass, { normalizedNumber: number.replace(/\s+/gu, ''), space })) !== undefined)
      const normalizedNumber = number.replace(/\s+/gu, '')
      absent.push(
        { _class: purchaseClass, query: { historyFingerprint: fingerprint } },
        { _class: purchaseClass, query: { normalizedNumber } }
      )
      const stamp = Date.parse(item.date + 'T12:00:00Z')
      txes.push(
        factory.createTxCreateDoc(purchaseClass, space, {
          number,
          normalizedNumber,
          supplier: item.supplier.trim(),
          orderDate: item.date,
          notes: [
            ['用途 / Purpose', item.purpose],
            ['经办人 / PIC', item.pic],
            ['备注 / Remark', item.remark]
          ]
            .filter(([, value]) => value.trim() !== '')
            .map(([label, value]) => label + ': ' + value.trim())
            .join('\n'),
          lines: [
            {
              id: fingerprint,
              name: material?.name ?? [item.code.trim(), item.description.trim()].filter(Boolean).join(' · '),
              quantity: item.quantity,
              unit: item.unit.trim(),
              material: material?._id
            }
          ],
          status: 'received',
          receivedOn: stamp,
          history: [{ status: 'received', actor, time: stamp }],
          revision: 0,
          source: 'historical',
          originalStatus: item.status,
          historyCode: code,
          historySequence: sequence,
          historyFingerprint: fingerprint
        })
      )
    }
    if (txes.length === 0) return { imported: 0, skipped: rows.length }
    const match = material === undefined ? [] : [{ _class: materialClass, query: { _id: material._id, space } }]
    if (
      await apply(factory.createTxApplyIf(space, materialStockScope, match, absent, txes, 'materials-history-import'))
    ) {
      return { imported: txes.length, skipped: rows.length - txes.length }
    }
  }
  return { error: 'conflict' }
}
