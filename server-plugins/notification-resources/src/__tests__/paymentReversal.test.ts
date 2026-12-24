// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { AccountRole } from '@hcengineering/core'
import contact from '@hcengineering/contact'
import departments, { flowId, flowKeys } from '@hcengineering/departments'
import notification from '@hcengineering/notification'
import { OnOrder } from '../index'

jest.mock('@hcengineering/account-client', () => ({
  getClient: () => ({ getWorkspaceMembers: async () => [{ person: 'designer', role: AccountRole.User }] })
}))
jest.mock('@hcengineering/server-token', () => ({ generateToken: () => 'fake-test-token' }))
jest.mock('@hcengineering/server-contact', () => ({
  getPersonSpaces: async () => [{ _id: 'design-private', person: 'designer-person' }],
  getAccountBySocialId: jest.fn(),
  getEmployeesBySocialIds: jest.fn()
}))

const now = Date.parse('2026-11-27T12:00:00+08:00')
function fixture (started: boolean): any {
  return {
    workspace: { uuid: 'workspace' },
    ctx: { contextData: { broadcast: { txes: [] } } },
    txes: [],
    cache: new Map(),
    contextCache: new Map(),
    removedMap: new Map(),
    findAll: async (_ctx: unknown, cls: string) => {
      if (cls === departments.class.Order) {
        return [
          {
            _id: 'order',
            _class: cls,
            space: 'workspace',
            number: 'ORD-TEST',
            title: 'Fake order',
            state: 'active',
            paidOn: 1,
            current: 1,
            stages: [
              { id: 'sales', name: 'Sales', status: 'done', steps: [] },
              {
                id: 'design',
                name: 'Design',
                status: started ? 'active' : 'waiting',
                startedOn: started ? 2 : undefined,
                assignee: 'designer',
                steps: []
              }
            ]
          }
        ]
      }
      if (cls === contact.mixin.Employee) {
        return [{ _id: 'designer-person', active: true, personUuid: 'designer', role: 'USER' }]
      }
      if (cls === notification.class.DocNotifyContext) return [{ _id: 'context', objectId: 'order', user: 'designer' }]
      return []
    },
    txFactory: {
      createTxCreateDoc: (cls: string, space: string, attributes: unknown) => ({ cls, space, attributes }),
      createTxUpdateDoc: (cls: string, space: string, id: string, operations: unknown) => ({
        cls,
        space,
        id,
        operations
      })
    }
  }
}
const action = {
  _class: core.class.TxCreateDoc,
  objectClass: departments.class.OrderAction,
  objectId: 'undo',
  modifiedOn: now,
  modifiedBy: 'seller',
  attributes: { kind: 'unpaid', order: 'order', stage: 'sales', reason: 'Fake reason' }
}

test('notifies the active designer and creates a Monday follow-up with no stage changes', async () => {
  const result: any[] = await OnOrder([action as any], fixture(true))
  expect(result.find(({ cls }) => cls === departments.class.Order).operations).toEqual({
    $unset: { paidOn: true, paidBy: true, paidAmount: true, paidNote: true, paidPercent: true, paymentReleased: true }
  })
  expect(result.find(({ cls }) => cls === notification.class.CommonInboxNotification).attributes).toMatchObject({
    user: 'designer'
  })
  expect(result.find(({ cls }) => cls === 'time:class:ToDo').attributes).toMatchObject({
    user: 'designer-person',
    dueDate: Date.parse('2026-11-30T23:59:59.999+08:00')
  })
  expect(result.find(({ cls }) => cls === departments.class.OrderAction).attributes).toMatchObject({
    kind: 'paymentContinues',
    stage: 'design'
  })
})

test('only clears payment when the next stage has not started', async () => {
  expect(await OnOrder([action as any], fixture(false))).toHaveLength(1)
})

