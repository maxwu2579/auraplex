// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { randomUUID } from 'crypto'
import {
  AccountRole,
  type AccountUuid,
  type MeasureContext,
  type PersonId,
  type WorkspaceUuid,
  readOnlyGuestAccountUuid,
  SocialIdType
} from '@hcengineering/core'
import platform, { getMetadata } from '@hcengineering/platform'
import { decodeTokenVerbose } from '@hcengineering/server-token'
import { accountPlugin } from '../plugin'
import { type AccountDB, type JoinRequest } from '../types'
import { createWorkspace, getMethods, signUp } from '../operations'
import * as utils from '../utils'

jest.mock('@hcengineering/platform', () => ({
  __esModule: true,
  ...jest.requireActual('@hcengineering/platform'),
  getMetadata: jest.fn()
}))
jest.mock('@hcengineering/server-token', () => ({
  ...jest.requireActual('@hcengineering/server-token'),
  decodeTokenVerbose: jest.fn(),
  generateToken: jest.fn(() => 'session')
}))

const ctx = { info: jest.fn(), error: jest.fn(), warn: jest.fn() } as unknown as MeasureContext
const applicant = randomUUID() as AccountUuid
const owner = randomUUID() as AccountUuid
const target = randomUUID() as WorkspaceUuid
const other = randomUUID() as WorkspaceUuid
const methods = getMethods()
const email = { type: SocialIdType.EMAIL, value: 'fake@example.invalid', personUuid: applicant, verifiedOn: 1 }
let enabled = true
let mail = false
let row: JoinRequest | undefined
let db: AccountDB
const roles = new Map<AccountUuid, AccountRole>()

function session (account = applicant, workspace?: WorkspaceUuid, extra?: Record<string, string>): void {
  ;(decodeTokenVerbose as jest.Mock).mockReturnValue({ account, workspace, extra })
}

async function call (
  method: keyof typeof methods,
  params: Record<string, unknown> = {},
  token = 'session'
): Promise<any> {
  const handler = methods[method]
  if (handler == null) throw new Error('Missing RPC')
  const response = await handler(ctx, db, null, { params }, token)
  if (response.error != null) throw response.error
  return response.result
}

beforeEach(() => {
  jest.restoreAllMocks()
  jest.clearAllMocks()
  session()
  enabled = true
  mail = false
  roles.clear()
  roles.set(owner, AccountRole.Owner)
  row = undefined
  ;(getMetadata as jest.Mock).mockImplementation((key) => {
    if (key === accountPlugin.metadata.JoinRequestWorkspace) return enabled ? target : undefined
    if (key === accountPlugin.metadata.MAIL_URL) return mail ? 'configured' : undefined
  })
  db = {
    workspace: {
      findOne: jest.fn(async ({ uuid }) => (uuid === target ? { uuid, name: 'Company', url: 'private-url' } : null)),
      find: jest.fn(async () => [])
    },
    account: {
      findOne: jest.fn(async ({ uuid }) => ({ uuid })),
      find: jest.fn(async ({ uuid }) => uuid.$in.map((it: string) => ({ uuid: it })))
    },
    getWorkspaceMembers: jest.fn(async () => [...roles].map(([person, role]) => ({ person, role }))),
    socialId: { find: jest.fn(async () => [email]) },
    person: {
      findOne: jest.fn(async ({ uuid }) => ({ uuid, firstName: 'Sample', lastName: 'Person' })),
      find: jest.fn(async ({ uuid }) =>
        uuid.$in.map((it: string) => ({ uuid: it, firstName: 'Sample', lastName: 'Person' }))
      )
    },
    getWorkspaceRole: jest.fn(async (uuid, workspace) => (workspace === target ? (roles.get(uuid) ?? null) : null)),
    assignWorkspace: jest.fn(async (id, workspace, role) => {
      roles.set(id, role)
    }),
    joinRequest: {
      findOne: jest.fn(async () => row),
      find: jest.fn(async () => (row?.status === 'pending' ? [row] : []))
    },
    submitJoinRequest: jest.fn(async (request) => {
      row = request
    }),
    decideJoinRequest: jest.fn(async (id, workspace, actor, status, role) => {
      if (row == null || row.accountUuid !== id || row.workspaceUuid !== workspace || row.status !== 'pending') {
        return false
      }
      row = { ...row, decidedBy: actor, decidedOn: Date.now(), status }
      if (role != null && !roles.has(id)) await db.assignWorkspace(id, workspace, role)
      return true
    })
  } as unknown as AccountDB
  jest.spyOn(utils, 'createWorkspaceRecord').mockResolvedValue({ workspaceUuid: other, workspaceUrl: 'new' })
  jest.spyOn(utils, 'getEndpoint').mockReturnValue('local')
})

afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

const create = async (): Promise<unknown> => await createWorkspace(ctx, db, null, 'session', { workspaceName: 'Test' })

test('off leaves registration and creation intact, missing workspace is also off', async () => {
  enabled = false
  jest.spyOn(utils, 'signUpByEmail').mockResolvedValue({ account: applicant, socialId: 'id' as PersonId })
  jest.spyOn(utils, 'confirmEmail').mockResolvedValue('id' as PersonId)
  jest.spyOn(utils, 'confirmHulyIds').mockResolvedValue(undefined)
  jest.spyOn(utils, 'setTimezone').mockResolvedValue(undefined)
  await expect(
    signUp(ctx, db, null, '', {
      firstName: 'Sample',
      email: email.value,
      password: randomUUID()
    })
  ).resolves.toMatchObject({ account: applicant })
  await expect(call('getJoinRequestStatus')).resolves.toEqual({ enabled: false })
  session(applicant, undefined, { linkId: 'link', guest: 'true' })
  await expect(call('getJoinRequestStatus')).resolves.toEqual({ enabled: false })
  session()
  await expect(create()).resolves.toMatchObject({ workspace: other })
  enabled = true
  ;(db.workspace.findOne as jest.Mock).mockResolvedValue(null)
  await expect(call('getJoinRequestStatus')).resolves.toEqual({ enabled: false })
  await expect(call('requestJoin')).rejects.toMatchObject({ code: platform.status.Forbidden })
  expect(db.submitJoinRequest).not.toHaveBeenCalled()
})

test('only server target, idempotent submissions and no identifiers or URL in status', async () => {
  await call('requestJoin', { workspaceUuid: other, accountUuid: owner })
  await call('requestJoin')
  expect(row).toMatchObject({ workspaceUuid: target, accountUuid: applicant })
  expect(db.submitJoinRequest).toHaveBeenCalledTimes(1)
  await expect(call('getJoinRequestStatus', { accountUuid: owner })).resolves.toEqual({
    enabled: true,
    status: 'pending'
  })
  session(owner, target)
  expect(await call('listJoinRequests')).toEqual([
    {
      accountUuid: applicant,
      name: 'Sample Person',
      email: email.value,
      createdOn: row?.createdOn,
      verified: false
    }
  ])
  mail = true
  expect((await call('listJoinRequests'))[0].verified).toBe(true)
})

const approval = { accountUuid: applicant, role: AccountRole.User }
test.each(['listJoinRequests', 'approveJoinRequest', 'rejectJoinRequest'] as const)(
  '%s checks current role, token and workspace',
  async (method) => {
    await call('requestJoin')
    session(owner, target)
    await expect(call(method, approval, '')).rejects.toMatchObject({ code: platform.status.Forbidden })
    session(owner, other)
    await expect(call(method, approval)).rejects.toMatchObject({ code: platform.status.Forbidden })
    for (const role of [AccountRole.Maintainer, AccountRole.User, AccountRole.Guest]) {
      roles.set(owner, role)
      session(owner, target, { admin: 'true' })
      await expect(call(method, approval)).rejects.toMatchObject({ code: platform.status.Forbidden })
    }
    expect(row?.status).toBe('pending')
  }
)

test.each([
  'getJoinRequestStatus',
  'requestJoin',
  'listJoinRequests',
  'approveJoinRequest',
  'rejectJoinRequest'
] as const)('%s rejects restricted credentials', async (method) => {
  for (const key of ['apiTokenId', 'readonly', 'guest', 'restoreEmail', 'service', 'tfaAccount']) {
    session(owner, target, { [key]: 'true' })
    await expect(call(method, approval)).rejects.toMatchObject({ code: platform.status.Forbidden })
  }
  for (const id of [readOnlyGuestAccountUuid, utils.GUEST_ACCOUNT as AccountUuid]) {
    session(id, target)
    await expect(call(method, approval)).rejects.toMatchObject({ code: platform.status.Forbidden })
  }
})

