// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import express from 'express'
import { once } from 'node:events'
import { manageGroup } from '../wahaGroups'
import { editableLabels, manageLabels } from '../wahaLabels'
import { denied, Pacing, supports, phoneNumber } from '../wahaFeatures'
import { registerWahaWorkspace } from '../wahaWorkspace'
import type { WahaClient } from '../waha'
import type { ConnectionStore } from '../integrations'

it('uses documented engine differences and rejects unknown engines', () => {
  expect(supports('WEBJS', 'event')).toBe(false)
  expect(supports('GOWS', 'event')).toBe(true)
  expect(supports('GOWS', 'archive')).toBe(false)
  expect(supports('WPP', 'pin')).toBe(false)
  expect(supports('NOWEB', 'about')).toBe(false)
  expect(supports('UNKNOWN', 'seen')).toBe(false)
  expect(phoneNumber('+65 1234 5678')).toBe('6512345678')
  expect(() => phoneNumber('+65 12Alice')).toThrow()
})

it('enforces workspace lookup pacing before contacting the provider', () => {
  const rate = new Pacing()
  rate.reserve('workspace', 1000, 5000)
  expect(() => {
    rate.reserve('workspace', 1000, 5999)
  }).toThrow('TooFast')
  expect(() => {
    rate.reserve('workspace', 1000, 6000)
  }).not.toThrow()
  expect(() => {
    rate.reserve('other', 1000, 5000)
  }).not.toThrow()
})

it('denies a group mutation when the employee is a participant even if the browser claims admin', async () => {
  const feature = jest.fn(async () => [{ id: '15550101111@c.us', role: 'participant' }])
  const api = { feature, groups: async () => [{ id: '15550101000@g.us' }] } as unknown as WahaClient
  const reserve = jest.fn()
  await expect(
    manageGroup(
      api,
      'fake',
      '15550101111',
      {
        action: 'subject',
        group: '15550101000@g.us',
        text: 'Demo',
        admin: true
      },
      async () => undefined,
      reserve
    )
  ).rejects.toThrow('Forbidden')
  expect(feature).toHaveBeenCalledTimes(1)
  expect(reserve).not.toHaveBeenCalled()
})

it('keeps personal label sync disabled and ignores built-in lists', async () => {
  const feature = jest.fn(async (path: string) =>
    path.endsWith('/profile') ? { isBusiness: false } : [{ id: '2', name: 'Groups', type: 2 }]
  )
  const api = { feature } as unknown as WahaClient
  const persist = jest.fn()
  const invoke = async (action: string) =>
    await manageLabels(api, 'fake', false, { action, enabled: true }, async () => '', persist, jest.fn())
  await expect(invoke('status')).resolves.toEqual({ available: false, enabled: false, labels: [] })
  await expect(invoke('toggle')).rejects.toThrow('Unsupported')
  expect(persist).not.toHaveBeenCalled()
  expect(editableLabels([{ id: '1', name: 'Test', type: 5 }])).toEqual([{ id: '1', name: 'Test', color: 0 }])
})

it('denies a forged supervision scope before obtaining a scoped key', async () => {
  const app = express()
  app.use(express.json())
  const authorize = jest.fn(async () => denied())
  registerWahaWorkspace(app, {} as ConnectionStore, fetch, authorize)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (typeof address !== 'object' || address === null) throw new Error('Test address missing')
    const send = async (body: object): Promise<Response> =>
      await fetch('http://127.0.0.1:' + address.port + '/api/workspace-feature', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
    expect((await send({ op: 'edit', employee: 'someone-else' })).status).toBe(403)
    expect(authorize).not.toHaveBeenCalled()
    expect((await send({ op: 'edit' })).status).toBe(403)
    expect(authorize.mock.calls).toHaveLength(1)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
