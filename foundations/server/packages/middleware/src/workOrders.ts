// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { randomBytes } from 'crypto'
import core, {
  generateId,
  type AccountUuid,
  type Class,
  type Data,
  type Doc,
  type DocumentClassQuery,
  type DomainParams,
  type Ref,
  type Tx
} from '@hcengineering/core'
import type { MaterialsWrite } from './materialPurchases'
import { orderShareClass, type OrderShare } from './orderPrice'

interface Part {
  material?: string
  code: string
  name: string
  quantity: number
  unit: string
  photo?: string
}
interface Signature {
  image: string
  name: string
  at: number
  by: AccountUuid
}
export interface WorkOrder extends Doc {
  number: string
  title: string
  kind: string
  customer: string
  contact: string
  phone: string
  address: string
  order: Ref<Doc> | null
  orderNumber: string
  date: number
  assignee: AccountUuid
  actor: AccountUuid
  work: string
  parts: Part[]
  showPhotos: boolean
  signature: Signature | null
  voided: Array<{ name: string, at: number, openedBy: AccountUuid, openedAt: number }>
}
interface Media extends Doc {
  workOrder: Ref<WorkOrder>
  actor: AccountUuid
  kind: string
  name: string
  thumb: string
  file: string
}
interface OrderRecord extends Doc {
  number: string
  salesOwner: AccountUuid
}

export const workOrderDomain = 'work-order'
export const orderShareDomain = 'order-share'
export const workOrderClass = 'departments:class:WorkOrder' as Ref<Class<WorkOrder>>
export const workOrderMediaClass = 'departments:class:WorkOrderMedia' as Ref<Class<Media>>
export const workOrderMailClass = 'departments:class:WorkOrderMail' as Ref<Class<Doc>>
export const workOrderClasses: Array<Ref<Class<Doc>>> = [workOrderClass, workOrderMediaClass, workOrderMailClass]
const orderClass = 'departments:class:Order' as Ref<Class<OrderRecord>>
const kinds = ['repair', 'service', 'install', 'other']
const jpeg = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/
const png = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/
const maxMedia = 60

type WorkValues = Pick<
WorkOrder,
| 'title'
| 'kind'
| 'customer'
| 'contact'
| 'phone'
| 'address'
| 'date'
| 'assignee'
| 'work'
| 'parts'
| 'showPhotos'
> & { order: Ref<Doc> | null }

const text = (value: unknown, max: number, min = 0): value is string =>
  typeof value === 'string' && value.length <= max && value.trim().length >= min

function readPart (value: any): Part | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const { material, code, name, quantity, unit, photo } = value
  if (
    !text(code, 80) ||
    !text(name, 200, 1) ||
    !text(unit, 20) ||
    typeof quantity !== 'number' ||
    !(quantity > 0) ||
    quantity > 1_000_000
  ) {
    return undefined
  }
  if (material != null && !text(material, 100, 1)) return undefined
  if (photo != null && !(text(photo, 20_000) && jpeg.test(photo))) return undefined
  return {
    ...(material == null ? {} : { material }),
    code: code.trim(),
    name: name.trim(),
    quantity,
    unit: unit.trim(),
    ...(photo == null ? {} : { photo })
  }
}

export function readWorkOrder (value: any): WorkValues | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const { title, kind, customer, contact, phone, address, order, date, assignee, work, showPhotos } = value
  if (
    !text(title, 120, 1) ||
    !text(customer, 120, 1) ||
    !text(contact, 80) ||
    !text(phone, 40) ||
    !text(address, 300) ||
    !text(work, 5000)
  ) {
    return undefined
  }
  if (
    !kinds.includes(kind) ||
    !Number.isSafeInteger(date) ||
    date <= 0 ||
    !text(assignee, 100, 1) ||
    typeof showPhotos !== 'boolean'
  ) {
    return undefined
  }
  if (order !== null && !text(order, 100, 1)) return undefined
  if (!Array.isArray(value.parts) || value.parts.length > 100) return undefined
  const read: Array<Part | undefined> = value.parts.map(readPart)
  const parts = read.filter((part): part is Part => part !== undefined)
  if (parts.length !== read.length) return undefined
  return {
    title: title.trim(),
    kind,
    customer: customer.trim(),
    contact: contact.trim(),
    phone: phone.trim(),
    address: address.trim(),
    order: order as Ref<Doc> | null,
    date,
    assignee: assignee as AccountUuid,
    work: work.trim(),
    parts,
    showPhotos
  }
}

