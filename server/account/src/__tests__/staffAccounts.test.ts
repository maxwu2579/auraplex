// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { AccountRole, SocialIdType, type MeasureContext } from '@hcengineering/core'
import platform, { getMetadata } from '@hcengineering/platform'
import { decodeTokenVerbose } from '@hcengineering/server-token'
import { getMethods } from '../operations'
import { accountPlugin } from '../plugin'
import * as utils from '../utils'

jest.mock('@hcengineering/platform', () => ({
  __esModule: true,
  ...jest.requireActual('@hcengineering/platform'),
  getMetadata: jest.fn()
}))
jest.mock('@hcengineering/server-token', () => ({
  ...jest.requireActual('@hcengineering/server-token'),
  decodeTokenVerbose: jest.fn()
}))

const ctx = { info: jest.fn(), error: jest.fn(), warn: jest.fn() } as unknown as MeasureContext
const methods = getMethods()
const values = { loginName: ' XiaoLi ', password: 'first-pass', name: '小李', role: AccountRole.User }
const roles = new Map<string, AccountRole>()
let ids: any[] = []
let db: any

async function call (method: 'createStaffAccount' | 'resetStaffPassword', params: any): Promise<any> {
  const response = await methods[method]?.(ctx, db, null, { params }, 'session')
  if (response?.error != null) throw new Error(response.error.code)
  return response?.result
}
const as = (account: string, extra?: any, workspace = 'company'): void => {
  ;(decodeTokenVerbose as jest.Mock).mockReturnValue({ account, workspace, extra })
}

beforeEach(() => {
  jest.restoreAllMocks()
  jest.clearAllMocks()
  ;(getMetadata as jest.Mock).mockImplementation((key) =>
    key === accountPlugin.metadata.JoinRequestWorkspace ? 'company' : undefined
  )
  roles.clear()
  roles
    .set('owner', AccountRole.Owner)
    .set('boss', AccountRole.Maintainer)
    .set('staff', AccountRole.User)
    .set('mailer', AccountRole.User)
  ids = [
    { _id: '1', type: SocialIdType.EMAIL, value: 'staff', personUuid: 'staff' },
    { _id: '2', type: SocialIdType.EMAIL, value: 'a@example.com', personUuid: 'mailer' }
  ]
  db = {
    workspace: { findOne: jest.fn(async ({ uuid }) => ({ uuid })) },
    person: { findOne: jest.fn(async ({ uuid }) => ({ uuid, firstName: '小李', lastName: '' })) },
    socialId: {
      find: jest.fn(async ({ personUuid }) => ids.filter((it) => it.personUuid === personUuid)),
      findOne: jest.fn(async ({ _id }) => ({ _id, value: 'xiaoli' }))
    },
    getWorkspaceRole: jest.fn(async (uuid, workspace) => (workspace === 'company' ? (roles.get(uuid) ?? null) : null)),
    assignWorkspace: jest.fn()
  }
  jest.spyOn(utils, 'signUpByEmail').mockResolvedValue({ account: 'new' as any, socialId: 's' as any })
  jest.spyOn(utils, 'setPassword').mockResolvedValue()
  jest.spyOn(utils, 'resetFailedLoginAttempts').mockResolvedValue()
  as('owner')
})

test('only a super admin of the company workspace opens accounts', async () => {
  for (const [who, extra, workspace] of [
    ['boss'],
    ['staff'],
    ['owner', { service: 'x' }],
    ['owner', undefined, 'other']
  ] as any) {
    as(who, extra, workspace)
    await expect(call('createStaffAccount', values)).rejects.toThrow(platform.status.Forbidden)
  }
  expect(utils.signUpByEmail).not.toHaveBeenCalled()
  as('owner')
  expect(await call('createStaffAccount', values)).toMatchObject({ role: AccountRole.User })
  expect(utils.signUpByEmail).toHaveBeenCalledWith(ctx, db, null, 'xiaoli', 'first-pass', '小李', '', true)
  expect(db.assignWorkspace).toHaveBeenCalledWith('new', 'company', AccountRole.User)
  // The password never reaches the log.
  expect(JSON.stringify((ctx.info as jest.Mock).mock.calls)).not.toContain('first-pass')
})

test('emails, short passwords, empty names and super admin rights are refused', async () => {
  for (const bad of [
    { loginName: 'a@example.com' },
    { loginName: 'ab' },
    { password: 'short' },
    { name: ' ' },
    { role: AccountRole.Owner }
  ]) {
    await expect(call('createStaffAccount', { ...values, ...bad })).rejects.toThrow()
  }
  expect(utils.signUpByEmail).not.toHaveBeenCalled()
})

test('a password is reset only for staff accounts of this company', async () => {
  for (const accountUuid of ['mailer', 'owner', 'stranger']) {
    await expect(call('resetStaffPassword', { accountUuid, password: 'second-pass' })).rejects.toThrow(
      platform.status.Forbidden
    )
  }
  expect(utils.setPassword).not.toHaveBeenCalled()
  await call('resetStaffPassword', { accountUuid: 'staff', password: 'second-pass' })
  expect(utils.setPassword).toHaveBeenCalledWith(ctx, db, null, 'staff', 'second-pass')
  expect(utils.resetFailedLoginAttempts).toHaveBeenCalledWith(db, 'staff')
})
