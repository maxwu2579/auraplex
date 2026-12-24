// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/no-implied-eval */
import express from 'express'
import type { Server } from 'http'
import type { AddressInfo } from 'net'
import { buildVisit, registerVisitor } from './visitor'
import { visitorPage } from './visitorPage'

jest.mock('@hcengineering/server-client', () => ({ createClient: jest.fn() }))
jest.mock('@hcengineering/server-token', () => ({ generateToken: jest.fn(), decodeToken: jest.fn() }))

const day = 24 * 3600_000
const now = 100 * day
const key = 'a'.repeat(48)
const ws = '2ce45a04-b158-4fe8-8dbd-2ae22f24ff88'
const order = (extra: any = {}): any => ({
  _id: 'o1',
  number: 'ORD-0001',
  title: 'Labeller',
  customer: 'SECRET customer',
  note: 'SECRET note',
  paidNote: 'SECRET pay',
  paidAmount: 'SECRET',
  salesOwner: 'SECRET person',
  state: 'active',
  current: 1,
  stages: [
    { id: 'a', name: 'Design', status: 'done', steps: [] },
    {
      id: 'b',
      name: 'Build',
      status: 'active',
      startedOn: now - day,
      limitDays: 3,
      assignee: 'SECRET worker',
      steps: [{ name: 'SECRET step', done: false }]
    },
    { id: 'c', name: 'Ship', status: 'waiting', limitDays: 2, steps: [] }
  ],
  ...extra
})
const photo: any = {
  _id: 'p1',
  stage: 'a',
  createdOn: 5,
  thumb: 'data:image/jpeg;base64,AAAA',
  actor: 'SECRET',
  file: 'SECRET'
}

test('a visitor gets the progress and nothing else', () => {
  const visit = buildVisit({ order: order(), photos: [photo] }, now)
  expect(visit).toEqual({
    number: 'ORD-0001',
    title: 'Labeller',
    done: false,
    current: 1,
    expected: now + 4 * day,
    stages: [
      { name: 'Design', state: 'done' },
      { name: 'Build', state: 'active' },
      { name: 'Ship', state: 'waiting' }
    ],
    photos: [{ id: 'p1', stage: 'Design', at: 5 }]
  })
  expect(JSON.stringify(visit)).not.toContain('SECRET')
  // Without days for every stage left there is no honest date.
  const open = order()
  delete open.stages[2].limitDays
  expect(buildVisit({ order: open, photos: [] }, now).expected).toBeUndefined()
})

test('the page is old JavaScript that parses', () => {
  const script = /<script[^>]*>([\s\S]*)<\/script>/.exec(visitorPage('n'))?.[1] ?? ''
  // eslint-disable-next-line no-new-func
  expect(() => new Function(script)).not.toThrow()
  expect(script).not.toMatch(/=>|innerHTML|`/)
})

describe('routes', () => {
  let server: Server
  let base: string
  const source = {
    shares: jest.fn(async (): Promise<any> => [{ order: 'o1', key }]),
    order: jest.fn(async (): Promise<any> => ({ order: order(), photos: [photo] }))
  }
  beforeEach(() => {
    jest.clearAllMocks()
    const app = express()
    registerVisitor(app, 'http://fake.test', source)
    server = app.listen(0)
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterEach(() => {
    server.close()
  })
  const get = async (path: string, headers: Record<string, string> = {}): Promise<globalThis.Response> =>
    await fetch(base + path, { headers: { 'x-visit-workspace': ws, 'x-visit-key': key, ...headers } })

  test('only the right key opens the order; guesses read the workspace once', async () => {
    expect((await get('/visit-api/order', { 'x-visit-key': '' })).status).toBe(403)
    expect((await get('/visit-api/order', { 'x-visit-workspace': 'x' })).status).toBe(403)
    expect(source.shares).not.toHaveBeenCalled()
    for (let i = 0; i < 5; i++) {
      expect((await get('/visit-api/order', { 'x-visit-key': 'b'.repeat(48) })).status).toBe(403)
    }
    expect(source.shares).toHaveBeenCalledTimes(1)
    expect(source.order).not.toHaveBeenCalled()
    expect((await (await get('/visit-api/order')).json()).number).toBe('ORD-0001')
    expect(await (await get('/visit-api/photo', { 'x-visit-photo': 'p1' })).json()).toEqual({ src: photo.thumb })
    expect((await get('/visit-api/photo', { 'x-visit-photo': 'p2' })).status).toBe(404)
  })

  test('a cancelled order shows nothing', async () => {
    source.order.mockResolvedValueOnce({ order: order({ state: 'cancelled' }), photos: [] })
    expect((await get('/visit-api/order')).status).toBe(403)
  })
})
