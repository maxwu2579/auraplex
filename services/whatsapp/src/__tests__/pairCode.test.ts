// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import { WahaClient } from '../waha'
import type { Config } from '../config'

it('requests an eight-character pairing code with a dedicated control-only key', async () => {
  const calls: Array<{ path: string, body: any, key?: string }> = []
  const send = (async (url: URL, options: RequestInit) => {
    calls.push({
      path: url.pathname,
      body: JSON.parse(String(options.body)),
      key: (options.headers as Record<string, string>)['X-Api-Key']
    })
    return Response.json(
      url.pathname === '/api/keys' ? { id: 'fake-key-ref', key: 'test-scoped' } : { code: 'ABCD-1234' }
    )
  }) as typeof fetch
  const cfg = { wahaUrl: 'http://127.0.0.1', wahaApiKey: 'fake-admin' } as Config
  const scoped = await new WahaClient(cfg, send).createSessionKey('test-session', true)
  await expect(
    new WahaClient({ ...cfg, wahaApiKey: scoped.key }, send).pairCode('test-session', '15550100001')
  ).resolves.toBe('ABCD1234')
  expect(calls[0].body.actions).toEqual({
    read: false,
    send: false,
    control: true,
    setting: false,
    app: false,
    delete: false
  })
  expect(calls[1]).toMatchObject({
    path: '/api/test-session/auth/request-code',
    key: 'test-scoped',
    body: { phoneNumber: '15550100001' }
  })
})
