// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { getClient } from '@hcengineering/account-client'
import { systemAccountUuid, type WorkspaceUuid } from '@hcengineering/core'
import { decodeToken } from '@hcengineering/server-token'
import { canDownloadApplicationAttachment } from './applicationAttachment'

jest.mock('@hcengineering/account-client', () => ({ getClient: jest.fn() }))
jest.mock('@hcengineering/server-token', () => ({ generateToken: () => 'fake-service', decodeToken: jest.fn() }))

const url = 'http://fake.test'
let workspace: WorkspaceUuid
let count = 0
let select: jest.Mock
let request: jest.Mock
const answer = (value: unknown, ok = true): any => ({ ok, status: ok ? 200 : 500, json: async () => value })
const check = async (file: string, token?: string): Promise<any> =>
  await canDownloadApplicationAttachment(url, workspace, file, token)

beforeEach(() => {
  workspace = `fake-workspace-${++count}` as WorkspaceUuid
  select = jest.fn(async () => ({ endpoint: 'ws://transactor.test' }))
  ;(getClient as jest.Mock).mockReturnValue({ selectWorkspace: select })
  ;(decodeToken as jest.Mock).mockReturnValue({ account: 'fake-person', workspace })
  request = jest.fn()
  globalThis.fetch = request as any
})

test('attachment access checks every protected parent with the caller identity', async () => {
  request.mockResolvedValueOnce(answer({}))
  await expect(check('ordinary')).resolves.toEqual({ allowed: true, restricted: false })
  expect(request).toHaveBeenCalledTimes(1)

  const parents = answer({ private: ['card-a', 'card-b'] })
  request.mockResolvedValueOnce(parents)
  await expect(check('private')).resolves.toEqual({ allowed: false, restricted: true })
  request.mockResolvedValueOnce(parents).mockResolvedValueOnce(answer([{ _id: 'card-a' }]))
  await expect(check('private', 'fake-caller')).resolves.toEqual({ allowed: false, restricted: true })
  request
    .mockResolvedValueOnce(parents)
    .mockResolvedValueOnce(answer({ dataType: 'TotalArray', value: [{ _id: 'card-a' }, { _id: 'card-b' }] }))
  await expect(check('private', 'fake-caller')).resolves.toEqual({ allowed: true, restricted: true })
  const [address, options] = request.mock.calls.at(-1)
  expect(address).toBe(`http://transactor.test/api/v1/find-all/${workspace}`)
  expect(options.headers.Authorization).toBe('Bearer fake-caller')
  ;(decodeToken as jest.Mock).mockReturnValue({ account: 'fake-person', workspace: 'another' })
  request.mockResolvedValueOnce(parents)
  await expect(check('private', 'fake-caller')).resolves.toEqual({ allowed: false, restricted: true })
})

test('pictures of one page share one question, and the next page asks again', async () => {
  request.mockImplementation(async () => answer({ b: ['card'] }))
  const [a, b] = await Promise.all([check('a'), check('b')])
  expect(a).toEqual({ allowed: true, restricted: false })
  expect(b).toEqual({ allowed: false, restricted: true })
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ files: ['a', 'b'] })
  await check('a')
  expect(request).toHaveBeenCalledTimes(2)
  expect(select).toHaveBeenCalledTimes(1)
})

test('an empty name is refused without spoiling the pictures asked for with it', async () => {
  request.mockImplementation(async () => answer({}))
  const [empty, good] = await Promise.all([check(''), check('a')])
  expect(empty).toEqual({ allowed: false, restricted: true })
  expect(good).toEqual({ allowed: true, restricted: false })
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ files: ['a'] })
})

test('a failed check never opens a file', async () => {
  request.mockResolvedValue(answer({}, false))
  await expect(check('a')).rejects.toThrow('500')
  expect(request).toHaveBeenCalledTimes(2)
  request.mockResolvedValue(answer([]))
  await expect(check('a')).rejects.toThrow('unexpected')
  request.mockRejectedValueOnce(new Error('restarted')).mockResolvedValueOnce(answer({}))
  await expect(check('a')).resolves.toEqual({ allowed: true, restricted: false })
})

test('only the front gateway skips the second check', async () => {
  const token = (value: object): void => {
    ;(decodeToken as jest.Mock).mockReturnValue(value)
  }
  token({ account: systemAccountUuid, extra: { service: 'front' } })
  await expect(check('private', 't')).resolves.toEqual({ allowed: true, restricted: true })
  expect(request).not.toHaveBeenCalled()
  request.mockImplementation(async () => answer({ private: ['card'] }))
  for (const it of [
    { account: systemAccountUuid, extra: { service: 'preview' } },
    { account: systemAccountUuid },
    { account: 'fake-person', extra: { service: 'front' } }
  ]) {
    token(it)
    await expect(check('private', 't')).resolves.toEqual({ allowed: false, restricted: true })
  }
})

test('reserved problem files require the workspace caller and the problem permission check', async () => {
  const file = 'problem-file-fixture'
  await expect(check(file)).resolves.toEqual({ allowed: false, restricted: true })
  expect(request).not.toHaveBeenCalled()
  request.mockResolvedValueOnce(answer({ allowed: true })).mockResolvedValueOnce(answer({ error: 'denied' }))
  await expect(check(file, 'fake-caller')).resolves.toEqual({ allowed: true, restricted: true })
  await expect(check(file, 'fake-caller')).resolves.toEqual({ allowed: false, restricted: true })
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ op: 'fileAccess', file })
})
