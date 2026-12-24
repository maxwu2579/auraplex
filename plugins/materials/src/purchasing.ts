// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { AccountUuid, Doc, Ref } from '@hcengineering/core'
import type { Material } from './index'

export const purchaseStatuses = ['ordered', 'shipping', 'received', 'problem'] as const
export const purchaseIssues = ['wrong', 'short', 'damaged', 'other'] as const
export type PurchaseStatus = (typeof purchaseStatuses)[number]
export type PurchaseIssue = (typeof purchaseIssues)[number]
export type ReceiptStatus = 'pending' | 'partial' | 'stocked' | 'historical'
export type PurchasePhotoKind = 'purchase' | 'receipt' | 'problem'

export interface PurchaseLine {
  id: string
  name: string
  quantity: number
  unit?: string
  unitPrice?: number
  material?: Ref<Material>
  stockedOn?: number
}

export interface PurchaseChange {
  status: PurchaseStatus
  actor: AccountUuid
  time: number
  issue?: PurchaseIssue
  detail?: string
  /** An administrator confirmed the delivery without a receipt photo. */
  noPhoto?: boolean
}

export interface PurchaseOrder extends Doc {
  number: string
  normalizedNumber: string
  supplier: string
  orderDate: string
  notes: string
  lines: PurchaseLine[]
  status: PurchaseStatus
  history: PurchaseChange[]
  receivedOn?: number
  source?: 'historical'
  originalStatus?: string
  historyCode?: string
  historySequence?: number
  historyFingerprint?: string
  revision: number
  photos?: number
}

export function receiptStatus (
  lines: Array<Pick<PurchaseLine, 'stockedOn'>>,
  source?: PurchaseOrder['source']
): ReceiptStatus {
  // Imported history never moves stock, so it must not show up as waiting to be stocked.
  if (source === 'historical') return 'historical'
  const stocked = lines.filter((line) => line.stockedOn !== undefined).length
  if (stocked === 0) return 'pending'
  return stocked === lines.length ? 'stocked' : 'partial'
}

export function purchaseMaterialDeleted (
  line: Pick<PurchaseLine, 'material'>,
  available: ReadonlySet<Ref<Material>>
): boolean {
  return line.material !== undefined && !available.has(line.material)
}

export function currentDateInput (date = new Date()): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-')
}
