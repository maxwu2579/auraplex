// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import core, {
  AccountRole,
  type Doc,
  type MeasureContext,
  type Ref,
  type SessionData,
  type Tx,
  type TxCUD
} from '@hcengineering/core'
import type { Middleware, PipelineContext } from '@hcengineering/server-core'
import platform, { PlatformError } from '@hcengineering/platform'
import { ApplyTxMiddleware } from './applyTx'
import { DepartmentGuardMiddleware, departmentAccessMixin, departmentClass } from './departmentGuard'
import { auditEventClass, materialClass, materialStockScope, photoClass, stockMovementClass } from './materialRemoval'

const id = 'sample-material' as Ref<Doc>
const space = core.space.Workspace
const material = { _id: id, _class: materialClass, space, code: 'FAKE-1', name: 'Sample material', stock: 12.5 }
const remove = {
  _class: core.class.TxRemoveDoc,
  objectClass: materialClass,
  objectId: id,
  objectSpace: space
} as TxCUD<Doc>
const photo = { _class: photoClass, _id: 'sample-photo', attachedTo: id, space }
const movement = (kind: string) => ({ _class: stockMovementClass, _id: 'sample-' + kind, attachedTo: id, space, kind })

function conditional (tx: Tx): Tx {
  return { _class: core.class.TxApplyIf, scope: materialStockScope, txes: [tx] } as unknown as Tx
}

async function fixture (role: AccountRole, membership?: object) {
  const ctx = {
    contextData: { account: { uuid: 'actor', primarySocialId: 'fixture-user', role }, broadcast: { txes: [] } }
  } as unknown as MeasureContext<SessionData>
  const pipeline = {
    hierarchy: { hasClass: () => true, isDerived: (actual: string, base: string) => actual === base }
  } as unknown as PipelineContext
  const docs = new Map<string, Array<Record<string, unknown>>>([
    [materialClass, [material]],
    [photoClass, [photo]]
  ])
  if (membership !== undefined) {
    docs.set(departmentClass, [{ _id: 'sample-department', [departmentAccessMixin]: membership }])
  }
  const findAll = jest.fn(async (_ctx, cls: string) => docs.get(cls) ?? [])
  const tx = jest.fn(async (_ctx, writes: Array<TxCUD<Doc>>) => {
    for (const write of writes) {
      if (write._class === core.class.TxRemoveDoc) {
        docs.set(
          write.objectClass,
          (docs.get(write.objectClass) ?? []).filter((doc) => doc._id !== write.objectId)
        )
      }
    }
    return {}
  })
  const storage = { findAll, tx } as unknown as Middleware
  const apply = await ApplyTxMiddleware.create(ctx, pipeline, storage)
  const guard = await DepartmentGuardMiddleware.create(ctx, pipeline, apply)
  return { ctx, guard, docs, tx }
}

async function expectForbidden (pending: Promise<unknown>): Promise<void> {
  await expect(pending).rejects.toBeInstanceOf(PlatformError)
  await expect(pending).rejects.toMatchObject({ status: { code: platform.status.Forbidden } })
}

const actor = ['actor']
test.each([{ rows: [] }, { rows: [movement('opening')] }])(
  'a supervisor can delete a material with opening records only: $rows',
  async ({ rows }) => {
    const { ctx, guard, docs, tx } = await fixture(AccountRole.User, { supervisors: actor })
    docs.set(stockMovementClass, rows)
    await guard.tx(ctx, [conditional(remove)])
    expect(tx).toHaveBeenCalledTimes(1)
    expect(docs.get(materialClass)).toEqual([])
    expect(docs.get(stockMovementClass)).toEqual([])
    expect(docs.get(photoClass)).toEqual([])
  }
)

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

