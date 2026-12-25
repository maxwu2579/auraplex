// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { runInNewContext } from 'vm'
import express from 'express'
import type { AddressInfo } from 'net'
import type { Server } from 'http'
import { decodeToken } from '@hcengineering/server-token'
import { buildBoard, keyMatches, newestPhotos, registerTv, type TvData } from './tv'
import { tvPage } from './tvPage'

jest.mock('@hcengineering/server-token', () => ({ decodeToken: jest.fn(), generateToken: jest.fn() }))

const now = Date.parse('2026-12-24T10:00:00+08:00')
const day = 86_400_000
const key = 'a1'.repeat(24)
const ws = '2ce45a04-b158-4fe8-8dbd-2ae22f24ff88'
const order = (number: string, extra: any = {}, stage: any = {}): any => ({
  number,
  title: 'Machine',
  customer: 'Secret customer',
  note: 'Secret note',
  paidAmount: '999',
  salesOwner: 'person',
  state: 'active',
  current: 0,
  stages: [
    { id: 'a', name: 'Design', status: 'active', startedOn: now, assignee: 'person', steps: [], ...stage },
    { id: 'b', name: 'Build', status: 'waiting', steps: [] }
  ],
  ...extra
})
const data = (over: Partial<TvData> = {}): TvData => ({
  url: 'demo',
  settings: { key, welcome: 'Hello' } as any,
  cards: [],
  orders: [order('ORD-0001')],
  ...over
})

test('the board holds only screen fields and puts urgent orders first', () => {
  const board = buildBoard(
    data({
      orders: [
        order('ORD-0001'),
        order('ORD-0002', {}, { steps: [{ name: 'Draw', done: false, estimateDays: 3, startedOn: now }] }),
        order('ORD-0003', {}, { limitDays: 1, startedOn: now - 2 * day }),
        order('ORD-0004', { state: 'done' }),
        order('ORD-0005', {}, { status: 'waiting' })
      ]
    }),
    now
  )
  expect((board.orders as any[]).map((it) => [it.number, it.state, it.days])).toEqual([
    ['ORD-0003', 'overdue', 2],
    ['ORD-0002', 'remaining', 3],
    ['ORD-0001', 'active', undefined],
    ['ORD-0005', 'payment', undefined]
  ])
  const text = JSON.stringify(board)
  for (const hidden of ['Secret', '999', 'person":"person', key]) expect(text).not.toContain(hidden)
})

test('cards with a time show on their day only, others stay, trucks that left disappear', () => {
  const card = (title: string, extra: any = {}): any => ({ kind: 'pickup', title, ...extra })
  const board = buildBoard(
    data({
      cards: [
        card('notice', { kind: 'notice' }),
        card('later', { at: now + 3600_000 }),
        card('soon', { at: now + 60_000 }),
        card('tomorrow', { at: now + day }),
        card('yesterday', { at: now - day }),
        card('gone', { at: now, status: 'left' })
      ]
    }),
    now
  )
  expect((board.cards as any[]).map((it) => it.title)).toEqual(['soon', 'later', 'notice'])
  const lines = [
    { label: 'In charge', value: 'Ann' },
    { label: 'Gate', value: '2' }
  ]
  expect((buildBoard(data({ cards: [card('rows', { lines, modifiedBy: 'person' })] }), now).cards as any[])[0]).toEqual(
    { kind: 'pickup', title: 'rows', lines }
  )
})

test('an empty key never opens the screen', () => {
  expect(keyMatches(key, key)).toBe(true)
  for (const [a, b] of [
    [undefined, undefined],
    ['', ''],
    [undefined, ''],
    [key, ''],
    [key, key.slice(1)],
    [key, [key]]
  ]) {
    expect(keyMatches(a as any, b)).toBe(false)
  }
})

