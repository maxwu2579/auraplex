// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// The TV screen: a page without sign-in that only shows a few order fields and the cards of the day.
// The browser never gets a workspace token; this server checks the link key and hands out the finished board.
import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import { getClient as getAccountClient } from '@hcengineering/account-client'
import { concatLink, systemAccountUuid, type WorkspaceUuid } from '@hcengineering/core'
import departments, {
  singaporeClock,
  stepCountdown,
  type Order,
  type OrderPhoto,
  type TvCard,
  type TvSettings
} from '@hcengineering/departments'
import { createClient } from '@hcengineering/server-client'
import { decodeToken, generateToken } from '@hcengineering/server-token'
import type { Express, Request, Response } from 'express'
import QRCode from 'qrcode'
import { clientAddress, createGuardedCache, createLimiter } from './guardedCache'
import { tvPage } from './tvPage'
import { createPairings, pairSeconds, type Pairings } from './tvPairing'

export type TvPhoto = Pick<OrderPhoto, '_id' | 'order' | 'stage' | 'createdOn'> & { thumb: string }
export interface TvData {
  url: string
  settings?: TvSettings
  cards: TvCard[]
  orders: Order[]
  /** The newest visible photo of each order. */
  photos?: TvPhoto[]
}
export interface TvOrder {
  number: string
  title: string
  flow?: string
  flowName?: string
  stages: string[]
  current: number
  step?: string
  state: 'payment' | 'approval' | 'remaining' | 'overdue' | 'active'
  days?: number
  /** Fetched on its own by the screen, once per photo. */
  photo?: { id: string, stage?: string, at?: number }
}

const urgency = (it: TvOrder): number =>
  it.state === 'overdue'
    ? -(it.days ?? 0)
    : it.state === 'remaining'
      ? (it.days ?? 0)
      : it.state === 'approval'
        ? 1000
        : it.state === 'active'
          ? 1001
          : 1002

/** Only what the screen shows. Customers, prices, notes and accounts stay on the server. */
export function buildBoard (data: TvData, now: number): Record<string, unknown> {
  const today = singaporeClock(now).end
  const photos = new Map((data.photos ?? []).map((it) => [it.order as string, it]))
  const orders = data.orders
    .filter((it) => it.state === 'active' && it.stages[it.current] !== undefined)
    .map((order): TvOrder => {
      const stage = order.stages[order.current]
      const step = stage.steps.find((it) => !it.done)
      const left =
        (step !== undefined ? stepCountdown(step, now) : undefined) ??
        stepCountdown({ estimateDays: stage.limitDays, startedOn: stage.startedOn, done: false }, now)
      const photo = photos.get(order._id)
      const base = {
        photo:
          photo === undefined
            ? undefined
            : { id: photo._id, stage: order.stages.find((it) => it.id === photo.stage)?.name, at: photo.createdOn },
        number: order.number,
        title: order.title,
        flow: order.flow,
        flowName: order.flowName,
        stages: order.stages.map((it) => it.name),
        current: order.current,
        step: step?.name
      }
      if (stage.status === 'waiting') return { ...base, state: 'payment' }
      if (stage.status === 'approval') return { ...base, state: 'approval' }
      if (left?.state === 'overdue' || left?.state === 'remaining') {
        return { ...base, state: left.state, days: left.count }
      }
      return { ...base, state: 'active' }
    })
    .sort((a, b) => {
      const order = urgency(a) - urgency(b)
      return order !== 0 ? order : a.number.localeCompare(b.number)
    })
  const cards = data.cards
    .filter((it) => it.status !== 'left' && (it.at == null || singaporeClock(it.at).end === today))
    .sort((a, b) => ((a.at ?? Infinity) === (b.at ?? Infinity) ? 0 : (a.at ?? Infinity) - (b.at ?? Infinity)))
    .map(({ kind, title, text, lines, at, status }) => ({
      kind,
      title,
      text,
      lines: lines?.map(({ label, value }) => ({ label, value })),
      at,
      status
    }))
  const { welcome, subtitle, sideTitle, images, language } = data.settings ?? {}
  return { now, welcome, subtitle, sideTitle, images, language: language ?? 'zh', orders, cards }
}

export function keyMatches (expected: string | undefined, given: unknown): boolean {
  if (expected === undefined || expected === '' || typeof given !== 'string' || given === '') return false
  const hash = (value: string): Buffer => createHash('sha256').update(value).digest()
  return timingSafeEqual(hash(expected), hash(given))
}

/** The newest photo of each order that nobody took off the screen. */
export function newestPhotos<T extends Pick<OrderPhoto, 'order' | 'createdOn' | 'hidden'>> (photos: T[]): T[] {
  const newest = new Map<string, T>()
  for (const it of photos) {
    if (it.hidden !== true && (it.createdOn ?? 0) >= (newest.get(it.order)?.createdOn ?? 0)) newest.set(it.order, it)
  }
  return [...newest.values()]
}