test('cannot grant owner, two concurrent approvals produce one membership', async () => {
  await call('requestJoin')
  session(owner, target)
  await expect(call('approveJoinRequest', { ...approval, role: AccountRole.Owner })).rejects.toMatchObject({
    code: platform.status.Forbidden
  })
  const results = await Promise.allSettled([call('approveJoinRequest', approval), call('approveJoinRequest', approval)])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(db.assignWorkspace).toHaveBeenCalledTimes(1)
  expect(roles.get(applicant)).toBe(AccountRole.User)
  session()
  await expect(call('getJoinRequestStatus')).resolves.toEqual({
    enabled: true,
    status: 'approved',
    workspaceName: 'Company',
    canCreate: false,
    canManage: false
  })
  // An owner manages requests and staff only while the company workspace is open.
  for (const [workspace, canManage] of [
    [target, true],
    [other, false]
  ] as const) {
    session(owner, workspace)
    expect(await call('getJoinRequestStatus')).toMatchObject({ canCreate: true, canManage })
  }
})

test('many requests need a fixed number of reads', async () => {
  const rows = Array.from({ length: 80 }, (_, i) => ({
    accountUuid: randomUUID(),
    workspaceUuid: target,
    status: 'pending',
    createdOn: i
  }))
  ;(db.joinRequest.find as jest.Mock).mockResolvedValue(rows)
  ;(db.socialId.find as jest.Mock).mockResolvedValue(rows.map((it) => ({ ...email, personUuid: it.accountUuid })))
  session(owner, target)
  const list = await call('listJoinRequests')
  expect(list.map((it: any) => it.accountUuid)).toEqual(rows.map((it) => it.accountUuid))
  expect(db.joinRequest.find).toHaveBeenCalledWith(expect.anything(), { createdOn: 'ascending' }, 100)
  for (const read of [db.account.find, db.person.find, db.socialId.find, db.getWorkspaceMembers]) {
    expect(read).toHaveBeenCalledTimes(1)
  }
  expect(db.getWorkspaceRole).toHaveBeenCalledTimes(1)
})

test('a declined applicant can reapply only after 24 hours', async () => {
  jest.useFakeTimers().setSystemTime(1000)
  await call('requestJoin')
  session(owner, target)
  await call('rejectJoinRequest', approval)
  session()
  jest.advanceTimersByTime(86400000 - 1)
  await expect(call('requestJoin')).rejects.toMatchObject({ code: platform.status.Forbidden })
  jest.advanceTimersByTime(1)
  await call('requestJoin')
  expect(row).toMatchObject({ status: 'pending', createdOn: 86401000 })
})

test('joining by invite resolves the request without changing a stronger role', async () => {
  await call('requestJoin')
  roles.set(applicant, AccountRole.Owner)
  session(owner, target)
  await expect(call('listJoinRequests')).resolves.toEqual([])
  expect(row?.status).toBe('approved')
  expect(db.assignWorkspace).not.toHaveBeenCalled()
  expect(roles.get(applicant)).toBe(AccountRole.Owner)
})

test('unconfirmed, disabled and missing accounts cannot be added', async () => {
  ;(db.socialId.find as jest.Mock).mockResolvedValueOnce([{ ...email, verifiedOn: undefined }])
  await expect(call('requestJoin')).rejects.toMatchObject({ code: platform.status.Forbidden })
  await call('requestJoin')
  session(owner, target)
  for (const user of [null, { disabled: true }, { active: false }, { isDeleted: true }]) {
    ;(db.account.findOne as jest.Mock).mockResolvedValue(user)
    ;(db.account.find as jest.Mock).mockResolvedValue(user === null ? [] : [{ uuid: applicant, ...user }])
    await expect(call('listJoinRequests')).resolves.toEqual([])
    await expect(call('approveJoinRequest', approval)).rejects.toMatchObject({ code: platform.status.Forbidden })
  }
})

test('creation is enforced at the server, preserving admin and tool access', async () => {
  await expect(create()).rejects.toMatchObject({ status: { code: platform.status.Forbidden } })
  session(owner)
  await expect(create()).resolves.toMatchObject({ workspace: other })
  session(applicant, undefined, { admin: 'true' })
  await expect(create()).resolves.toMatchObject({ workspace: other })
  session(applicant, undefined, { service: 'tool' })
  await expect(create()).resolves.toMatchObject({ workspace: other })
})

test('a maintainer can be granted, subsequent decisions conflict', async () => {
  await call('requestJoin')
  session(owner, target)
  await call('approveJoinRequest', { ...approval, role: AccountRole.Maintainer })
  expect(roles.get(applicant)).toBe(AccountRole.Maintainer)
  await expect(call('rejectJoinRequest', approval)).rejects.toMatchObject({
    params: { reason: 'JoinRequestAlreadyDecided' }
  })
  expect(row?.status).toBe('approved')
})

test('an existing member cannot submit a request', async () => {
  roles.set(applicant, AccountRole.User)
  await expect(call('requestJoin')).rejects.toMatchObject({ code: platform.status.Forbidden })
  expect(row).toBeUndefined()
})