test.each(['in', 'out', 'adjust'])('rejects supervisor deletion with %s stock activity', async (kind) => {
  const { ctx, guard, docs, tx } = await fixture(AccountRole.User, { supervisors: actor })
  docs.set(stockMovementClass, [movement('opening'), movement(kind)])
  await expectForbidden(guard.tx(ctx, [remove]))
  await expectForbidden(guard.tx(ctx, [conditional(remove)]))
  expect(tx).not.toHaveBeenCalled()
  expect(docs.get(materialClass)).toEqual([material])
})

test.each([
  [AccountRole.Owner, undefined],
  [AccountRole.Maintainer, undefined],
  [AccountRole.User, { administrators: actor }]
])('%s removes stock records and photos in the same write as a server-authored audit', async (role, membership) => {
  const { ctx, guard, docs, tx } = await fixture(role, membership)
  const moves = ['opening', 'in', 'out', 'adjust'].map(movement)
  docs.set(stockMovementClass, moves)
  await guard.tx(ctx, [conditional(remove)])
  expect(tx).toHaveBeenCalledTimes(1)
  const writes = tx.mock.calls[0][1]
  expect(writes.filter((row) => row._class === core.class.TxRemoveDoc).map((row) => row.objectId)).toEqual([
    ...moves.map((row) => row._id),
    photo._id,
    id
  ])
  expect(writes.find((row) => row.objectClass === auditEventClass)).toMatchObject({
    _class: core.class.TxCreateDoc,
    attributes: {
      kind: 'delete',
      actor: 'actor',
      firstOn: expect.any(Number),
      lastOn: expect.any(Number),
      objectId: id,
      objectClass: materialClass,
      label: expect.stringMatching(/FAKE-1.*Sample material.*Stock: 12\.5.*Stock activity: 3.*All stock records: 4/)
    }
  })
  expect(docs.get(photoClass)).toEqual([])
  expect(docs.get(stockMovementClass)).toEqual([])
  expect(docs.get(materialClass)).toEqual([])
})

test('preserves a regular employee’s standalone material photo deletion', async () => {
  const { ctx, guard, tx } = await fixture(AccountRole.User, { employees: actor })
  const photoRemoval = {
    ...remove,
    objectClass: photoClass,
    objectId: photo._id,
    attachedTo: id,
    attachedToClass: materialClass,
    collection: 'photos'
  } as TxCUD<Doc>
  await guard.tx(ctx, [photoRemoval])
  expect(tx).toHaveBeenCalledWith(ctx, [photoRemoval])
})

test('a direct deletion waits for stock writes and checks the committed result', async () => {
  const { ctx, guard, docs, tx } = await fixture(AccountRole.User, { supervisors: actor })
  let startStockWrite!: () => void
  const stockStarted = new Promise<void>((resolve) => {
    startStockWrite = resolve
  })
  let finishStockWrite!: () => void
  const stockWriting = new Promise<void>((resolve) => {
    finishStockWrite = resolve
  })
  const create = {
    ...remove,
    _class: core.class.TxCreateDoc,
    objectClass: stockMovementClass,
    objectId: 'sample-in',
    attachedTo: id
  } as TxCUD<Doc>
  tx.mockImplementationOnce(async () => {
    startStockWrite()
    await stockWriting
    docs.set(stockMovementClass, [movement('in')])
    return {}
  })

  const stock = guard.tx(ctx, [conditional(create)])
  await stockStarted
  const deletion = expectForbidden(guard.tx(ctx, [remove]))
  finishStockWrite()
  await stock
  await deletion
  expect(tx).toHaveBeenCalledTimes(1)
})

test.each([stockMovementClass, photoClass])('does not add %s after its material has been deleted', async (cls) => {
  const { ctx, guard, tx } = await fixture(AccountRole.Owner)
  const child = {
    ...remove,
    _class: core.class.TxCreateDoc,
    objectClass: cls,
    objectId: 'new-child',
    attachedTo: id,
    attachedToClass: materialClass
  } as TxCUD<Doc>
  await guard.tx(ctx, [remove])
  await expectForbidden(guard.tx(ctx, [child]))
  expect(tx).toHaveBeenCalledTimes(1)
})
