// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { TxFactory, TxProcessor, type TxApplyIf } from '@hcengineering/core'
import { orderShareRequest, readWorkOrder, workOrderRequest } from './workOrders'

const values = (extra: any = {}): any => ({
  title: 'Fix',
  kind: 'repair',
  customer: 'Fake Foods',
  contact: '',
  phone: '',
  address: '',
  order: null,
  date: 1000,
  assignee: 'worker',
  work: 'Cleaned',
  parts: [{ material: 'm1', code: 'R-1', name: 'Roller', quantity: 2, unit: 'pcs' }],
  showPhotos: false,
  ...extra
})
const image = 'data:image/png;base64,AAAA'
const thumb = 'data:image/jpeg;base64,AAAA'

function store (docs: any[] = []): any {
  let clock = 1
  const matches = (doc: any, cls: string, query: any): boolean =>
    doc._class === cls && Object.entries(query).every(([key, value]) => (doc[key] ?? null) === value)
  const access = (actor: string, admin = false): any => ({
    actor,
    admin,
    now: 5000,
    factory: new TxFactory(actor as any, true),
    findOne: async (cls: string, query: any) => docs.find((it) => matches(it, cls, query)),
    findAll: async (cls: string, query: any) => docs.filter((it) => matches(it, cls, query)),
    apply: async (batch: TxApplyIf) => {
      const has = ({ _class, query }: any): boolean => docs.some((it) => matches(it, _class, query))
      if (batch.match?.every(has) !== true || batch.notMatch?.some(has) === true) return false
      for (const tx of batch.txes) {
        tx.modifiedOn = ++clock
        if (tx._class === core.class.TxCreateDoc) docs.push(TxProcessor.createDoc2Doc(tx as any))
        else {
          const at = docs.findIndex((it) => it._id === tx.objectId)
          if (tx._class === core.class.TxRemoveDoc) docs.splice(at, 1)
          else docs[at] = TxProcessor.updateDoc2Doc({ ...docs[at] }, tx as any)
        }
      }
      return true
    }
  })
  return { docs, access }
}

test('only complete values are taken', () => {
  expect(readWorkOrder(values())).toBeDefined()
  for (const bad of [
    { title: ' ' },
    { kind: 'x' },
    { date: 0 },
    { assignee: '' },
    { order: 5 },
    { parts: [{ code: '', name: 'x', unit: '', quantity: 0 }] },
    { parts: [{ code: '', name: 'x', unit: '', quantity: 1, photo: 'https://elsewhere.test/a.jpg' }] }
  ]) {
    expect(readWorkOrder(values(bad))).toBeUndefined()
  }
})

test('numbers go up and only the author, the person in charge and admins change a work order', async () => {
  const { docs, access } = store([{ _id: 'o1', _class: 'departments:class:Order', number: 'ORD-0001' }])
  const { id } = await workOrderRequest({ op: 'create', values: values({ order: 'o1' }) }, access('author'))
  await workOrderRequest({ op: 'create', values: values() }, access('author'))
  expect(docs.slice(1).map((it: any) => it.number)).toEqual(['WO-0001', 'WO-0002'])
  expect(docs[1]).toMatchObject({ orderNumber: 'ORD-0001', actor: 'author' })
  expect(await workOrderRequest({ op: 'create', values: values({ order: 'gone' }) }, access('author'))).toEqual({
    error: 'order'
  })
  const item = (): any => docs.find((it: any) => it._id === id)
  const save = async (who: any, title: string, modifiedOn = item().modifiedOn): Promise<any> =>
    await workOrderRequest({ op: 'save', id, modifiedOn, values: values({ title }) }, who)
  expect(await save(access('stranger'), 'x')).toEqual({ error: 'forbidden' })
  const seen = item().modifiedOn
  expect(await save(access('worker'), 'by worker')).toEqual({ id })
  expect(await save(access('author'), 'too late', seen)).toEqual({ error: 'conflict' })
  expect(await save(access('boss', true), 'by boss')).toEqual({ id })
  expect(await workOrderRequest({ op: 'remove', id }, access('author'))).toEqual({ error: 'forbidden' })
  await workOrderRequest({ op: 'addMedia', id, kind: 'photo', name: '', thumb, file: 'file-12345' }, access('author'))
  expect(await workOrderRequest({ op: 'remove', id }, access('boss', true))).toEqual({})
  expect(docs.map((it: any) => it.number)).toEqual(['ORD-0001', 'WO-0002'])
})

test('a signature locks everything until the work order is opened again, and that is remembered', async () => {
  const { docs, access } = store()
  const who = access('author')
  const { id } = await workOrderRequest({ op: 'create', values: values() }, who)
  const item = (): any => docs.find((it: any) => it._id === id)
  const media = async (): Promise<any> =>
    await workOrderRequest({ op: 'addMedia', id, kind: 'video', name: 'a.mp4', thumb, file: 'file-12345' }, who)
  const added = await media()
  expect(await workOrderRequest({ op: 'sign', id, modifiedOn: 0, name: 'Mr Fake', image }, who)).toEqual({
    error: 'conflict'
  })
  expect(await workOrderRequest({ op: 'sign', id, modifiedOn: item().modifiedOn, name: ' ', image }, who)).toEqual({
    error: 'invalid'
  })
  expect(
    await workOrderRequest({ op: 'sign', id, modifiedOn: item().modifiedOn, name: 'Mr Fake', image }, who)
  ).toEqual({ id })
  expect(item().signature).toEqual({ image, name: 'Mr Fake', at: 5000, by: 'author' })
  expect(
    await workOrderRequest({ op: 'save', id, modifiedOn: item().modifiedOn, values: values() }, access('boss', true))
  ).toEqual({ error: 'signed' })
  expect(await media()).toEqual({ error: 'signed' })
  expect(await workOrderRequest({ op: 'removeMedia', id, media: added.id }, who)).toEqual({ error: 'signed' })
  expect(await workOrderRequest({ op: 'reopen', id }, who)).toEqual({ id })
  expect(item()).toMatchObject({
    signature: null,
    voided: [{ name: 'Mr Fake', at: 5000, openedBy: 'author', openedAt: 5000 }]
  })
  expect(await workOrderRequest({ op: 'removeMedia', id, media: added.id }, who)).toEqual({ id })
})

test('the visitor link belongs to the salesperson and admins, and a new one replaces the old', async () => {
  const { docs, access } = store([
    { _id: 'o1', _class: 'departments:class:Order', number: 'ORD-0001', salesOwner: 'seller' }
  ])
  expect(await orderShareRequest({ op: 'read', order: 'o1' }, access('worker'))).toEqual({ key: '', canEdit: false })
  expect(await orderShareRequest({ op: 'on', order: 'o1' }, access('worker'))).toEqual({ error: 'forbidden' })
  const first = await orderShareRequest({ op: 'on', order: 'o1' }, access('seller'))
  expect(first.key).toMatch(/^[0-9a-f]{48}$/)
  const second = await orderShareRequest({ op: 'on', order: 'o1' }, access('boss', true))
  expect(second.key).not.toBe(first.key)
  expect(await orderShareRequest({ op: 'off', order: 'o1' }, access('seller'))).toEqual({ key: '', canEdit: true })
  expect(docs).toHaveLength(2)
})
