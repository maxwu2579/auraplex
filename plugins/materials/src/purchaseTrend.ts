// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Material } from './index'
import type { PurchaseOrder } from './purchasing'
import type { Ref } from '@hcengineering/core'

export type TrendRange = 12 | 24 | 'all'

export interface PurchaseMonth {
  month: string
  quantity: number
  orders: number
  averagePrice: number | null
}

const monthIndex = (date: Date): number => date.getFullYear() * 12 + date.getMonth()

/** Count each purchase order once per month; average prices are weighted by units with a known price. */
export function purchaseTrend (
  orders: Array<
  Pick<PurchaseOrder, 'status' | 'receivedOn' | 'lines'> & Partial<Pick<PurchaseOrder, 'source' | 'orderDate'>>
  >,
  material: Ref<Material>,
  range: TrendRange = 12,
  today = new Date()
): PurchaseMonth[] {
  const current = monthIndex(today)
  const byMonth = new Map<number, { quantity: number, orders: number, pricedUnits: number, value: number }>()
  for (const order of orders) {
    if (order.status !== 'received' || order.receivedOn === undefined) continue
    const month =
      order.source === 'historical' && order.orderDate !== undefined
        ? Number(order.orderDate.slice(0, 4)) * 12 + Number(order.orderDate.slice(5, 7)) - 1
        : monthIndex(new Date(order.receivedOn))
    if (!Number.isFinite(month) || month > current) continue
    if (range !== 'all' && month <= current - range) continue
    const lines = order.lines.filter((line) => line.material === material)
    if (lines.length === 0) continue
    const row = byMonth.get(month) ?? { quantity: 0, orders: 0, pricedUnits: 0, value: 0 }
    row.orders++
    for (const line of lines) {
      const units = Math.round(line.quantity * 1000)
      row.quantity += units
      if (line.unitPrice !== undefined) {
        row.pricedUnits += units
        row.value += units * line.unitPrice
      }
    }
    byMonth.set(month, row)
  }
  if (byMonth.size === 0) return []
  const start = range === 'all' ? Math.min(...byMonth.keys()) : current - range + 1
  const months: PurchaseMonth[] = []
  for (let index = start; index <= current; index++) {
    const row = byMonth.get(index)
    const month = Math.floor(index / 12) + '-' + String((index % 12) + 1).padStart(2, '0')
    months.push({
      month,
      quantity: (row?.quantity ?? 0) / 1000,
      orders: row?.orders ?? 0,
      averagePrice: row !== undefined && row.pricedUnits > 0 ? row.value / row.pricedUnits : null
    })
  }
  return months
}
