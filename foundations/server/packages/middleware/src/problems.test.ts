// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import core, {
  AccountRole,
  SortingOrder,
  TxFactory,
  TxProcessor,
  systemAccount,
  toFindResult,
  type Class,
  type Doc,
  type DomainParams,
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
import { DepartmentGuardMiddleware, departmentAccessMixin, departmentClass, orderClass } from './departmentGuard'
import { problemClass } from './problems'

const employee = 'fixture-employee'
const clerk = 'fixture-clerk'
const manager = 'fixture-manager'
const administrator = 'fixture-admin'
const supervisor = 'fixture-supervisor'
const accountant = 'fixture-accountant'
const owner = 'fixture-owner'
const outsider = 'fixture-outsider'
const accounts = 'fixture-accounts'
const design = 'fixture-design'
const assembly = 'fixture-assembly'
const empty = 'fixture-empty'
const person = 'fixture-person'
const todo = 'fixture-todo'
const issue = 'fixture-issue'
const order = 'fixture-order'
const todoClass = 'time:class:ToDo'
const requestClass = 'process:class:ApproveRequest'
const personClass = 'contact:class:Person'
const employeeClass = 'contact:mixin:Employee'
const base = { description: 'Fixture: the part does not fit', department: accounts }
const source = { kind: 'todo', id: todo }
const file = (index: number): string => 'problem-file-' + employee + '-' + String(index).padStart(24, '0')

function fixture () {
  const docs = new Map<string, Doc>()
  const factory = new TxFactory(systemAccount.primarySocialId)
  const add = (cls: string, id: string, fields: Record<string, unknown>): void => {
    docs.set(id, { _id: id, _class: cls, space: core.space.Workspace, modifiedOn: 1, ...fields } as Doc)
  }
  const team = (id: string, data: object, projectSpace?: string, createdOn = 0): void => {
    add(departmentClass, id, { name: id, createdOn, [departmentAccessMixin]: { ...data, projectSpace } })
  }
  team(assembly, { employees: [employee], supervisors: [supervisor] })
  team(design, { employees: [clerk], supervisors: [manager] }, 'fixture-project', 2)
  team(
    accounts,
    { supervisors: [manager], administrators: [administrator, manager], employees: [accountant] },
    undefined,
    3
  )
  team(empty, {})
  team('fixture-archived', { archived: true })
  add(personClass, person, { personUuid: employee })
  add(employeeClass, 'fixture-employee-ref', { personUuid: clerk, active: true })
  add(todoClass, todo, { user: person, title: 'Fixture to-do' })
  add(requestClass, 'fixture-approval', { user: person, title: 'Fixture approval' })
  add('tracker:class:Issue', issue, {
    assignee: person,
    title: 'Fixture issue',
    identifier: 'FIX-23',
    space: 'fixture-project'
  })
  add(orderClass, order, {
    title: 'Fixture order',
    number: 'ORD-FIX',
    state: 'active',
    current: 1,
    stages: [
      { id: 'first', name: 'Fixture drawing', department: design, status: 'done' },
      { id: 'second', name: 'Fixture assembly', department: assembly, status: 'active', assignee: employee }
    ]
  })

  function matches (doc: Doc, query: object): boolean {
    return Object.entries(query).every(([key, value]) => {
      const actual = key
        .split('.')
        .reduce<unknown>(
        (record, prop) => (record != null && typeof record === 'object' ? Reflect.get(record, prop) : undefined),
        doc
      )
      if (value !== null && typeof value === 'object' && '$exists' in value) {
        return (actual !== undefined) === value.$exists
      }
      if (value !== null && typeof value === 'object' && '$in' in value) {
        return (Array.isArray(actual) ? actual : [actual]).some((item) => (value.$in as unknown[]).includes(item))
      }
      return actual === value
    })
  }
  const find = (cls: string, query: object, options?: FindOptions<Doc>): Doc[] => {
    const found = [...docs.values()].filter(
      (doc) => (doc._class === cls || (cls === todoClass && doc._class === requestClass)) && matches(doc, query)
    )
    if (Object.values(options?.sort ?? {}).includes(SortingOrder.Descending)) {
      found.sort((a, b) => (Reflect.get(b, 'sequence') ?? 0) - (Reflect.get(a, 'sequence') ?? 0))
    }
    return found.slice(0, options?.limit ?? found.length)
  }
  const tx = async (_ctx: unknown, [batch]: TxApplyIf[]): Promise<{ success: boolean }> => {
    if (
      batch.match?.some(({ _class, query }) => find(_class, query).length === 0) === true ||
      batch.notMatch?.some(({ _class, query }) => find(_class, query).length > 0) === true
    ) {
      return { success: false }
    }
    for (const action of batch.txes) {
      expect(action.space).toBe(core.space.DerivedTx)
      if (action._class === core.class.TxCreateDoc) {
        docs.set(action.objectId, TxProcessor.createDoc2Doc(action as TxCreateDoc<Doc>))
      }
      if (action._class === core.class.TxUpdateDoc) {
        TxProcessor.updateDoc2Doc(docs.get(action.objectId) as Doc, action as TxUpdateDoc<Doc>)
      }
    }
    return { success: true }
  }
  const pipeline = {
    hierarchy: { hasClass: () => true, isDerived: (cls: string) => cls === requestClass },
    storageAdapter: { stat: async () => ({ contentType: 'application/x-auraplex-problem-file' }) }
  } as unknown as PipelineContext
  const domain = 'problems' as OperationDomain
  const next = {
    findAll: async (_ctx: unknown, cls: string, query: object, options: FindOptions<Doc>) =>
      toFindResult(find(cls, query, options)),
    tx
  } as unknown as Middleware
  const context = (uuid: string, role = AccountRole.User) =>
    ({
      contextData: { account: { ...systemAccount, uuid, role }, broadcast: { txes: [], targets: {} } }
    }) as unknown as MeasureContext<SessionData>
  const guard = DepartmentGuardMiddleware.create(context(employee), pipeline, next)
  async function request (actor: string, op: string, args: DomainParams = {}, role = AccountRole.User) {
    const result = await (await guard).domainRequest(context(actor, role), domain, { op, ...args })
    return result.value
  }
  return { request, docs, add, find, guard, context, factory }
}

