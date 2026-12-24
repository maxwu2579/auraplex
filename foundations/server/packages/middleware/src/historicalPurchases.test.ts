// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import core, {
  AccountRole,
  systemAccount,
  TxFactory,
  TxProcessor,
  type Doc,
  type FindOptions,
  type MeasureContext,
  type OperationDomain,
  type Ref,
  type SessionData,
  type TxApplyIf,
  type TxCreateDoc
} from '@hcengineering/core'
import type { Middleware, PipelineContext } from '@hcengineering/server-core'
import { DepartmentGuardMiddleware, departmentAccessMixin, departmentClass } from './departmentGuard'
import { importHistoricalPurchases } from './historicalPurchases'
import { purchaseClass, type MaterialsWrite } from './materialPurchases'
import { materialClass } from './materialRemoval'

const fake = {
  code: ' fake-1 ',
  description: 'Part fixture',
  row: 10,
  date: '2025-12-03',
  quantity: 3,
  unit: 'PCS',
  supplier: 'Fixture supplier',
  status: 'RECEIVED',
  purpose: 'Fixture purpose',
  pic: 'Fixture PIC',
  remark: 'Fixture remark'
}
const material = 'fake-material' as Ref<Doc>
const space = core.space.Workspace

function fixture () {
  const materialDoc = {
    _id: material,
    _class: materialClass,
    name: 'Stock fixture',
    normalizedCode: 'FAKE-1',
    space,
    stock: 17
  } as unknown as Doc
  const rows = [materialDoc]
  const find = (cls: string, query: object, options?: FindOptions<Doc>): Doc[] => {
    const result = rows.filter(
      (row) => row._class === cls && Object.entries(query).every(([key, value]) => Reflect.get(row, key) === value)
    )
    return options?.sort === undefined
      ? result
      : result.sort((a, b) => Reflect.get(b, 'historySequence') - Reflect.get(a, 'historySequence'))
  }
  const apply = async (batch: TxApplyIf): Promise<boolean> => {
    if (batch.notMatch?.some((param) => find(param._class, param.query).length > 0) === true) return false
    expect(batch.txes.every((tx) => tx.objectClass === purchaseClass && tx._class === core.class.TxCreateDoc)).toBe(
      true
    )
    rows.push(...batch.txes.map((tx) => TxProcessor.createDoc2Doc(tx as TxCreateDoc<Doc>)))
    return true
  }
  const access = {
    actor: 'fixture-admin',
    factory: new TxFactory(systemAccount.primarySocialId),
    findOne: async (cls, query, options) => find(cls, query, options)[0],
    apply
  } as MaterialsWrite
  return { fixtureMaterial: materialDoc, find, access }
}

test('matched and unmatched purchases import once, without inventory writes or proof photos', async () => {
  const { fixtureMaterial, access, find } = fixture()
  const input = { rows: [fake, { ...fake, row: 11, quantity: 4 }] }
  const results = await Promise.all([
    importHistoricalPurchases(input, access),
    importHistoricalPurchases(input, access)
  ])
  expect(results.reduce((sum, result) => sum + (result.imported ?? 0), 0)).toBe(2)
  expect(results.reduce((sum, result) => sum + (result.skipped ?? 0), 0)).toBe(2)
  expect(await importHistoricalPurchases(input, access)).toEqual({ imported: 0, skipped: 2 })
  expect(await importHistoricalPurchases({ rows: [{ ...fake, code: 'FAKE-MISSING' }] }, access)).toEqual({
    imported: 1,
    skipped: 0
  })
  expect(fixtureMaterial).toMatchObject({ stock: 17 })
  expect(find(purchaseClass, {})).toMatchObject([
    {
      number: 'HIST-FAKE-1-1',
      source: 'historical',
      status: 'received',
      originalStatus: 'RECEIVED',
      notes: expect.stringContaining('Fixture PIC'),
      lines: [{ name: 'Stock fixture', unit: 'PCS', material, quantity: 3 }]
    },
    { number: 'HIST-FAKE-1-2', lines: [{ quantity: 4 }] },
    { number: 'HIST-FAKE-MISSING-1', lines: [{ name: 'FAKE-MISSING · Part fixture' }] }
  ])
  expect(Reflect.get(find(purchaseClass, {})[2], 'lines')[0].material).toBeUndefined()
})

test.each([true, false])('allows only department administrators to import through the server (%s)', async (isAdmin) => {
  const { access, find } = fixture()
  const actor = 'fixture-member'
  const ctx = {
    contextData: { account: { ...systemAccount, uuid: actor, role: AccountRole.User } }
  } as unknown as MeasureContext<SessionData>
  const next = {
    findAll: async (_ctx: unknown, cls: string, query: object, options?: FindOptions<Doc>) =>
      cls === departmentClass
        ? [{ _id: 'sample', [departmentAccessMixin]: isAdmin ? { administrators: [actor] } : { supervisors: [actor] } }]
        : find(cls, query, options),
    tx: async (_ctx: unknown, [batch]: TxApplyIf[]) => ({ success: await access.apply(batch) })
  } as unknown as Middleware
  const guard = await DepartmentGuardMiddleware.create(
    ctx,
    { hierarchy: { hasClass: () => true } } as unknown as PipelineContext,
    next
  )
  const result = guard.domainRequest(ctx, 'materials-history-import' as OperationDomain, { rows: [fake] })
  if (isAdmin) await expect(result).resolves.toMatchObject({ value: { imported: 1 } })
  else await expect(result).rejects.toThrow()
})
