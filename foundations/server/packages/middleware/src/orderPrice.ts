// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { type AccountUuid, type Class, type Doc, type DomainParams, type Ref } from '@hcengineering/core'
import type { MaterialsWrite } from './materialPurchases'

interface OrderPrice extends Doc {
  total: string
  paid: string
  currency: string
}
export interface OrderShare extends Doc {
  order: Ref<Doc>
  key: string
  actor: AccountUuid
}
interface PricedOrder extends Doc {
  paidAmount?: string
}

export const orderPriceClass = 'departments:class:OrderPrice' as Ref<Class<OrderPrice>>
export const orderShareClass = 'departments:class:OrderShare' as Ref<Class<OrderShare>>
/** Read and written only through checked requests, never through ordinary reads, history or broadcasts. */
export const isOrderSecret = (cls: unknown): boolean => cls === orderPriceClass || cls === orderShareClass
export const orderPriceDomain = 'order_prices'
/** The entry in the module permissions of a department that opens prices. */
export const orderPriceModule = 'orderPrices'
const orderClass = 'departments:class:Order' as Ref<Class<PricedOrder>>
const amount = /^(\d{1,12}(\.\d{1,2})?)?$/
export const orderCurrencies = ['MYR', 'SGD', 'USD', 'CNY', 'EUR']

export async function orderPriceRequest (
  args: DomainParams,
  level: 'none' | 'view' | 'edit',
  access: Pick<MaterialsWrite, 'factory' | 'findOne' | 'apply'>
): Promise<{ allowed: boolean, canEdit?: boolean, total?: string, paid?: string, currency?: string, error?: string }> {
  if (level === 'none') return { allowed: false }
  if (typeof args.order !== 'string') return { allowed: true, error: 'invalid' }
  const order = await access.findOne(orderClass, { _id: args.order as Ref<PricedOrder> })
  if (order === undefined) return { allowed: true, error: 'invalid' }
  const id = args.order as Ref<OrderPrice>
  const before = await access.findOne(orderPriceClass, { _id: id })
  if (args.op === 'read') {
    // Orders paid before prices were kept apart still hold the amount themselves.
    return {
      allowed: true,
      canEdit: level === 'edit',
      total: before?.total ?? '',
      paid: before?.paid ?? order.paidAmount ?? '',
      currency: before?.currency ?? ''
    }
  }
  const { total, paid, currency } = args
  if (args.op !== 'save' || level !== 'edit') return { allowed: true, error: 'forbidden' }
  if (
    typeof total !== 'string' ||
    typeof paid !== 'string' ||
    !amount.test(total) ||
    !amount.test(paid) ||
    (currency !== '' && !orderCurrencies.includes(currency))
  ) {
    return { allowed: true, error: 'invalid' }
  }
  const values = { total, paid, currency }
  const change =
    before === undefined
      ? access.factory.createTxCreateDoc(orderPriceClass, core.space.Workspace, values, id)
      : access.factory.createTxUpdateDoc(orderPriceClass, before.space, id, values)
  const batch = access.factory.createTxApplyIf(
    core.space.Workspace,
    'order-price:' + id,
    before === undefined ? [] : [{ _class: orderPriceClass, query: { _id: id, modifiedOn: before.modifiedOn } }],
    before === undefined ? [{ _class: orderPriceClass, query: { _id: id } }] : [],
    [change],
    'order-price'
  )
  return (await access.apply(batch))
    ? { allowed: true, canEdit: true, ...values }
    : { allowed: true, error: 'conflict' }
}

/**
 * Removes prices from anything read from the database: records of the price and visitor link classes and their history always,
 * and the amount that older orders and their actions still carry unless the reader may see prices.
 */
export function withoutPrices (value: unknown, keepAmounts: boolean): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => withoutPrices(item, keepAmounts)).filter((item) => item !== undefined)
  }
  if (value === null || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  if (isOrderSecret(record._class) || isOrderSecret(record.objectClass)) return undefined
  return Object.fromEntries(
    Object.entries(record).flatMap(([key, item]) =>
      key === 'paidAmount' && !keepAmounts ? [] : [[key, withoutPrices(item, keepAmounts)]]
    )
  )
}