test('defaults to the previous order stage (or first), the issue department and the first active own department', async () => {
  const { request, docs } = fixture()
  const depart = (s?: object) => request(employee, 'default', { source: s })
  await expect(depart()).resolves.toEqual({ department: assembly })
  await expect(depart(source)).resolves.toEqual({ department: assembly })
  await expect(depart({ kind: 'issue', id: issue })).resolves.toEqual({ department: design })
  await expect(depart({ kind: 'order', id: order, stage: 'second' })).resolves.toEqual({ department: design })
  const row = docs.get(order) as Doc
  const stages = Reflect.get(row, 'stages')
  stages[0].assignee = employee
  stages[0].status = 'active'
  Reflect.set(row, 'current', 0)
  await expect(depart({ kind: 'order', id: order, stage: 'first' })).resolves.toEqual({ department: design })
})

test('de-duplicates receiving leads, informs own supervisor once and uses owner fallback for empty departments', async () => {
  const { request, docs } = fixture()
  const report = await request(employee, 'create', { ...base, source })
  expect(docs.get(report.id)).toMatchObject({
    number: 'PRB-0001',
    reporterDepartment: assembly,
    description: base.description,
    history: [{ kind: 'report', recipients: [administrator, manager], informed: [supervisor], notifyOwners: false }]
  })
  const own = await request(employee, 'create', { ...base, department: assembly })
  expect(docs.get(own.id)).toMatchObject({ history: [{ recipients: [supervisor], informed: [] }] })
  const fallback = await request(employee, 'create', { ...base, department: empty })
  expect(docs.get(fallback.id)).toMatchObject({
    history: [{ recipients: [], informed: [supervisor], notifyOwners: true }]
  })
})

test('checks assignee and roles, excludes approvals, and permits a super admin to report another task', async () => {
  const { request } = fixture()
  await expect(request(outsider, 'create', { ...base, source })).resolves.toEqual({ error: 'denied' })
  await expect(
    request(employee, 'create', { ...base, source: { kind: 'todo', id: 'fixture-approval' } })
  ).resolves.toEqual({ error: 'denied' })
  await expect(request(employee, 'create', { ...base, department: 'fixture-archived' })).resolves.toEqual({
    error: 'invalid'
  })
  await expect(request(outsider, 'create', base, AccountRole.Guest)).rejects.toThrow()
  await expect(request(owner, 'create', { ...base, source }, AccountRole.Owner)).resolves.toEqual({
    id: expect.any(String)
  })
})

