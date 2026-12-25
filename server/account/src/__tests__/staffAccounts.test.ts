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
const steps: string[] = []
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
    person: {
      findOne: jest.fn(async ({ uuid }) => ({ uuid, firstName: '小李', lastName: '' })),
      insertOne: jest.fn(async () => 'new')
    },
    account: { findOne: jest.fn(async ({ uuid }) => ({ uuid })) },
    deleteAccount: jest.fn(),
    socialId: {
      find: jest.fn(async ({ personUuid }) => ids.filter((it) => it.personUuid === personUuid)),
      findOne: jest.fn(async ({ _id, value }) =>
        _id !== undefined ? { _id, value: 'xiaoli' } : (ids.find((it) => it.value === value) ?? null)
      ),
      insertOne: jest.fn(async () => {
        steps.push('name')
        return 's'
      })
    },
    getWorkspaceRole: jest.fn(async (uuid, workspace) => (workspace === 'company' ? (roles.get(uuid) ?? null) : null)),
    assignWorkspace: jest.fn(async () => {
      steps.push('workspace')
    })
  }
  steps.length = 0
  jest.spyOn(utils, 'createAccount').mockResolvedValue('huly' as any)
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
  expect(db.person.insertOne).not.toHaveBeenCalled()
  as('owner')
  expect(await call('createStaffAccount', values)).toMatchObject({ role: AccountRole.User })
  expect(utils.setPassword).toHaveBeenCalledWith(ctx, db, null, 'new', 'first-pass')
  expect(db.socialId.insertOne).toHaveBeenCalledWith(
    expect.objectContaining({ type: SocialIdType.EMAIL, value: 'xiaoli', personUuid: 'new' })
  )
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
  expect(db.person.insertOne).not.toHaveBeenCalled()
})

test('the name is taken last, so it stays free when a step fails', async () => {
  await call('createStaffAccount', values)
  expect(steps).toEqual(['workspace', 'name'])
  steps.length = 0
  db.assignWorkspace.mockRejectedValueOnce(new Error('database away'))
  await expect(call('createStaffAccount', values)).rejects.toThrow()
  expect(steps).toEqual([])
  expect(db.deleteAccount).toHaveBeenCalledWith('new')
  db.person.insertOne.mockClear()
  await expect(call('createStaffAccount', { ...values, loginName: 'staff' })).rejects.toThrow(
    platform.status.AccountAlreadyExists
  )
  expect(db.person.insertOne).not.toHaveBeenCalled()
})

describe('sign-in names without an email', () => {
  const minute = 60 * 1000
  const signIn = async (email: string, password = 'wrong'): Promise<string> => {
    const response = await methods.login?.(ctx, db, null, { params: { email, password } } as any, '')
    return String(response?.error?.code ?? 'ok')
  }

  test('the lock ends by itself and looks like an unknown name', async () => {
    const account: any = { uuid: 'staff', failedLoginAttempts: 5, lastFailedLoginOn: Date.now() - 14 * minute }
    db.account.findOne.mockImplementation(async () => ({ ...account }))
    jest.spyOn(utils, 'recordFailedLoginAttempt').mockResolvedValue()
    const check = jest.spyOn(utils, 'verifyPassword').mockReturnValue(true)
    expect(await signIn('staff', 'right')).toBe(platform.status.AccountNotFound)
    expect(await signIn('nobody')).toBe(platform.status.AccountNotFound)
    expect(check).not.toHaveBeenCalled()
    // An email account still says that it is locked: a code from the email opens it.
    expect(await signIn('a@example.com')).toBe(platform.status.PasswordLoginLocked)
    account.lastFailedLoginOn = Date.now() - 16 * minute
    expect(await signIn('staff', 'right')).toBe('ok')
    expect(utils.resetFailedLoginAttempts).toHaveBeenCalledWith(db, 'staff')
  })

  test('no code, reset link or confirmation is mailed to them', async () => {
    ;(getMetadata as jest.Mock).mockImplementation((key) =>
      key === accountPlugin.metadata.MAIL_URL ? 'http://mail.test' : undefined
    )
    const fetch = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no mail expected'))
    db.otp = { find: jest.fn(async () => []), findOne: jest.fn(async () => null), insertOne: jest.fn() }
    const params = { email: 'staff', password: 'first-pass', firstName: 'A', lastName: 'B' }
    for (const method of ['loginOtp', 'requestPasswordReset', 'signUpOtp', 'signUp', 'addEmailSocialId'] as const) {
      const response = await methods[method]?.(ctx, db, null, { params }, 'session')
      expect(response?.error).toBeDefined()
    }
    expect(fetch).not.toHaveBeenCalled()
    expect(db.socialId.insertOne).not.toHaveBeenCalled()
  })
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
