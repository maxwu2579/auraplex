// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import core, {
  AccountRole,
  TxFactory,
  TxProcessor,
  systemAccount,
  type Doc,
  type MeasureContext,
  type OperationDomain,
  type Ref,
  type SessionData,
  type TxApplyIf,
  type TxCreateDoc,
  type TxUpdateDoc
} from '@hcengineering/core'
import type { Middleware, PipelineContext } from '@hcengineering/server-core'
import { DepartmentGuardMiddleware, auditEventClass, departmentAccessMixin, departmentClass } from './departmentGuard'
import { materialClass, materialStockScope, stockMovementClass } from './materialRemoval'
import { materialsPurchase, purchaseClass, purchasePhotoClass, type MaterialsWrite } from './materialPurchases'

const material = 'sample-material'
const actor = 'sample-user'
const space = core.space.Workspace
const draft = {
  op: 'save',
  number: ' PO-1 ',
  orderDate: '2026-12-03',
  supplier: 'Sample supplier',
  notes: '',
  lines: [
    { id: 'a', name: 'Fixture A', quantity: 1.125, material },
    { id: 'b', name: 'Fixture B', quantity: 2.25, material },
    { id: 'c', name: 'Fixture C', quantity: 1 }
  ]
}

function fixture () {
  const rows = new Map<string, Doc>([
    [material, { _class: materialClass, _id: material, space, stock: 3.125 } as unknown as Doc]
  ])
  const batches: TxApplyIf[] = []
  const matching = (cls: string, query: object): Doc | undefined =>
    [...rows.values()].find(
      (row) => row._class === cls && Object.entries(query).every(([key, value]) => Reflect.get(row, key) === value)
    )
  const apply = async (batch: TxApplyIf): Promise<boolean> => {
    batches.push(batch)
    if (
      batch.match?.some(({ _class, query }) => matching(_class, query) === undefined) === true ||
      batch.notMatch?.some(({ _class, query }) => matching(_class, query) !== undefined) === true
    ) {
      return false
    }
    for (const tx of batch.txes) {
      if (tx._class === core.class.TxCreateDoc) rows.set(tx.objectId, TxProcessor.createDoc2Doc(tx as TxCreateDoc<Doc>))
      if (tx._class === core.class.TxRemoveDoc) rows.delete(tx.objectId)
      if (tx._class === core.class.TxUpdateDoc) {
        TxProcessor.updateDoc2Doc(rows.get(tx.objectId) as Doc, tx as TxUpdateDoc<Doc>)
      }
    }
    return true
  }
  const access = {
    actor,
    factory: new TxFactory(systemAccount.primarySocialId),
    findOne: async (cls, query) => matching(cls, query),
    apply,
    auditClass: auditEventClass,
    canDelete: true,
    forbid: () => {
      throw new Error('forbidden')
    }
  } as MaterialsWrite & { auditClass: typeof auditEventClass, canDelete: boolean, forbid: () => never }
  const command = async (args: object) => await materialsPurchase(args, access)
  const byClass = (cls: string): Doc[] => [...rows.values()].filter((row) => row._class === cls)
  return { rows, batches, command, byClass, access, matching }
}

test('competing normalized purchase numbers are prevented by notMatch', async () => {
  const { command, batches, byClass } = fixture()
  const results = await Promise.all([command(draft), command({ ...draft, number: ' p o-1' })])
  expect(results.filter((result) => result.error === undefined)).toHaveLength(1)
  expect(byClass(purchaseClass)).toHaveLength(1)
  expect(batches.every((batch) => batch.scope === materialStockScope)).toBe(true)
})

test('receipt requires a photo, stocks each linked line once and supports later linking', async () => {
  const { command, batches, byClass, rows, access } = fixture()
  access.canDelete = false
  const { id } = await command(draft)
  expect(await command({ op: 'status', id, revision: 0, status: 'shipping' })).toEqual({ id })
  expect(await command({ op: 'status', id, revision: 1, status: 'received' })).toEqual({ error: 'proof' })
  await command({
    op: 'photo',
    id,
    category: 'receipt',
    photo: { file: 'fake-image', name: 'fixture.png', type: 'image/png', size: 12, lastModified: 1 }
  })
  expect(byClass(purchasePhotoClass)).toHaveLength(1)
  const receive = { op: 'status', id, revision: 1, status: 'received' }
  expect(
    (await Promise.all([command(receive), command(receive)])).filter((result) => result.error === undefined)
  ).toHaveLength(1)
  expect(byClass(stockMovementClass)).toMatchObject([
    { quantity: 1.125, balance: 4.25, purpose: 'PO-1', purchaseOrder: id },
    { quantity: 2.25, balance: 6.5 }
  ])
  const receiving = batches.find((batch) => batch.txes.some((tx) => tx.objectClass === stockMovementClass))
  expect(receiving?.txes.map((tx) => tx.objectClass)).toEqual([
    stockMovementClass,
    stockMovementClass,
    materialClass,
    purchaseClass
  ])
  expect(byClass(purchaseClass)[0]).toMatchObject({
    status: 'received',
    lines: [
      { stockedOn: expect.any(Number) },
      { stockedOn: expect.any(Number) },
      { id: 'c', name: 'Fixture C', quantity: 1 }
    ]
  })
  expect(Reflect.get(byClass(purchaseClass)[0], 'lines')[2].stockedOn).toBeUndefined()
  const supplement = { op: 'stockLine', id, revision: 2, line: 'c', material }
  expect(
    (await Promise.all([command(supplement), command(supplement)])).filter((result) => result.error === undefined)
  ).toHaveLength(1)
  expect(rows.get(material)).toMatchObject({ stock: 7.5 })
  expect(byClass(stockMovementClass)).toHaveLength(3)
})

