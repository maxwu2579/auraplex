// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { AccountUuid, Doc, Ref } from '@hcengineering/core'
import type { Material } from './index'

export interface ReferencePrice {
  amount: number
  currency: string
  year: number
}
export interface ReferencePriceChange {
  actor: AccountUuid
  time: number
  previous?: ReferencePrice
  next: ReferencePrice
}
export interface QuotationLine {
  id: string
  material?: Ref<Material>
  code: string
  name: string
  quantity: number
  unitPrice: number
  referencePrice?: number
  referenceCurrency?: string
  optional?: boolean
}
export interface QuotationDiscount {
  kind: 'amount' | 'percent'
  value: number
}
export type QuotationStatus = 'draft' | 'sent'
export const quotationCategories = ['TRADING', 'MANUFACTURING', 'SERVICE'] as const
export type QuotationCategory = typeof quotationCategories[number]
export const defaultQuotationTerm = 'Additional mechanical parts & controls out of this quotation will be charged accordingly'
export interface QuotationCompany {
  name: string
  registration: string
  address: string
  phone: string
  fax: string
  email: string
  terms: string[]
  footerText: string
  footerUrl: string
  logo: string
}
export interface QuotationSigner {
  name?: string
  initials: string
  phone: string
  title: string
  email: string
  signature: string
}
export interface QuotationSettings extends Doc {
  company?: QuotationCompany
  signer?: QuotationSigner
  revision: number
}
export interface Quotation extends Doc {
  number: string
  year: number
  sequence: number
  customer: string
  customerAddress?: string
  customerPhone?: string
  customerFax?: string
  category?: QuotationCategory
  terms?: string[]
  contact: string
  quoteDate: string
  validDays: number
  notes: string
  currency: string
  lines: QuotationLine[]
  discount?: QuotationDiscount | null
  status: QuotationStatus
  author: AccountUuid
  revision: number
}

export const defaultPriceCurrency = 'MYR'
export const isFreeLine = (line: Pick<QuotationLine, 'unitPrice'>): boolean => line.unitPrice === 0

/** Round each extended price to cents before summing and clamp discounts to the subtotal. */
export function quoteTotals (
  lines: Array<Pick<QuotationLine, 'quantity' | 'unitPrice' | 'optional'>>,
  discount?: QuotationDiscount | null
): { amounts: number[], subtotal: number, discount: number, total: number } {
  const amounts = lines.map(({ quantity, unitPrice }) => {
    const units = Math.round(quantity * 1000)
    const price = Math.round(unitPrice * 100)
    if (!Number.isSafeInteger(units) || units < 0 || !Number.isSafeInteger(price) || price < 0) return 0
    const thousandths = BigInt(units)
    const cents = BigInt(price)
    return Number((thousandths * cents + BigInt(500)) / BigInt(1000))
  })
  const subtotal = amounts.reduce((sum, amount, index) => sum + (lines[index].optional === true ? 0 : amount), 0)
  const requested = Math.round((discount?.value ?? 0) * 100)
  const cents = Number.isSafeInteger(requested) ? requested : 0
  const rawDiscount = discount?.kind === 'percent'
    ? Number((BigInt(subtotal) * BigInt(cents) + BigInt(5000)) / BigInt(10000))
    : cents
  const reduction = Math.max(0, Math.min(subtotal, rawDiscount))
  return { amounts: amounts.map((amount) => amount / 100), subtotal: subtotal / 100,
    discount: reduction / 100, total: (subtotal - reduction) / 100 }
}
