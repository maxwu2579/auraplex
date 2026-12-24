// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { AccountUuid, DomainParams, OperationDomain, Ref } from '@hcengineering/core'
import type { Order, WorkOrder, WorkOrderPart } from '@hcengineering/departments'
import { getMetadata } from '@hcengineering/platform'
import presentation, { getClient } from '@hcengineering/presentation'

type Say = (zh: string, en: string) => string

/** What a person fills in; the date is a day such as 2026-12-24. */
export interface WorkOrderForm {
  title: string
  kind: WorkOrder['kind']
  customer: string
  contact: string
  phone: string
  address: string
  order: Ref<Order> | null
  date: string
  assignee: AccountUuid
  work: string
  parts: WorkOrderPart[]
  showPhotos: boolean
}

const zoneShift = 8 * 3600_000
export const dayOf = (time: number): string => new Date(time + zoneShift).toISOString().slice(0, 10)
const timeOf = (day: string): number => new Date(day + 'T12:00:00+08:00').getTime()

export function formOf (item: WorkOrder): WorkOrderForm {
  const { title, kind, customer, contact, phone, address, order, date, assignee, work, parts, showPhotos } = item
  return {
    title,
    kind,
    customer,
    contact,
    phone,
    address,
    order,
    date: dayOf(date),
    assignee,
    work,
    parts: parts.map((it) => ({ ...it })),
    showPhotos
  }
}
export function tidyForm (form: WorkOrderForm): WorkOrderForm {
  const trim = (value: string): string => value.trim()
  return {
    ...form,
    title: trim(form.title),
    customer: trim(form.customer),
    contact: trim(form.contact),
    phone: trim(form.phone),
    address: trim(form.address),
    work: trim(form.work),
    parts: form.parts
      .filter((it) => trim(it.name) !== '')
      .map((it) => ({ ...it, code: trim(it.code), name: trim(it.name), unit: trim(it.unit) }))
  }
}
export const sameForm = (a: WorkOrderForm, b: WorkOrderForm): boolean => {
  const key = (form: WorkOrderForm): string =>
    JSON.stringify([
      form.title,
      form.kind,
      form.customer,
      form.contact,
      form.phone,
      form.address,
      form.order,
      form.date,
      form.assignee,
      form.work,
      form.showPhotos,
      form.parts.map((it) => [it.material ?? '', it.code, it.name, it.quantity, it.unit, it.photo ?? ''])
    ])
  return key(a) === key(b)
}
export const formValues = (form: WorkOrderForm): DomainParams => ({ ...form, date: timeOf(form.date) })

export async function workOrderRequest (args: DomainParams): Promise<{ id?: string, error?: string }> {
  return (await getClient().domainRequest<{ id?: string, error?: string }>('work-order' as OperationDomain, args)).value
}
export async function orderShareRequest (
  order: Ref<Order>,
  op: 'read' | 'on' | 'off'
): Promise<{ key?: string, canEdit?: boolean, error?: string }> {
  return (
    await getClient().domainRequest<{ key?: string, canEdit?: boolean, error?: string }>(
      'order-share' as OperationDomain,
      { op, order }
    )
  ).value
}

export function workOrderError (error: string | undefined, L: Say): string {
  switch (error) {
    case 'invalid':
      return L(
        '有内容没填对。工作、客户、负责人必须填，物料数量要大于 0。',
        'Something is missing. Job, customer and person in charge are required, and quantities must be above 0.'
      )
    case 'forbidden':
      return L(
        '只有建单人、负责人和管理员可以改这张工作单。',
        'Only its author, the person in charge and admins can change it.'
      )
    case 'conflict':
      return L(
        '刚才有人改过这张工作单，你的内容还没保存。请先复制要留的字，再返回重新打开。',
        'Someone just changed this work order and your changes are not saved. Copy what you need, then open it again.'
      )
    case 'signed':
      return L('顾客已经签名，内容锁住了。', 'The customer has signed, so it is locked.')
    case 'missing':
      return L('这个内容已经被删除。', 'This has been deleted.')
    case 'order':
      return L('找不到这张订单，请重新选择。', 'That order was not found, please choose again.')
    case 'full':
      return L('一张工作单最多放 60 个照片和视频。', 'A work order holds up to 60 photos and videos.')
    default:
      return L('没有保存成功，请检查网络再试。', 'Could not save. Check the connection and try again.')
  }
}

/** crypto.randomUUID is missing on plain http pages. */
export function newRequestId (): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (it) => it.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

export async function mailService (path: string, body?: unknown): Promise<any> {
  const response = await fetch('/prospect-mail-api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: 'Bearer ' + (getMetadata(presentation.metadata.Token) ?? ''),
      'Content-Type': 'application/json'
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
  const data = await response.json().catch(() => ({}))
  return response.ok ? data : { ...data, failed: true }
}
