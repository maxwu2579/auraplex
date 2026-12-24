// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import express from 'express'
import { once } from 'node:events'
import { AccountRole, type WorkspaceUuid } from '@hcengineering/core'
import { registerWahaAdmin } from '../wahaAdmin'
import { applyProfile, profileTemplate } from '../wahaProfile'
import { sessionName, type WahaClient } from '../waha'
import type { Config } from '../config'
import type { ConnectionStore } from '../integrations'

it('rejects non-owners, returns only this workspace, and stops only a scoped session', async () => {
  const workspace = 'test-demo-workspace' as WorkspaceUuid
  const socialId = 'demo-owner'
  const session = sessionName(workspace, socialId)
  const own = {
    workspaceUuid: workspace,
    socialId,
    data: { wahaSession: session, wahaStatus: 'WORKING', wahaPhone: '15550100001' }
  }
  const foreign = {
    ...own,
    workspaceUuid: 'other-workspace',
    data: { ...own.data, wahaSession: sessionName('other-workspace', socialId), wahaPhone: '15550100002' }
  }
  const updateWaha = jest.fn(async () => {})
  const store = { list: async () => [own, foreign], get: async () => own, updateWaha } as unknown as ConnectionStore
  const moves: Array<{ path: string, key: string | null }> = []
  const provider: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname
    if (path === '/api/server/version') {
      return Response.json({ engine: 'MOCK', version: 'mock', environment: 'test-only' })
    }
    if (path === '/health') return Response.json({ status: 'ok' })
    if (path === '/api/server/status') return Response.json({ uptime: 100 })
    if (path === '/api/keys') return Response.json({ id: 'test-key-id', key: 'session-only' })
    if (path.endsWith('/stop')) {
      moves.push({ path, key: new Headers(init?.headers).get('X-Api-Key') })
      return Response.json({ status: 'STOPPED' })
    }
    return new Response(null, { status: 200 })
  }
  const app = express()
  app.use(express.json())
  app.use((req, res, next) => {
    res.locals.role = req.get('X-Test-Owner') === '1' ? AccountRole.Owner : AccountRole.User
    res.locals.workspace = workspace
    next()
  })
  const audit = jest.fn(async () => {})
  registerWahaAdmin({
    app,
    store,
    request: provider,
    employeeName: async () => 'Fake employee',
    audit,
    workspaceConfig: async () => ({ wahaUrl: 'https://example.test', wahaApiKey: 'test-only' }) as Config
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (address == null || typeof address === 'string') throw new Error('Missing test server')
    const send = async (path: string, owner: boolean, body?: object): Promise<Response> =>
      await fetch('http://127.0.0.1:' + address.port + '/api/' + path, {
        method: body != null ? 'POST' : 'GET',
        headers: { 'X-Test-Owner': owner ? '1' : '0', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
    expect((await send('waha-service-status', false)).status).toBe(403)
    expect((await send('waha-sessions-bulk', false, { action: 'stop', count: 1 })).status).toBe(403)
    const status = await (await send('waha-service-status', true)).json()
    expect(status).toMatchObject({ healthy: true, sessions: [{ phone: '•••• 0001', status: 'WORKING' }] })
    expect(JSON.stringify(status)).not.toContain('test-only')
    expect((await send('waha-sessions-bulk', true, { action: 'stop', count: 2 })).status).toBe(409)
    expect((await send('waha-sessions-bulk', true, { action: 'stop', count: 1 })).status).toBe(200)
    const job = await (await send('waha-sessions-bulk', true)).json()
    expect(job).toMatchObject({ count: 1, job: { done: true, results: [{ phone: '•••• 0001', outcome: 'ok' }] } })
    expect(moves).toEqual([{ path: '/api/sessions/' + session + '/stop', key: 'session-only' }])
    expect(updateWaha).toHaveBeenCalledWith(session, 'STOPPED')
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

it('validates a company template and expands employee placeholders literally', async () => {
  expect(() =>
    profileTemplate({ name: 'Demo', about: 'Info', picture: { mimetype: 'image/png', data: 'aW52YWxpZA==' } })
  ).toThrow()
  const template = profileTemplate({ name: 'Demo - {员工名}', about: 'Info', picture: 'remove' })
  const feature = jest.fn(async () => ({}))
  await applyProfile({ feature } as unknown as WahaClient, 'fake', template, 'Test $&')
  expect(feature.mock.calls).toEqual([
    ['/api/fake/profile/name', 'PUT', { name: 'Demo - Test $&' }, true],
    ['/api/fake/profile/status', 'PUT', { status: 'Info' }, true],
    ['/api/fake/profile/picture', 'DELETE', undefined, true]
  ])
})
