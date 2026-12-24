// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions, @typescript-eslint/consistent-type-imports, @typescript-eslint/require-array-sort-compare */
import core, {
  AccountRole,
  TxFactory,
  TxProcessor,
  systemAccount,
  type Doc,
  type FindOptions,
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
import type { MaterialsWrite } from './materialPurchases'
import {
  importReferencePrices,
  priceImportAuditPrefix,
  quotationClass,
  quotationPrintDetails,
  saveQuotation,
  touchesReferencePrices
} from './materialQuotations'
import { materialClass, photoClass } from './materialRemoval'
import { initialsFor, quotationSettingsClass } from './quotationSettings'

const space = core.space.Workspace
const material = 'fixture-material' as Ref<Doc>
const actor = 'fixture-user'
const quote = {
  category: 'SERVICE',
  customer: 'Fixture Customer',
  contact: '',
  quoteDate: '2026-12-03',
  validDays: 30,
  notes: '',
  currency: 'MYR',
  status: 'draft',
  lines: [{ id: 'a', material, code: 'F-1', name: 'Fixture item', quantity: 2, unitPrice: 0 }]
}

function fixture () {
  const rows = new Map<string, Doc>([
    [
      material,
      {
        _class: materialClass,
        _id: material,
        space,
        referencePrice: 11,
        referenceCurrency: 'MYR',
        referenceYear: 2025
      } as unknown as Doc
    ]
  ])
  const find = (cls: string, query: object): Doc[] =>
    [...rows.values()].filter(
      (row) =>
        row._class === cls &&
        Object.entries(query).every(([key, value]) =>
          typeof value?.$like === 'string'
            ? String(Reflect.get(row, key)).startsWith(value.$like.replace(/%$/, ''))
            : Array.isArray(value?.$in)
              ? value.$in.includes(Reflect.get(row, key))
              : Reflect.get(row, key) === (value?.$exists === false ? undefined : value)
        )
    )
  const apply = async (batch: TxApplyIf): Promise<boolean> => {
    if (
      batch.match?.some(({ _class, query }) => find(_class, query).length === 0) === true ||
      batch.notMatch?.some(({ _class, query }) => find(_class, query).length > 0) === true
    ) {
      return false
    }
    for (const tx of batch.txes) {
      if (tx._class === core.class.TxCreateDoc) rows.set(tx.objectId, TxProcessor.createDoc2Doc(tx as TxCreateDoc<Doc>))
      if (tx._class === core.class.TxUpdateDoc) {
        TxProcessor.updateDoc2Doc(rows.get(tx.objectId) as Doc, tx as TxUpdateDoc<Doc>)
      }
    }
    return true
  }
  const access = {
    actor,
    factory: new TxFactory(systemAccount.primarySocialId),
    apply,
    findAll: async (cls, query) => find(cls, query),
    findOne: async (cls, query, options) => {
      const docs = find(cls, query)
      if (options?.sort !== undefined) {
        docs.sort((a, b) => String(Reflect.get(b, 'number')).localeCompare(String(Reflect.get(a, 'number'))))
      }
      return docs[0]
    }
  } as MaterialsWrite
  async function guard (role: AccountRole, membership: object) {
    const ctx = {
      contextData: { account: { ...systemAccount, uuid: actor, role }, broadcast: { txes: [] } }
    } as unknown as MeasureContext<SessionData>
    const next = {
      findAll: async (_ctx: unknown, cls: string, query: object, options: FindOptions<Doc>) => {
        if (cls === departmentClass) return [{ _id: 'fixture-dept', [departmentAccessMixin]: membership }]
        const docs = find(cls, query)
        if (options?.sort !== undefined) {
          docs.sort((a, b) => String(Reflect.get(b, 'number')).localeCompare(String(Reflect.get(a, 'number'))))
        }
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
  [AccountRole.Owner, {}, true],
  [AccountRole.Maintainer, {}, true],
  [AccountRole.User, { administrators: [actor] }, true],
  [AccountRole.User, { supervisors: [actor] }, true],
  [AccountRole.User, { employees: [actor] }, false],
  [AccountRole.User, { supervisors: [actor], archived: true }, false]
])('checks %s pricing access for %j and records server-authored history', async (role, membership, allowed) => {
  const { rows, guard } = fixture()
  const { ctx, middleware } = await guard(role, membership)
  const domain = 'materials-reference-price' as OperationDomain
  const args = { ids: [material], amount: 12.5, currency: 'sgd', year: 2026, month: 3 }
  const action = middleware.domainRequest(ctx, domain, args)
  if (!allowed) {
    await expect(action).rejects.toThrow()
    expect(rows.get(material)).toMatchObject({ referencePrice: 11 })
    return
  }
  await expect(action).resolves.toMatchObject({ value: {} })
  const row = rows.get(material)
  expect(row).toMatchObject({
    referencePrice: 12.5,
    referenceCurrency: 'SGD',
    referenceYear: 2026,
    referenceMonth: 3,
    referencePriceHistory: [
      {
        actor,
        time: expect.any(Number),
        previous: { amount: 11, currency: 'MYR', year: 2025 },
        next: { amount: 12.5, currency: 'SGD', year: 2026, month: 3 }
      }
    ]
  })
  await middleware.domainRequest(ctx, domain, args)
  expect(Reflect.get(rows.get(material) as Doc, 'referencePriceHistory')).toHaveLength(1)
})

test('blocks direct price and history writes while allowing employees to save quotations', async () => {
  const { access, guard } = fixture()
  const { ctx, middleware } = await guard(AccountRole.User, { employees: [actor] })
  expect(touchesReferencePrices({ $rename: { arbitrary: 'referencePrice' } })).toBe(true)
  expect(touchesReferencePrices({ $set: { 'referencePriceHistory.0': {} } })).toBe(true)
  const direct = access.factory.createTxUpdateDoc(materialClass, space, material, {
    $set: { referencePrice: 9 }
  } as unknown as import('@hcengineering/core').DocumentUpdate<Doc>)
  await expect(middleware.tx(ctx, [direct])).rejects.toThrow()
  await expect(middleware.domainRequest(ctx, 'materials-quotation' as OperationDomain, quote)).resolves.toMatchObject({
    value: { id: expect.any(String) }
  })
})

test('concurrent saves share numbering across all four categories, restart for a new year, and retain the line’s price snapshot', async () => {
  const { access, find, rows } = fixture()
  const categories = ['SERVICE', 'TRADING', 'MANUFACTURING', 'PARTS', 'TRADING']
  const results = await Promise.all(
    categories.map(async (category) => await saveQuotation({ ...quote, category }, access))
  )
  expect(results.every(({ id }) => id !== undefined)).toBe(true)
  expect(
    find(quotationClass, {})
      .map((row) => Reflect.get(row, 'number'))
      .sort()
  ).toEqual(['ARQ2026-0001', 'ARQ2026-0002', 'ARQ2026-0003', 'ARQ2026-0004', 'ARQ2026-0005'])
  const nextYear = await saveQuotation({ ...quote, quoteDate: '2027-01-01' }, access)
  expect(rows.get(nextYear.id as string)).toMatchObject({ number: 'ARQ2027-0001' })
  Reflect.set(rows.get(material) as Doc, 'referencePrice', 20)
  const id = results[0].id
  await expect(saveQuotation({ ...quote, id, revision: 0, quoteDate: '2027-01-01' }, access)).resolves.toEqual({
    error: 'quoteYear'
  })
  await saveQuotation({ ...quote, id, revision: 0, status: 'sent' }, access)
  expect(rows.get(id as string)).toMatchObject({
    status: 'sent',
    lines: [{ unitPrice: 0, referencePrice: 11, referenceCurrency: 'MYR' }]
  })
})

test('keeps a legacy quotation’s number and starts the new annual series at one', async () => {
  const { access, rows } = fixture()
  const legacy = 'fixture-old-quote' as Ref<Doc>
  rows.set(legacy, {
    ...quote,
    _id: legacy,
    _class: quotationClass,
    space,
    category: undefined,
    author: actor,
    year: 2026,
    sequence: 900,
    revision: 0,
    number: 'QT-2026-0900'
  } as unknown as Doc)
  const { id } = await saveQuotation(quote, access)
  expect(rows.get(id as string)).toMatchObject({ number: 'ARQ2026-0001' })
  const earlier = 'fixture-earlier-arq' as Ref<Doc>
  rows.set(earlier, {
    ...quote,
    _id: earlier,
    _class: quotationClass,
    space,
    year: 2026,
    sequence: 902,
    number: 'ARQ2026-902-PARTS-FP'
  } as unknown as Doc)
  const current = 'fixture-current-arq' as Ref<Doc>
  rows.set(current, {
    ...quote,
    _id: current,
    _class: quotationClass,
    space,
    year: 2026,
    sequence: 22,
    number: 'ARQ2026-0022'
  } as unknown as Doc)
  expect((await saveQuotation(quote, access)).quote?.number).toBe('ARQ2026-0023')
  await saveQuotation({ ...quote, id: legacy, revision: 0, status: 'sent' }, access)
  expect(rows.get(legacy)).toMatchObject({ number: 'QT-2026-0900', status: 'sent' })
})

test('server limits company settings to administrators and applies personal initials and signature', async () => {
  const { rows, access, guard } = fixture()
  const personId = 'fixture-person' as Ref<Doc>
  rows.set(personId, {
    _id: personId,
    _class: 'contact:class:Person',
    personUuid: actor,
    name: 'Lan,Fixture'
  } as unknown as Doc)
  const member = await guard(AccountRole.User, { supervisors: [actor] })
  const settings = 'materials-quotation-settings' as OperationDomain
  const company = {
    name: 'Fixture Company',
    registration: '',
    address: '',
    phone: '',
    fax: '',
    email: '',
    terms: ['Fixture terms'],
    footerText: 'Fixture link',
    footerUrl: 'https://example.test',
    logo: ''
  }
  await expect(
    member.middleware.domainRequest(member.ctx, settings, { op: 'company', value: company })
  ).rejects.toThrow()
  const admin = await guard(AccountRole.User, { administrators: [actor] })
  await expect(
    admin.middleware.domainRequest(admin.ctx, settings, { op: 'company', value: company })
  ).resolves.toMatchObject({ value: {} })
  expect(initialsFor('Chan Jun')).toBe('CJ')
  const signer = { initials: 'fix', phone: '000', title: 'Fixture', email: '', signature: 'fake-signature' }
  await expect(
    member.middleware.domainRequest(member.ctx, settings, { op: 'signer', value: signer })
  ).resolves.toMatchObject({ value: {} })
  const { id } = await saveQuotation(quote, access)
  expect(rows.get(id as string)).toMatchObject({ number: 'ARQ2026-0001', signerInitials: 'FIX', from: 'Fixture Lan' })
  expect(await quotationPrintDetails(id, access)).toMatchObject({
    company: { name: 'Fixture Company' },
    signer: { name: 'Fixture Lan', signature: 'fake-signature' }
  })
  expect(await member.middleware.findAll(member.ctx, quotationSettingsClass, {})).toHaveLength(0)
})

test('changing sale price or pricing a kit does not touch default prices', async () => {
  const { rows, guard } = fixture()
  const { ctx, middleware } = await guard(AccountRole.User, { employees: [actor] })
  const result = await middleware.domainRequest(ctx, 'materials-quotation' as OperationDomain, {
    ...quote,
    lines: [
      { ...quote.lines[0], kind: 'material', unitPrice: 3, uom: 'PCS' },
      {
        id: 'kit',
        kind: 'kit',
        code: '',
        name: 'Fake kit',
        quantity: 1,
        unitPrice: 30,
        parts: [{ id: 'part', code: 'FAKE-01', material, unitPrice: 50000 }]
      }
    ]
  })
  expect(rows.get(material)).toMatchObject({ referencePrice: 11 })
  expect(result.value.quote.lines).toMatchObject([{ unitPrice: 3, referencePrice: 11 }, { unitPrice: 30 }])
  expect(result.value.quote.lines[1].parts[0].unitPrice).toBeUndefined()
})

test('saves selected material and kit photos and rejects photos belonging to a different material', async () => {
  const { rows, access } = fixture()
  const photo = 'fixture-photo-document' as Ref<Doc>
  rows.set(photo, { _id: photo, _class: photoClass, attachedTo: material, file: 'fixture-blob' } as unknown as Doc)
  const lines = [
    { ...quote.lines[0], kind: 'material', photo: 'fixture-blob' },
    {
      id: 'kit',
      kind: 'kit',
      code: '',
      name: 'Fixture kit',
      quantity: 1,
      unitPrice: 20,
      parts: [{ id: 'part', code: 'FAKE-PART', material, photo: 'fixture-blob' }]
    }
  ]
  await expect(saveQuotation({ ...quote, lines: [{ ...lines[0], photo: 'other-blob' }] }, access)).resolves.toEqual({
    error: 'invalid'
  })
  const saved = await saveQuotation({ ...quote, lines }, access)
  expect(saved.quote).toMatchObject({
    number: 'ARQ2026-0001',
    lines: [{ photo: 'fixture-blob' }, { parts: [{ photo: 'fixture-blob' }] }]
  })
})

const importDomain = 'materials-reference-price-import' as OperationDomain
const item2 = 'fixture-price-2' as Ref<Doc>
const importArgs = {
  items: [
    { id: material, amount: 11 },
    { id: item2, amount: 0 }
  ],
  year: 2026,
  month: 12,
  currency: 'MYR',
  importId: 'fixture-import',
  filenames: ['fixture.pdf', 'fixture.csv']
}

test('checks import permission, records each price once and reuses one audit across batches', async () => {
  const { rows, guard, find } = fixture()
  rows.set(item2, { _id: item2, _class: materialClass, space } as Doc)
  const staff = await guard(AccountRole.User, { employees: [actor] })
  await expect(staff.middleware.domainRequest(staff.ctx, importDomain, importArgs)).rejects.toThrow()
  expect(find(auditEventClass, {})).toHaveLength(0)
  const boss = await guard(AccountRole.User, { supervisors: [actor] })
  const send = async (args: typeof importArgs): Promise<unknown> =>
    await boss.middleware.domainRequest(boss.ctx, importDomain, args)
  await expect(send({ ...importArgs, items: [importArgs.items[0]] })).resolves.toMatchObject({ value: { changed: 1 } })
  await expect(send(importArgs)).resolves.toMatchObject({ value: { changed: 1 } })
  await expect(send(importArgs)).resolves.toMatchObject({ value: { changed: 0 } })
  expect(rows.get(material)).toMatchObject({
    referencePrice: 11,
    referenceYear: 2026,
    referenceMonth: 12,
    referencePriceHistory: [
      {
        actor,
        time: expect.any(Number),
        previous: { amount: 11, currency: 'MYR', year: 2025 },
        next: { amount: 11, currency: 'MYR', year: 2026, month: 12 }
      }
    ]
  })
  expect(rows.get(item2)).toMatchObject({
    referencePrice: 0,
    referenceYear: 2026,
    referenceMonth: 12,
    referencePriceHistory: [
      { actor, time: expect.any(Number), next: { amount: 0, currency: 'MYR', year: 2026, month: 12 } }
    ]
  })
  expect(find(auditEventClass, {})).toMatchObject([
    {
      kind: 'update',
      actor,
      count: 2,
      label: 'Price import · 2 · fixture.pdf, fixture.csv',
      firstOn: expect.any(Number),
      lastOn: expect.any(Number)
    }
  ])
  const rerun = { ...importArgs, importId: 'fixture-import-again' }
  await expect(send(rerun)).resolves.toMatchObject({ value: { changed: 0 } })
  expect(Reflect.get(rows.get(item2) as Doc, 'referencePriceHistory')).toHaveLength(1)
})

test('rejects stale revisions without leaving an audit or a partial change', async () => {
  const { rows, find, access } = fixture()
  rows.set(item2, { _id: item2, _class: materialClass, space } as Doc)
  const apply = access.apply
  access.apply = async (batch) => {
    Reflect.set(rows.get(item2) as Doc, 'referenceRevision', 1)
    return await apply(batch)
  }
  await expect(importReferencePrices(importArgs, access)).resolves.toEqual({ error: 'conflict' })
  expect(rows.get(material)).toMatchObject({ referenceYear: 2025 })
  expect(find(auditEventClass, {})).toHaveLength(0)
  access.apply = apply
  await expect(importReferencePrices(importArgs, access)).resolves.toEqual({ changed: 2 })
})

test('rejects overlarge batches, duplicate IDs, invalid months and direct import audit writes', async () => {
  const { access, guard } = fixture()
  const boss = await guard(AccountRole.User, { supervisors: [actor] })
  for (const args of [
    { ...importArgs, month: 13 },
    { ...importArgs, items: Array.from({ length: 101 }, (_, index) => ({ id: 'fixture-' + index, amount: 1 })) },
    { ...importArgs, items: [importArgs.items[0], importArgs.items[0]] }
  ]) {
    await expect(boss.middleware.domainRequest(boss.ctx, importDomain, args)).resolves.toMatchObject({
      value: { error: 'invalid' }
    })
  }
  const id = (priceImportAuditPrefix + actor + ':fixture-forged') as Ref<Doc>
  const audit = access.factory.createTxCreateDoc(
    auditEventClass,
    space,
    { kind: 'view', actor, count: 1 } as unknown as import('@hcengineering/core').Data<Doc>,
    id
  )
  await expect(boss.middleware.tx(boss.ctx, [audit])).rejects.toThrow()
})