export interface WorkOrderAccess extends MaterialsWrite {
  admin: boolean
  now: number
}
export interface WorkOrderResult {
  id?: string
  error?: 'invalid' | 'forbidden' | 'conflict' | 'signed' | 'missing' | 'order' | 'full'
}

/** Creates and changes work orders. A customer's signature locks everything until someone opens the work order again. */
export async function workOrderRequest (args: DomainParams, access: WorkOrderAccess): Promise<WorkOrderResult> {
  const { actor, factory } = access
  const commit = async (
    scope: string,
    match: Array<DocumentClassQuery<Doc>>,
    notMatch: Array<DocumentClassQuery<Doc>>,
    txes: Tx[]
  ): Promise<boolean> =>
    await access.apply(factory.createTxApplyIf(core.space.Workspace, scope, match, notMatch, txes as any, 'work-order'))
  const withOrder = async (values: WorkValues): Promise<(WorkValues & { orderNumber: string }) | undefined> => {
    if (values.order === null) return { ...values, orderNumber: '' }
    const order = await access.findOne(orderClass, { _id: values.order as Ref<OrderRecord> })
    return order === undefined ? undefined : { ...values, orderNumber: order.number }
  }

  if (args.op === 'create') {
    const input = readWorkOrder(args.values)
    if (input === undefined) return { error: 'invalid' }
    const values = await withOrder(input)
    if (values === undefined) return { error: 'order' }
    // Someone else may take the same number at the same moment.
    for (let attempt = 0; attempt < 5; attempt++) {
      const used = await access.findAll(workOrderClass, {}, { projection: { number: 1 } })
      const highest = used.reduce((max, it) => Math.max(max, Number(/^WO-(\d+)$/.exec(it.number)?.[1] ?? 0)), 0)
      const number = `WO-${String(highest + 1).padStart(4, '0')}`
      const id = generateId<WorkOrder>()
      const data: Data<WorkOrder> = { ...values, number, actor, signature: null, voided: [] }
      if (
        await commit(
          'work-order-number',
          [],
          [{ _class: workOrderClass, query: { number } as any }],
          [factory.createTxCreateDoc(workOrderClass, core.space.Workspace, data, id)]
        )
      ) {
        return { id }
      }
    }
    return { error: 'conflict' }
  }

  if (!text(args.id, 100, 1)) return { error: 'invalid' }
  const id = args.id as Ref<WorkOrder>
  const item = await access.findOne(workOrderClass, { _id: id })
  if (item === undefined) return { error: 'missing' }
  if (!access.admin && item.actor !== actor && item.assignee !== actor) return { error: 'forbidden' }
  // Only the version the person was looking at may be changed.
  const same = [{ _class: workOrderClass, query: { _id: id, modifiedOn: item.modifiedOn } }] as Array<
  DocumentClassQuery<Doc>
  >
  const update = async (operations: Partial<Data<WorkOrder>>): Promise<WorkOrderResult> =>
    (await commit(
      'work-order:' + id,
      same,
      [],
      [factory.createTxUpdateDoc(workOrderClass, item.space, id, operations)]
    ))
      ? { id }
      : { error: 'conflict' }

  if (args.op === 'remove') {
    if (!access.admin) return { error: 'forbidden' }
    const media = await access.findAll(workOrderMediaClass, { workOrder: id })
    const mails = await access.findAll(workOrderMailClass, { workOrder: id } as any)
    return (await commit(
      'work-order:' + id,
      same,
      [],
      [...media, ...mails, item].map((doc) => factory.createTxRemoveDoc(doc._class, doc.space, doc._id))
    ))
      ? {}
      : { error: 'conflict' }
  }
  if (args.op === 'reopen') {
    const old = item.signature
    if (old === null) return { id }
    return await update({
      signature: null,
      voided: [...item.voided, { name: old.name, at: old.at, openedBy: actor, openedAt: access.now }].slice(-50)
    })
  }
  if (item.signature !== null) return { error: 'signed' }
  if (args.op === 'save') {
    const input = readWorkOrder(args.values)
    if (input === undefined) return { error: 'invalid' }
    if (args.modifiedOn !== item.modifiedOn) return { error: 'conflict' }
    const values = await withOrder(input)
    return values === undefined ? { error: 'order' } : await update(values)
  }
  if (args.op === 'sign') {
    if (args.modifiedOn !== item.modifiedOn) return { error: 'conflict' }
    if (!text(args.name, 80, 1) || !text(args.image, 80_000) || !png.test(args.image) || item.work === '') {
      return { error: 'invalid' }
    }
    return await update({ signature: { image: args.image, name: args.name.trim(), at: access.now, by: actor } })
  }
  if (args.op === 'addMedia') {
    const { kind, name, thumb, file } = args
    if (
      (kind !== 'photo' && kind !== 'video') ||
      !text(name, 200) ||
      !text(thumb, 80_000) ||
      !jpeg.test(thumb) ||
      typeof file !== 'string' ||
      !/^[\w-]{8,100}$/.test(file)
    ) {
      return { error: 'invalid' }
    }
    if ((await access.findAll(workOrderMediaClass, { workOrder: id }, { projection: { _id: 1 } })).length >= maxMedia) {
      return { error: 'full' }
    }
    const added = factory.createTxCreateDoc(workOrderMediaClass, core.space.Workspace, {
      workOrder: id,
      actor,
      kind,
      name,
      thumb,
      file
    })
    return (await commit(
      'work-order:' + id,
      [{ _class: workOrderClass, query: { _id: id, signature: null } as any }],
      [],
      [added]
    ))
      ? { id: added.objectId }
      : { error: 'conflict' }
  }
  if (args.op === 'removeMedia') {
    const media = text(args.media, 100, 1)
      ? await access.findOne(workOrderMediaClass, { _id: args.media as Ref<Media>, workOrder: id })
      : undefined
    if (media === undefined) return { error: 'missing' }
    return (await commit(
      'work-order:' + id,
      [{ _class: workOrderClass, query: { _id: id, signature: null } as any }],
      [],
      [factory.createTxRemoveDoc(workOrderMediaClass, media.space, media._id)]
    ))
      ? { id }
      : { error: 'conflict' }
  }
  return { error: 'invalid' }
}