test('the page script is valid and the page allows nothing from elsewhere', () => {
  const html = tvPage('n')
  const script = /<script nonce="n">([\s\S]*)<\/script>/.exec(html)?.[1] ?? ''
  expect(() => runInNewContext(`(function () { return function () { ${script} } })`)).not.toThrow()
  expect(script).not.toMatch(/=>|innerHTML|`/)
})

test('the newest visible photo of each order wins', () => {
  const photo = (order: string, createdOn: number, hidden?: boolean): any => ({ order, createdOn, hidden })
  expect(newestPhotos([photo('a', 1), photo('a', 3), photo('a', 2), photo('a', 4, true), photo('b', 9, true)])).toEqual(
    [photo('a', 3)]
  )
})

describe('routes', () => {
  let server: Server
  let base: string
  let load: jest.Mock
  let loadKey: jest.Mock
  beforeEach(() => {
    const app = express()
    app.use(express.json())
    load = jest.fn(async () => data())
    loadKey = jest.fn(async () => key)
    registerTv(app, 'http://fake.test', { key: loadKey, board: load })
    server = app.listen(0)
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterEach(() => {
    server.close()
  })
  const board = async (headers: Record<string, string>): Promise<globalThis.Response> =>
    await fetch(`${base}/tv-api/board`, { headers })

  test('needs the right key and reads the workspace once for many guesses', async () => {
    expect((await board({})).status).toBe(403)
    expect((await board({ 'x-tv-workspace': 'other', 'x-tv-key': key })).status).toBe(403)
    expect(loadKey).not.toHaveBeenCalled()
    for (let i = 0; i < 5; i++) {
      expect((await board({ 'x-tv-workspace': ws, 'x-tv-key': 'b'.repeat(48) })).status).toBe(403)
    }
    // Only the key was read for them.
    expect(loadKey).toHaveBeenCalledTimes(1)
    expect(load).not.toHaveBeenCalled()
    const ok = await board({ 'x-tv-workspace': ws, 'x-tv-key': key })
    expect(ok.status).toBe(200)
    expect((await ok.json()).orders[0].qr).toMatch(/^data:image\/png;base64,/)
    expect(load).toHaveBeenCalledTimes(1)
  })

  test('a photo needs the key and must be on the board; the board only names it', async () => {
    const thumb = 'data:image/jpeg;base64,AAAA'
    load.mockImplementation(async () =>
      data({
        orders: [order('ORD-0001', { _id: 'o1' })],
        photos: [{ _id: 'p1', order: 'o1', stage: 'a', createdOn: now, thumb } as any]
      })
    )
    const photo = async (id: string, given = key): Promise<globalThis.Response> =>
      await fetch(`${base}/tv-api/photo`, { headers: { 'x-tv-workspace': ws, 'x-tv-key': given, 'x-tv-photo': id } })
    expect((await photo('p1', 'b'.repeat(48))).status).toBe(403)
    expect((await photo('p2')).status).toBe(404)
    expect(await (await photo('p1')).json()).toEqual({ src: thumb })
    const result = await (await board({ 'x-tv-workspace': ws, 'x-tv-key': key })).json()
    expect(result.orders[0].photo).toEqual({ id: 'p1', stage: 'Design', at: now })
    expect(JSON.stringify(result)).not.toContain(thumb)
  })

  test('a TV is paired once, only by someone signed in who has the key', async () => {
    const { id, code } = await (await fetch(`${base}/tv-api/pair`, { method: 'POST' })).json()
    const claim = async (body: any): Promise<number> =>
      (
        await fetch(`${base}/tv-api/claim`, {
          method: 'POST',
          headers: { authorization: 'Bearer fake', 'content-type': 'application/json' },
          body: JSON.stringify(body)
        })
      ).status
    const poll = async (): Promise<globalThis.Response> =>
      await fetch(`${base}/tv-api/pair`, { headers: { 'x-tv-pair': id } })
    ;(decodeToken as jest.Mock).mockImplementation(() => {
      throw new Error('bad token')
    })
    expect(await claim({ code, key })).toBe(401)
    ;(decodeToken as jest.Mock).mockReturnValue({ workspace: ws })
    expect(await claim({ code, key: 'b'.repeat(48) })).toBe(403)
    expect(await (await poll()).json()).toEqual({})
    expect(await claim({ code: code === '000000' ? '000001' : '000000', key })).toBe(404)
    expect(await claim({ code, key })).toBe(200)
    expect(await (await poll()).json()).toEqual({ workspace: ws, key })
    expect((await poll()).status).toBe(404)
  })

  test('a screen that is on reads the workspace once per refresh, and a replaced key ends it', async () => {
    const screen = { 'x-tv-workspace': ws, 'x-tv-key': key }
    const clock = jest.spyOn(Date, 'now')
    const start = Date.now()
    expect((await board(screen)).status).toBe(200)
    clock.mockReturnValue(start + 10_000)
    expect((await board(screen)).status).toBe(200)
    expect(load).toHaveBeenCalledTimes(2)
    expect(loadKey).toHaveBeenCalledTimes(1)
    load.mockResolvedValue(data({ settings: { key: 'c'.repeat(48) } as any }))
    clock.mockReturnValue(start + 20_000)
    expect((await board(screen)).status).toBe(403)
    clock.mockRestore()
  })

  const pair = async (address: string): Promise<globalThis.Response> =>
    await fetch(`${base}/tv-api/pair`, { method: 'POST', headers: { 'x-forwarded-for': address } })

  test('one address cannot keep the others from pairing', async () => {
    // What the caller itself puts in front of the header does not count.
    for (let i = 0; i < 30; i++) expect((await pair(`1.1.1.${i}, 9.9.9.9`)).status).toBe(200)
    expect((await pair('2.2.2.2, 9.9.9.9')).status).toBe(429)
    expect((await pair('8.8.8.8')).status).toBe(200)
  })

  test('codes cannot be tried one after another', async () => {
    const { code } = await (await pair('8.8.8.8')).json()
    const claim = async (value: string, workspace: string, address: string): Promise<number> => {
      ;(decodeToken as jest.Mock).mockReturnValue({ workspace })
      return (
        await fetch(`${base}/tv-api/claim`, {
          method: 'POST',
          headers: { authorization: 'Bearer fake', 'content-type': 'application/json', 'x-forwarded-for': address },
          body: JSON.stringify({ code: value, key })
        })
      ).status
    }
    const wrong = code === '000000' ? '000001' : '000000'
    for (let i = 0; i < 10; i++) expect(await claim(wrong, ws, '7.7.7.7')).toBe(404)
    const other = ws.replace('2ce4', '3ce4')
    expect(await claim(code, ws, '6.6.6.6')).toBe(429)
    expect(await claim(code, other, '7.7.7.7')).toBe(429)
    expect(await claim(code, other, '6.6.6.6')).toBe(200)
  })
})