function fakeOrder (doc: any, flows: any[] = []): any {
  const control = fixture(false)
  const find = control.findAll
  control.ctx.contextData.account = { role: AccountRole.User }
  control.findAll = async (ctx: unknown, cls: string, query: any) => {
    if (cls === departments.class.OrderFlow) return flows.filter((flow) => flow._id === query._id)
    if (cls === departments.class.Order) return doc != null ? [doc] : []
    if (cls === contact.mixin.Employee && query.personUuid === 'seller') return []
    return find(ctx, cls)
  }
  return control
}

async function create (attributes: any, flows: any[] = []): Promise<any> {
  const tx = {
    ...action,
    objectClass: departments.class.Order,
    objectId: 'order',
    objectSpace: 'workspace',
    attributes: { salesOwner: 'seller', title: 'Fake', state: 'active', ...attributes }
  }
  const result: any[] = await OnOrder([tx as any], fakeOrder(undefined, flows))
  return result.find((it) => it.cls === departments.class.Order).operations
}

test.each([...flowKeys, undefined])('create with %s uses the right preset and payment gate', async (flow) => {
  const expected = { standard: 'materials', custom: 'design', procurement: 'purchase', overhaul: 'assessment' }
  const doc = await create(flow != null ? { flow } : {})
  expect(doc.stages[1].id).toBe(expected[flow ?? 'standard'])
  expect(doc.stages.map((stage: any) => stage.waitForPayment)).toEqual(doc.stages.map((_: any, i: number) => i === 1))
})

test('saved standard stages win, other preset IDs remain independent and legacy strings normalize', async () => {
  expect(flowId('standard')).toBe(departments.ids.OrderFlow)
  const flows = [{ _id: departments.ids.OrderFlow, stages: [{ id: 'saved', name: 'Saved', steps: ['Old'] }] }]
  const doc = await create({}, flows)
  expect(doc.stages[0]).toMatchObject({ id: 'saved', steps: [{ name: 'Old', done: false, startedOn: now }] })
  expect((await create({ flow: 'custom' }, flows)).stages[0].id).toBe('sales')
})

const fakeStages = [
  { id: 'sales', name: 'Sales', department: 'team', steps: ['A'] },
  { id: 'design', name: 'Design', department: 'team', steps: [{ name: 'B', estimateDays: 2, assignee: 'designer' }] }
]
async function apply (doc: any, attributes: any, modifiedOn = now): Promise<any[]> {
  const tx = {
    ...action,
    modifiedOn,
    attributes: { order: 'order', stage: doc.stages[doc.current].id, actor: 'seller', ...attributes }
  }
  const results: any[] = await OnOrder([tx as any], fakeOrder(doc))
  for (const item of results) if (item.cls === departments.class.Order) Object.assign(doc, item.operations)
  return results
}
const notices = (items: any[]): any[] => items.filter((item) => item.cls === notification.class.CommonInboxNotification)

test('free order starts later, payment checks sales and activates assigned steps, return resets only unfinished steps', async () => {
  const doc = {
    _id: 'order',
    space: 'workspace',
    salesOwner: 'seller',
    ...(await create({
      flow: 'free',
      customStages: fakeStages,
      state: 'pending'
    }))
  }
  expect(doc.stages[0].steps[0].startedOn).toBeUndefined()
  await apply(doc, { kind: 'start' }, now + 1)
  expect(doc.stages[0].steps[0].startedOn).toBe(now + 1)
  expect(doc.stages[1].steps[0].startedOn).toBeUndefined()
  const paid = await apply(doc, { kind: 'paid' }, now + 2)
  expect(doc.stages[0].steps[0]).toMatchObject({ done: true, doneOn: now + 2 })
  expect(doc.stages[1].steps[0].startedOn).toBe(now + 2)
  expect(notices(paid).filter((it) => it.attributes.user === 'designer')).toHaveLength(1)
  doc.stages[0].steps.push({ name: 'Open', done: false, startedOn: now })
  await apply(doc, { kind: 'return', reason: 'Fake', target: 'sales' }, now + 3)
  expect(doc.stages[0].steps.map((it: any) => it.startedOn)).toEqual([now + 1, now + 3])
})