/** The visitor link of one order. Turning it on always makes a new key, so an older QR code stops working. */
export async function orderShareRequest (
  args: DomainParams,
  access: Pick<WorkOrderAccess, 'actor' | 'admin' | 'factory' | 'findOne' | 'apply'>
): Promise<{ key?: string, canEdit?: boolean, error?: string }> {
  if (!text(args.order, 100, 1)) return { error: 'invalid' }
  const order = await access.findOne(orderClass, { _id: args.order as Ref<OrderRecord> })
  if (order === undefined) return { error: 'missing' }
  const canEdit = access.admin || order.salesOwner === access.actor
  const id = ('departments:order-share:' + order._id) as Ref<OrderShare>
  const before = await access.findOne(orderShareClass, { _id: id })
  if (args.op === 'read') return { key: before?.key ?? '', canEdit }
  if (args.op !== 'on' && args.op !== 'off') return { error: 'invalid' }
  if (!canEdit) return { error: 'forbidden' }
  const key = args.op === 'on' ? randomBytes(24).toString('hex') : ''
  const change =
    before === undefined
      ? access.factory.createTxCreateDoc(
        orderShareClass,
        core.space.Workspace,
        { order: order._id, key, actor: access.actor },
        id
      )
      : access.factory.createTxUpdateDoc(orderShareClass, before.space, id, { key, actor: access.actor })
  const done = await access.apply(
    access.factory.createTxApplyIf(
      core.space.Workspace,
      'order-share:' + id,
      before === undefined ? [] : [{ _class: orderShareClass, query: { _id: id, modifiedOn: before.modifiedOn } }],
      before === undefined ? [{ _class: orderShareClass, query: { _id: id } }] : [],
      [change],
      'order-share'
    )
  )
  return done ? { key, canEdit } : { error: 'conflict' }
}
