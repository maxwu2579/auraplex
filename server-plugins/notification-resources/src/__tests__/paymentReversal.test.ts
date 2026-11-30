// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { AccountRole } from '@hcengineering/core'
import contact from '@hcengineering/contact'
import departments from '@hcengineering/departments'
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
    txes: [], cache: new Map(), contextCache: new Map(), removedMap: new Map(),
    findAll: async (_ctx: unknown, cls: string) => {
      if (cls === departments.class.Order) return [{ _id: 'order', _class: cls, space: 'workspace', number: 'ORD-TEST',
        title: 'Fake order', state: 'active', paidOn: 1, current: 1, stages: [
          { id: 'sales', name: 'Sales', status: 'done', steps: [] },
          { id: 'design', name: 'Design', status: started ? 'active' : 'waiting', startedOn: started ? 2 : undefined,
            assignee: 'designer', steps: [] }
        ] }]
      if (cls === contact.mixin.Employee) return [{ _id: 'designer-person', active: true, personUuid: 'designer', role: 'USER' }]
      if (cls === notification.class.DocNotifyContext) return [{ _id: 'context', objectId: 'order', user: 'designer' }]
      return []
    },
    txFactory: {
      createTxCreateDoc: (cls: string, space: string, attributes: unknown) => ({ cls, space, attributes }),
      createTxUpdateDoc: (cls: string, space: string, id: string, operations: unknown) => ({ cls, space, id, operations })
    }
  }
}
const action = { _class: core.class.TxCreateDoc, objectClass: departments.class.OrderAction,
  objectId: 'undo', modifiedOn: now, modifiedBy: 'seller', attributes: { kind: 'unpaid', order: 'order', stage: 'sales', reason: 'Fake reason' } }

test('notifies the active designer and creates a Monday follow-up with no stage changes', async () => {
  const result: any[] = await OnOrder([action as any], fixture(true))
  expect(result.find(({ cls }) => cls === departments.class.Order).operations).toEqual({
    $unset: { paidOn: true, paidBy: true, paidAmount: true, paidNote: true }
  })
  expect(result.find(({ cls }) => cls === notification.class.CommonInboxNotification).attributes).toMatchObject({ user: 'designer' })
  expect(result.find(({ cls }) => cls === 'time:class:ToDo').attributes).toMatchObject({
    user: 'designer-person', dueDate: Date.parse('2026-11-30T23:59:59.999+08:00')
  })
  expect(result.find(({ cls }) => cls === departments.class.OrderAction).attributes).toMatchObject({ kind: 'paymentContinues', stage: 'design' })
})

test('only clears payment when the next stage has not started', async () => {
  expect(await OnOrder([action as any], fixture(false))).toHaveLength(1)
})