// Photos never change once added, so each one is read from the database once.
// The workspace is part of the key: ids are chosen by the browser, so another workspace may use the same one.
const thumbs = new Map<string, string>()

export interface TvSource {
  /** Only the key of the link, to check it before anything else is read. */
  key: (workspace: WorkspaceUuid) => Promise<string | undefined>
  board: (workspace: WorkspaceUuid) => Promise<TvData>
}

async function loadKey (accountsUrl: string, workspace: WorkspaceUuid): Promise<string | undefined> {
  const token = generateToken(systemAccountUuid, workspace, { service: 'tv' })
  const login = await getAccountClient(accountsUrl, token, 5000).selectWorkspace('', 'internal')
  if (login === undefined) return undefined
  // One plain request: a guess must not open a connection and load the whole model.
  const url = concatLink(login.endpoint.replace(/^ws/, 'http'), `/api/v1/find-all/${workspace}`)
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ _class: departments.class.TvSettings, query: { _id: departments.ids.TvSettings } }),
    signal: AbortSignal.timeout(5000)
  })
  if (!response.ok) throw new Error(`tv settings: ${response.status}`)
  const found = await response.json()
  const rows: TvSettings[] = Array.isArray(found) ? found : (found?.value ?? [])
  return rows[0]?.key
}