test('makes concurrent duplicate reports single, and allows a new report after resolving', async () => {
  const { request, docs } = fixture()
  const result = await Promise.all([
    request(employee, 'create', { ...base, source }),
    request(employee, 'create', { ...base, source })
  ])
  expect(result).toEqual(expect.arrayContaining([{ id: expect.any(String) }, { error: 'duplicate' }]))
  const first = result.find((entry) => entry.id !== undefined).id
  await expect(request(supervisor, 'resolve', { id: first, revision: 0, note: 'Fixture resolution' })).resolves.toEqual(
    { error: 'denied' }
  )
  await expect(
    request(administrator, 'resolve', { id: first, revision: 0, note: 'Fixture resolution' })
  ).resolves.toEqual({})
  expect(docs.get(first)).toMatchObject({
    status: 'resolved',
    resolvedBy: administrator,
    resolution: 'Fixture resolution',
    history: [{ kind: 'report' }, { kind: 'resolve', recipients: [employee, supervisor] }]
  })
  const second = await request(employee, 'create', { ...base, source })
  expect(docs.get(second.id)).toMatchObject({ number: 'PRB-0002' })
})

test('transfers to a department and then a chosen active member, preserving former leaders’ read access only', async () => {
  const { request, docs } = fixture()
  const { id } = await request(employee, 'create', base)
  await expect(
    request(manager, 'transfer', { id, revision: 0, department: design, note: 'Check drawing' })
  ).resolves.toEqual({})
  await expect(request(administrator, 'detail', { id })).resolves.toMatchObject({ problem: { canHandle: false } })
  await expect(request(administrator, 'resolve', { id, revision: 1, note: 'Blocked' })).resolves.toEqual({
    error: 'denied'
  })
  await expect(
    request(manager, 'transfer', { id, revision: 1, department: accounts, assignee: clerk, note: 'Wrong team' })
  ).resolves.toEqual({ error: 'invalid' })
  await expect(
    request(manager, 'transfer', { id, revision: 1, department: assembly, note: 'Back to assembly' })
  ).resolves.toEqual({})
  await expect(
    request(supervisor, 'transfer', {
      id,
      revision: 2,
      department: design,
      assignee: clerk,
      note: 'Check the CAD file'
    })
  ).resolves.toEqual({})
  await expect(request(clerk, 'overview')).resolves.toMatchObject({ manages: true, pending: [{ _id: id }] })
  await expect(request(outsider, 'detail', { id })).resolves.toEqual({ error: 'denied' })
  await expect(request(owner, 'detail', { id }, AccountRole.Owner)).resolves.toMatchObject({
    problem: { canHandle: true }
  })
  await expect(request(clerk, 'resolve', { id, revision: 2, note: 'Fixture stale' })).resolves.toEqual({
    error: 'conflict'
  })
  await expect(request(clerk, 'resolve', { id, revision: 3, note: 'Fixture fixed' })).resolves.toEqual({})
  expect(docs.get(id)).toMatchObject({
    department: design,
    previousDepartments: [accounts, design, assembly],
    status: 'resolved',
    history: [
      { kind: 'report' },
      { kind: 'transfer', recipients: [manager, employee] },
      { kind: 'transfer', recipients: [supervisor, employee] },
      { kind: 'transfer', recipients: [clerk, employee] },
      { kind: 'resolve', actor: clerk }
    ]
  })
})

test('checks five unique owned files and only returns authorised order history and protected downloads', async () => {
  const { request, guard, context, factory } = fixture()
  const attachments = Array.from({ length: 5 }, (_, index) => ({ file: file(index), name: 'fixture.txt' }))
  await expect(
    request(employee, 'create', { ...base, attachments: [...attachments, { file: file(5), name: 'sixth' }] })
  ).resolves.toEqual({ error: 'invalid' })
  await expect(
    request(employee, 'create', { ...base, attachments: [attachments[0], attachments[0]] })
  ).resolves.toEqual({ error: 'invalid' })
  const { id } = await request(employee, 'create', {
    ...base,
    attachments,
    source: { kind: 'order', id: order, stage: 'second' }
  })
  expect(id).toEqual(expect.any(String))
  await expect(request(outsider, 'fileAccess', { file: file(0) })).resolves.toEqual({ allowed: false })
  await expect(request(supervisor, 'fileAccess', { file: file(0) })).resolves.toEqual({ allowed: true })
  await expect(request(outsider, 'order', { id: order })).resolves.toEqual({ problems: [] })
  await expect(request(employee, 'order', { id: order })).resolves.toMatchObject({
    problems: [{ _id: id, status: 'open' }]
  })
  const middleware = await guard
  await expect(middleware.findAll(context(administrator), problemClass, {})).resolves.toHaveLength(0)
  const cls = problemClass as Ref<Class<Doc>>
  const rm = factory.createTxRemoveDoc(cls, core.space.Workspace, id)
  await expect(middleware.tx(context(owner, AccountRole.Owner), [rm])).rejects.toThrow()
  const probe = factory.createTxApplyIf(core.space.Workspace, 'probe', [{ _class: cls, query: {} }], [], [], 'probe')
  await expect(middleware.tx(context(employee), [probe])).rejects.toThrow()
})
