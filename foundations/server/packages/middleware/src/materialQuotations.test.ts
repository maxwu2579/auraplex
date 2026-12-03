// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { AccountRole, TxFactory, TxProcessor, systemAccount, type Doc, type FindOptions, type MeasureContext,
  type OperationDomain, type Ref, type SessionData, type TxApplyIf, type TxCreateDoc, type TxUpdateDoc } from '@hcengineering/core'
import type { Middleware, PipelineContext } from '@hcengineering/server-core'
import { DepartmentGuardMiddleware, departmentAccessMixin, departmentClass } from './departmentGuard'
import type { MaterialsWrite } from './materialPurchases'
import { quotationClass, saveQuotation, touchesReferencePrices } from './materialQuotations'
import { materialClass } from './materialRemoval'

const space = core.space.Workspace
const material = 'fixture-material' as Ref<Doc>
const actor = 'fixture-user'
const quote = {
  customer: 'Fixture Customer', contact: '', quoteDate: '2026-12-03', validDays: 30, notes: '', currency: 'MYR',
  status: 'draft', lines: [{ id: 'a', material, code: 'F-1', name: 'Fixture item', quantity: 2, unitPrice: 0 }]
}

function fixture () {
  const rows = new Map<string, Doc>([[material, {
    _class: materialClass, _id: material, space, referencePrice: 11, referenceCurrency: 'MYR', referenceYear: 2025
  } as unknown as Doc]])
  const find = (cls: string, query: object): Doc[] => [...rows.values()].filter((row) => row._class === cls &&
    Object.entries(query).every(([key, value]) => Reflect.get(row, key) ===
      (value?.$exists === false ? undefined : value)))
  const apply = async (batch: TxApplyIf): Promise<boolean> => {
    if (batch.match?.some(({ _class, query }) => find(_class, query).length === 0) ||
      batch.notMatch?.some(({ _class, query }) => find(_class, query).length > 0)) return false
    for (const tx of batch.txes) {
      if (tx._class === core.class.TxCreateDoc) rows.set(tx.objectId, TxProcessor.createDoc2Doc(tx as TxCreateDoc<Doc>))
      if (tx._class === core.class.TxUpdateDoc) TxProcessor.updateDoc2Doc(rows.get(tx.objectId) as Doc, tx as TxUpdateDoc<Doc>)
    }
    return true
  }
  const access = {
    actor, factory: new TxFactory(systemAccount.primarySocialId), apply,
    findOne: async (cls, query, options) => {
      const docs = find(cls, query)
      if (options?.sort !== undefined) docs.sort((a, b) => Reflect.get(b, 'sequence') - Reflect.get(a, 'sequence'))
      return docs[0]
    }
  } as MaterialsWrite
  async function guard (role: AccountRole, membership: object) {
    const ctx = { contextData: { account: { ...systemAccount, uuid: actor, role }, broadcast: { txes: [] } } } as unknown as MeasureContext<SessionData>
    const next = {
      findAll: async (_ctx: unknown, cls: string, query: object, options: FindOptions<Doc>) => {
        if (cls === departmentClass) return [{ _id: 'fixture-dept', [departmentAccessMixin]: membership }]
        const docs = find(cls, query)
        if (options?.sort !== undefined) docs.sort((a, b) => Reflect.get(b, 'sequence') - Reflect.get(a, 'sequence'))
        return docs
      },
      tx: async (_ctx: unknown, [batch]: TxApplyIf[]) => ({ success: await apply(batch) })
    } as unknown as Middleware
    const pipeline = { hierarchy: { hasClass: () => true } } as unknown as PipelineContext
    return { ctx, middleware: await DepartmentGuardMiddleware.create(ctx, pipeline, next) }
  }

  return { rows, access, guard, find }
}

test.each([
  [AccountRole.Owner, {}, true], [AccountRole.Maintainer, {}, true],
  [AccountRole.User, { administrators: [actor] }, true], [AccountRole.User, { supervisors: [actor] }, true],
  [AccountRole.User, { employees: [actor] }, false], [AccountRole.User, { supervisors: [actor], archived: true }, false]
])('checks %s pricing access for %j and records server-authored history', async (role, membership, allowed) => {
  const { rows, guard } = fixture()
  const { ctx, middleware } = await guard(role, membership)
  const domain = 'materials-reference-price' as OperationDomain
  const args = { ids: [material], amount: 12.5, currency: 'sgd', year: 2026 }
  const action = middleware.domainRequest(ctx, domain, args)
  if (!allowed) {
    await expect(action).rejects.toThrow()
    expect(rows.get(material)).toMatchObject({ referencePrice: 11 })
    return
  }
  await expect(action).resolves.toMatchObject({ value: {} })
  const row = rows.get(material)
  expect(row).toMatchObject({ referencePrice: 12.5, referenceCurrency: 'SGD', referenceYear: 2026,
    referencePriceHistory: [{
      actor, time: expect.any(Number), previous: { amount: 11, currency: 'MYR', year: 2025 },
      next: { amount: 12.5, currency: 'SGD', year: 2026 }
    }]
  })
  await middleware.domainRequest(ctx, domain, args)
  expect(Reflect.get(rows.get(material) as Doc, 'referencePriceHistory')).toHaveLength(1)
})

test('blocks direct price and history writes while allowing employees to save quotations', async () => {
  const { access, guard } = fixture()
  const { ctx, middleware } = await guard(AccountRole.User, { employees: [actor] })
  expect(touchesReferencePrices({ $rename: { arbitrary: 'referencePrice' } })).toBe(true)
  expect(touchesReferencePrices({ $set: { 'referencePriceHistory.0': {} } })).toBe(true)
  const direct = access.factory.createTxUpdateDoc(materialClass, space, material, { $set: { referencePrice: 9 } } as unknown as import('@hcengineering/core').DocumentUpdate<Doc>)
  await expect(middleware.tx(ctx, [direct])).rejects.toThrow()
  await expect(middleware.domainRequest(ctx, 'materials-quotation' as OperationDomain, quote))
    .resolves.toMatchObject({ value: { id: expect.any(String) } })
})

test('concurrent saves retry numbering, restart for a new year, and retain the line’s price snapshot', async () => {
  const { access, find, rows } = fixture()
  const results = await Promise.all(Array.from({ length: 5 }, async () => await saveQuotation(quote, access)))
  expect(results.every(({ id }) => id !== undefined)).toBe(true)
  expect(find(quotationClass, {}).map((row) => Reflect.get(row, 'number')).sort()).toEqual([
    'QT-2026-0001', 'QT-2026-0002', 'QT-2026-0003', 'QT-2026-0004', 'QT-2026-0005'
  ])
  const nextYear = await saveQuotation({ ...quote, quoteDate: '2027-01-01' }, access)
  expect(rows.get(nextYear.id as string)).toMatchObject({ number: 'QT-2027-0001' })
  Reflect.set(rows.get(material) as Doc, 'referencePrice', 20)
  const id = results[0].id
  await saveQuotation({ ...quote, id, revision: 0, status: 'sent' }, access)
  expect(rows.get(id as string)).toMatchObject({
    status: 'sent', lines: [{ unitPrice: 0, referencePrice: 11, referenceCurrency: 'MYR' }]
  })
})
