// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { AccountRole, type Doc, type MeasureContext, type Ref, type SessionData, type Tx, type TxCUD } from '@hcengineering/core'
import type { Middleware, PipelineContext } from '@hcengineering/server-core'
import platform, { PlatformError } from '@hcengineering/platform'
import { ApplyTxMiddleware } from './applyTx'
import { DepartmentGuardMiddleware, departmentAccessMixin, departmentClass } from './departmentGuard'
import { materialClass, materialStockScope, stockMovementClass } from './materialRemoval'

const id = 'sample-material' as Ref<Doc>
const remove = {
  _class: core.class.TxRemoveDoc,
  objectClass: materialClass,
  objectId: id,
  objectSpace: core.space.Workspace
} as TxCUD<Doc>

function conditional (tx: Tx): Tx {
  return { _class: core.class.TxApplyIf, scope: materialStockScope, txes: [tx] } as unknown as Tx
}

async function fixture (role: AccountRole, membership?: object) {
  const ctx = {
    contextData: { account: { uuid: 'actor', role }, broadcast: { txes: [] } }
  } as unknown as MeasureContext<SessionData>
  const pipeline = {
    hierarchy: { hasClass: () => true, isDerived: (actual: string, base: string) => actual === base }
  } as unknown as PipelineContext
  const findAll = jest.fn(async (_ctx, _class): Promise<Array<Record<string, unknown>>> =>
    _class === departmentClass && membership !== undefined
      ? [{ _id: 'sample-department', [departmentAccessMixin]: membership }]
      : [])
  const tx = jest.fn().mockResolvedValue({})
  const storage = { findAll, tx } as unknown as Middleware
  const apply = await ApplyTxMiddleware.create(ctx, pipeline, storage)
  const guard = await DepartmentGuardMiddleware.create(ctx, pipeline, apply)
  return { ctx, guard, findAll, tx }
}

async function expectForbidden (pending: Promise<unknown>): Promise<void> {
  await expect(pending).rejects.toBeInstanceOf(PlatformError)
  await expect(pending).rejects.toMatchObject({ status: { code: platform.status.Forbidden } })
}

const actor = ['actor']
test.each([
  [AccountRole.Owner, undefined],
  [AccountRole.Maintainer, undefined],
  [AccountRole.User, { administrators: actor }],
  [AccountRole.User, { supervisors: actor }]
])('%s can remove a material without stock history (%j)', async (role, membership) => {
  const { ctx, guard, tx } = await fixture(role, membership)
  await guard.tx(ctx, [conditional(remove)])
  expect(tx).toHaveBeenCalledWith(ctx, [remove])
})

test.each([
  [AccountRole.User, { employees: actor }],
  [AccountRole.User, { readers: actor }],
  [AccountRole.User, { supervisors: actor, archived: true }],
  [AccountRole.Guest, { supervisors: actor }],
  [AccountRole.ReadOnlyGuest, undefined]
])('%s cannot remove a material (%j)', async (role, membership) => {
  const { ctx, guard, tx } = await fixture(role, membership)
  await expectForbidden(guard.tx(ctx, [remove]))
  await expectForbidden(guard.tx(ctx, [conditional(remove)]))
  expect(tx).not.toHaveBeenCalled()
})

test.each([materialClass, stockMovementClass])('rejects removal if stock history exists in %s', async (blockedClass) => {
  const { ctx, guard, findAll, tx } = await fixture(AccountRole.Owner)
  findAll.mockImplementation(async (_ctx, _class) => _class === blockedClass
    ? [{ _id: 'opening-record', kind: 'opening', movements: 1 }]
    : [])
  await expectForbidden(guard.tx(ctx, [remove]))
  await expectForbidden(guard.tx(ctx, [conditional(remove)]))
  expect(tx).not.toHaveBeenCalled()
})

test('preserves a regular employee’s standalone material photo deletion', async () => {
  const { ctx, guard, tx } = await fixture(AccountRole.User, { employees: actor })
  const photoRemoval = {
    ...remove,
    objectClass: 'attachment:class:Photo',
    objectId: 'sample-photo',
    attachedTo: id,
    attachedToClass: materialClass,
    collection: 'photos'
  } as TxCUD<Doc>
  await guard.tx(ctx, [photoRemoval])
  expect(tx).toHaveBeenCalledWith(ctx, [photoRemoval])
})

test('a direct deletion waits for stock writes and checks the committed result', async () => {
  const { ctx, guard, findAll, tx } = await fixture(AccountRole.Owner)
  let stockRecorded = false
  let startStockWrite!: () => void
  const stockStarted = new Promise<void>((resolve) => { startStockWrite = resolve })
  let finishStockWrite!: () => void
  const stockWriting = new Promise<void>((resolve) => { finishStockWrite = resolve })
  const movement = {
    ...remove,
    _class: core.class.TxCreateDoc,
    objectClass: stockMovementClass,
    objectId: 'stock-record',
    attachedTo: id
  } as TxCUD<Doc>
  findAll.mockImplementation(async (_ctx, cls) => cls === stockMovementClass && stockRecorded ? [{ _id: 'stock-record' }] : [])
  tx.mockImplementationOnce(async () => {
    startStockWrite()
    await stockWriting
    stockRecorded = true
    return {}
  })

  const stock = guard.tx(ctx, [conditional(movement)])
  await stockStarted
  const deletion = guard.tx(ctx, [remove])
  finishStockWrite()
  await stock
  await expectForbidden(deletion)
  expect(tx).toHaveBeenCalledTimes(1)
})