test('assign once without a todo, start estimate on entry, keep it on edit and uncheck, then remove by id', async () => {
  const doc = { _id: 'order', space: 'workspace', ...(await create({ flow: 'free', customStages: fakeStages })) }
  const add = await apply(doc, { kind: 'stepAdd', name: 'New', assignee: 'designer' })
  expect(notices(add)).toHaveLength(1)
  expect(add.some((it) => it.cls === 'time:class:ToDo')).toBe(false)
  const stepId = doc.stages[0].steps[1].id
  const edit = { kind: 'stepEdit', stepId, assignee: 'designer', name: 'Changed', estimateDays: 2 }
  expect(notices(await apply(doc, edit, now + 1))).toHaveLength(0)
  await apply(doc, { ...edit, estimateDays: 4 }, now + 2)
  await apply(doc, { kind: 'step', stepId }, now + 3)
  expect(doc.stages[0].steps[1].doneOn).toBe(now + 3)
  await apply(doc, { kind: 'step', stepId }, now + 4)
  expect(doc.stages[0].steps[1]).toMatchObject({ done: false, startedOn: now + 1, estimateDays: 4 })
  expect(doc.stages[0].steps[1].doneOn).toBeUndefined()
  await apply(doc, { kind: 'stepRemove', stepId })
  expect(doc.stages[0].steps).toHaveLength(1)
})

test('an added flow gives the order its stages and keeps its name on the order', async () => {
  const flows = [{ _id: 'repair', name: 'Repair', stages: [{ id: 'sales', name: 'Sales', steps: ['Quote'] }] }]
  const doc = await create({ flow: 'repair' }, flows)
  expect(doc.flowName).toBe('Repair')
  expect(doc.stages).toHaveLength(1)
  expect(doc.stages[0].steps[0].name).toBe('Quote')
  expect((await create({ flow: 'custom' }, flows)).flowName).toBeUndefined()
  // Changed for one order: its own stages, the name of the flow, and the flow itself stays as it was.
  const changed = await create({ flow: 'repair', customStages: fakeStages }, flows)
  expect(changed.flowName).toBe('Repair')
  expect(changed.stages.map((it: any) => it.id)).toEqual(['sales', 'design'])
  expect(flows[0].stages).toHaveLength(1)
})

test('a deposit stores only its share and starts the waiting stage when it is enough', async () => {
  const pay = async (attributes: any): Promise<any> => {
    const control = fixture(false)
    const find = control.findAll
    control.findAll = async (ctx: unknown, cls: string) =>
      (await find(ctx, cls)).map((it: any) => (cls === departments.class.Order ? { ...it, paidOn: undefined } : it))
    return await OnOrder(
      [
        {
          ...action,
          attributes: { kind: 'paid', order: 'order', stage: 'sales', actor: 'seller', ...attributes }
        } as any
      ],
      control
    )
  }
  const orderUpdates = (rows: any[]): any[] =>
    rows
      .filter(({ cls, operations }) => cls === departments.class.Order && operations !== undefined)
      .map((it) => it.operations)
  expect(orderUpdates(await pay({ paidPercent: 50, paidNote: ' half ' }))).toEqual([
    { paidPercent: 50, paidBy: 'seller', paidNote: 'half' }
  ])
  const released = orderUpdates(await pay({ paidPercent: 50, release: true }))
  expect(released).toContainEqual({ paidPercent: 50, paidBy: 'seller', paymentReleased: true })
  expect(released.find((it) => it.stages !== undefined).stages[1]).toMatchObject({ status: 'active' })
  expect(orderUpdates(await pay({})).find((it) => it.paidOn !== undefined)).toMatchObject({
    paidOn: now,
    $unset: { paidPercent: true }
  })
})