test.each([
  [AccountRole.Owner, {}, true],
  [AccountRole.Maintainer, {}, true],
  [AccountRole.User, { administrators: [actor] }, true],
  [AccountRole.User, { supervisors: [actor] }, false],
  [AccountRole.User, { employees: [actor] }, false]
])('checks %s deletion access for %j and preserves a deletion audit', async (role, membership, allowed) => {
  const { command, access, byClass, matching } = fixture()
  const { id } = await command(draft)
  const ctx = {
    contextData: { account: { ...systemAccount, uuid: actor, role } }
  } as unknown as MeasureContext<SessionData>
  const next = {
    findAll: async (_ctx: unknown, cls: string, query: object) => {
      if (cls === departmentClass) return [{ _id: 'department', [departmentAccessMixin]: membership }]
      const row = matching(cls, query)
      return row === undefined ? [] : [row]
    },
    tx: async (_ctx: unknown, [batch]: TxApplyIf[]) => ({ success: await access.apply(batch) })
  } as unknown as Middleware
  const pipeline = { hierarchy: { hasClass: () => true } } as unknown as PipelineContext
  const guard = await DepartmentGuardMiddleware.create(ctx, pipeline, next)
  const result = guard.domainRequest(ctx, 'materials-purchase' as OperationDomain, {
    op: 'delete',
    id: id as Ref<Doc>,
    revision: 0
  })
  if (!allowed) {
    await expect(result).rejects.toThrow()
    expect(byClass(auditEventClass)).toHaveLength(0)
    return
  }
  await expect(result).resolves.toMatchObject({ value: { id } })
  expect(byClass(purchaseClass)).toHaveLength(0)
  expect(byClass(auditEventClass)).toMatchObject([
    { kind: 'delete', actor, label: 'PO-1 · Sample supplier · 3 · ordered', firstOn: expect.any(Number), objectId: id }
  ])
})

test('a received purchase line cannot be stocked after its linked material is deleted', async () => {
  const { command, byClass, rows } = fixture()
  const { id } = await command(draft)
  const purchase = rows.get(id as string) as Doc
  Reflect.set(purchase, 'status', 'received')
  rows.delete(material)
  const replacement = 'replacement'
  rows.set(replacement, { _class: materialClass, _id: replacement, space, stock: 0 } as unknown as Doc)

  await expect(command({ op: 'stockLine', id, revision: 0, line: 'a', material: replacement })).resolves.toEqual({
    error: 'materialMissing'
  })
  expect(byClass(stockMovementClass)).toHaveLength(0)
  expect(Reflect.get(purchase, 'lines')[0]).toMatchObject({ name: 'Fixture A', material })
  expect(Reflect.get(purchase, 'lines')[0].stockedOn).toBeUndefined()
})

test('administrators can confirm a delivery without a receipt photo, and the history marks it', async () => {
  const { command, byClass } = fixture()
  const { id } = await command(draft)
  await command({ op: 'status', id, revision: 0, status: 'shipping' })
  expect(await command({ op: 'status', id, revision: 1, status: 'received' })).toEqual({ id })
  const order = byClass(purchaseClass)[0]
  expect(order).toMatchObject({ status: 'received' })
  expect(Reflect.get(order, 'history').at(-1)).toMatchObject({ status: 'received', noPhoto: true })
  expect(byClass(stockMovementClass).length).toBeGreaterThan(0)
})

test('an order can be saved and received without any material lines', async () => {
  const { command, byClass } = fixture()
  const { id } = await command({ ...draft, lines: [] })
  expect(id).toBeDefined()
  await command({ op: 'status', id, revision: 0, status: 'shipping' })
  expect(await command({ op: 'status', id, revision: 1, status: 'received' })).toEqual({ id })
  expect(byClass(purchaseClass)[0]).toMatchObject({ status: 'received', lines: [] })
  expect(byClass(stockMovementClass)).toHaveLength(0)
})
