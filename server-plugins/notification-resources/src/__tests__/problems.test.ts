// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { AccountRole, type Ref, type TxCreateDoc } from '@hcengineering/core'
import contact from '@hcengineering/contact'
import departments, { type Problem } from '@hcengineering/departments'
import notification, { type CommonInboxNotification } from '@hcengineering/notification'
import type { TriggerControl } from '@hcengineering/server-core'
import { OnProblem } from '../index'

jest.mock('@hcengineering/account-client', () => ({
  getClient: () => ({ getWorkspaceMembers: async () => [{ person: 'fixture-owner', role: AccountRole.Owner }] })
}))
jest.mock('@hcengineering/server-token', () => ({ generateToken: () => 'fake-test-token' }))
jest.mock('@hcengineering/server-contact', () => ({
  getPersonSpaces: async () =>
    ['fixture-owner', 'fixture-cc'].map((id) => ({ _id: id + '-space', person: id + '-person' })),
  getAccountBySocialId: jest.fn(),
  getEmployeesBySocialIds: jest.fn()
}))

test('writes one private inbox notice per recipient and labels the supervisor FYI', async () => {
  const problemId = 'fixture-problem' as Ref<Problem>
  const people = ['fixture-owner', 'fixture-cc']
  const control = {
    workspace: { uuid: 'fixture-workspace' },
    ctx: {},
    txes: [],
    cache: new Map(),
    contextCache: new Map(),
    removedMap: new Map(),
    findAll: async (_ctx: unknown, cls: string, query: { personUuid?: { $in?: string[] } }) => {
      if (cls === contact.class.Person) return [{ name: 'Reporter,Fixture' }]
      if (cls === contact.mixin.Employee) {
        return (query.personUuid?.$in ?? []).map((user) => ({
          _id: user + '-person',
          active: true,
          personUuid: user,
          role: AccountRole.User
        }))
      }
      if (cls === notification.class.DocNotifyContext) {
        return people.map((user) => ({
          _id: user + '-context',
          user,
          objectId: problemId
        }))
      }
      return []
    },
    txFactory: {
      createTxCreateDoc: (objectClass: string, objectSpace: string, attributes: unknown) => ({
        objectClass,
        objectSpace,
        attributes
      }),
      createTxUpdateDoc: () => ({})
    }
  } as unknown as TriggerControl
  const action = {
    _class: core.class.TxCreateDoc,
    objectClass: departments.class.Problem,
    objectId: problemId,
    objectSpace: core.space.Workspace,
    modifiedBy: 'fixture-reporter',
    modifiedOn: 1,
    attributes: {
      number: 'PRB-0001',
      reporter: 'fixture-reporter',
      description: 'Fixture: wrong drawing',
      source: { title: 'Fixture job' },
      history: [
        { kind: 'report', departmentName: 'FIXTURE DESIGN', recipients: [], informed: people, notifyOwners: true }
      ]
    }
  } as unknown as TxCreateDoc<Problem>
  const notices = ((await OnProblem([action], control)) as Array<TxCreateDoc<CommonInboxNotification>>).filter(
    (tx) => tx.objectClass === notification.class.CommonInboxNotification
  )
  expect(notices).toMatchObject([
    {
      objectSpace: 'fixture-owner-space',
      attributes: { user: 'fixture-owner', header: departments.string.ProblemNotice, objectId: problemId }
    },
    {
      objectSpace: 'fixture-cc-space',
      attributes: { user: 'fixture-cc', header: departments.string.ProblemInformed, objectId: problemId }
    }
  ])
  expect(notices[0].attributes.messageHtml).toContain('Fixture: wrong drawing')
})