async function loadBoard (accountsUrl: string, workspace: WorkspaceUuid): Promise<TvData> {
  const token = generateToken(systemAccountUuid, workspace, { service: 'tv' })
  const login = await getAccountClient(accountsUrl, token, 5000).selectWorkspace('', 'internal')
  if (login === undefined) throw new Error('workspace not found')
  const client = await createClient(login.endpoint, token, undefined, 5000)
  const thumbKey = (id: string): string => `${workspace}/${id}`
  try {
    const settings = (await client.findAll(departments.class.TvSettings, { _id: departments.ids.TvSettings }))[0]
    // A closed screen needs no orders.
    if (settings?.key === undefined || settings.key === '') {
      return { url: login.workspaceUrl, settings, cards: [], orders: [] }
    }
    const [cards, orders] = await Promise.all([
      client.findAll(departments.class.TvCard, {}),
      client.findAll(departments.class.Order, { state: 'active' })
    ])
    const list = newestPhotos(
      orders.length === 0
        ? []
        : await client.findAll(
          departments.class.OrderPhoto,
          { order: { $in: orders.map((it) => it._id) } },
          { projection: { _id: 1, order: 1, stage: 1, createdOn: 1, hidden: 1 } }
        )
    )
    const missing = list.filter((it) => !thumbs.has(thumbKey(it._id))).map((it) => it._id)
    if (missing.length > 0) {
      if (thumbs.size > 1000) thumbs.clear()
      const wanted = thumbs.size === 0 ? list.map((it) => it._id) : missing
      for (const it of await client.findAll(departments.class.OrderPhoto, { _id: { $in: wanted } })) {
        thumbs.set(thumbKey(it._id), it.thumb)
      }
    }
    const photos = list.flatMap(({ _id, order, stage, createdOn }) => {
      const thumb = thumbs.get(thumbKey(_id))
      return thumb === undefined ? [] : [{ _id, order, stage, createdOn, thumb }]
    })
    return { url: login.workspaceUrl, settings, cards, orders, photos }
  } finally {
    await client.close()
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const boardTtl = 8000

export function registerTv (
  app: Express,
  accountsUrl: string,
  source: TvSource = {
    key: async (ws) => await loadKey(accountsUrl, ws),
    board: async (ws) => await loadBoard(accountsUrl, ws)
  },
  onError: (err: any) => void = () => {},
  { pairings = createPairings(), proxies = 1 }: { pairings?: Pairings, proxies?: number } = {}
): void {
  // Several screens, or someone guessing keys, cause at most one read per workspace every few seconds.
  const keys = createGuardedCache(200, boardTtl, async (ws) => await source.key(ws as WorkspaceUuid))
  const boards = createGuardedCache(200, boardTtl, async (ws) => await source.board(ws as WorkspaceUuid))
  // A TV asks for a code once per ten minutes; an office full of them shares one address.
  const pairLimit = createLimiter(30, pairSeconds * 1000)
  // A million codes and ten tries: guessing the code of a waiting TV is hopeless.
  const claimLimit = createLimiter(10, pairSeconds * 1000)

  /** The board, only for the right key; nothing but the key is read for a wrong one. */
  const openBoard = async (workspace: string, given: unknown): Promise<TvData | undefined> => {
    // A screen that is already on needs one read: the board brings the current key along.
    if (!keyMatches(boards.last(workspace)?.settings?.key, given)) {
      if (!keyMatches(await keys.get(workspace), given)) return undefined
    }
    const data = await boards.get(workspace)
    if (!keyMatches(data.settings?.key, given)) return undefined
    keys.trust(workspace)
    boards.trust(workspace)
    return data
  }

  app.get('/tv', (_req: Request, res: Response) => {
    const nonce = randomBytes(16).toString('base64')
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; img-src 'self' data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
    )
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.type('html').send(tvPage(nonce))
  })

  // The key travels in a header, so it is not written to the request log.
  app.get('/tv-api/board', (req: Request, res: Response) => {
    void (async () => {
      res.setHeader('Cache-Control', 'no-store')
      const workspace = req.headers['x-tv-workspace']
      if (typeof workspace !== 'string' || !uuid.test(workspace)) {
        res.sendStatus(403)
        return
      }
      const data = await openBoard(workspace, req.headers['x-tv-key'])
      if (data === undefined) {
        res.sendStatus(403)
        return
      }
      const result = buildBoard(data, Date.now())
      const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol).split(',')[0]
      const link = `${proto === 'https' ? 'https' : 'http'}://${req.headers.host ?? ''}/workbench/${data.url}/orders/orders?scan=`
      const orders = await Promise.all(
        (result.orders as TvOrder[]).map(async (it) => ({
          ...it,
          qr: await QRCode.toDataURL(link + encodeURIComponent(it.number), { margin: 1, width: 260 })
        }))
      )
      res.json({ ...result, orders })
    })().catch((err) => {
      onError(err)
      if (!res.headersSent) res.sendStatus(503)
    })
  })

  // One picture, only while it is on the board of a screen with the right key.
  app.get('/tv-api/photo', (req: Request, res: Response) => {
    void (async () => {
      res.setHeader('Cache-Control', 'no-store')
      const workspace = req.headers['x-tv-workspace']
      if (typeof workspace !== 'string' || !uuid.test(workspace)) {
        res.sendStatus(403)
        return
      }
      const data = await openBoard(workspace, req.headers['x-tv-key'])
      if (data === undefined) {
        res.sendStatus(403)
        return
      }
      const photo = data.photos?.find((it) => it._id === req.headers['x-tv-photo'])
      if (photo === undefined) {
        res.sendStatus(404)
        return
      }
      res.json({ src: photo.thumb })
    })().catch((err) => {
      onError(err)
      if (!res.headersSent) res.sendStatus(503)
    })
  })

  // The TV asks for a short code, so nobody has to type a long link with a remote control.
  app.post('/tv-api/pair', (req: Request, res: Response) => {
    void (async () => {
      const caller = clientAddress(req, proxies)
      if (!pairLimit.allowed(caller)) {
        res.sendStatus(429)
        return
      }
      pairLimit.count(caller)
      const pairing = await pairings.create()
      if (pairing === undefined) res.sendStatus(429)
      else res.json(pairing)
    })().catch((err) => {
      onError(err)
      if (!res.headersSent) res.sendStatus(503)
    })
  })
  app.get('/tv-api/pair', (req: Request, res: Response) => {
    void (async () => {
      res.setHeader('Cache-Control', 'no-store')
      const pairing = await pairings.collect(String(req.headers['x-tv-pair'] ?? ''))
      if (pairing === undefined) res.sendStatus(404)
      else res.json(pairing.target ?? {})
    })().catch((err) => {
      onError(err)
      if (!res.headersSent) res.sendStatus(503)
    })
  })
  // Someone signed in to the workspace, who knows its key, connects the TV that shows the code.
  app.post('/tv-api/claim', (req: Request, res: Response) => {
    void (async () => {
      let workspace: string
      try {
        const token = decodeToken((req.headers.authorization ?? '').replace(/^Bearer /, ''))
        workspace = token.workspace
      } catch {
        res.sendStatus(401)
        return
      }
      if (!uuid.test(workspace)) {
        res.sendStatus(401)
        return
      }
      // Counted per workspace and per address, before anything is read or compared.
      const callers = ['workspace ' + workspace, 'address ' + clientAddress(req, proxies)]
      if (!callers.every((it) => claimLimit.allowed(it))) {
        res.sendStatus(429)
        return
      }
      const refuse = (status: number): void => {
        for (const it of callers) claimLimit.count(it)
        res.sendStatus(status)
      }
      const { code, key } = req.body ?? {}
      if (!keyMatches(await keys.get(workspace), key)) {
        // The link may just have been replaced.
        keys.forget(workspace)
        if (!keyMatches(await keys.get(workspace), key)) {
          refuse(403)
          return
        }
      }
      if (typeof code !== 'string' || !(await pairings.claim(code, { workspace, key }))) {
        refuse(404)
        return
      }
      res.json({ ok: true })
    })().catch((err) => {
      onError(err)
      if (!res.headersSent) res.sendStatus(503)
    })
  })
}
