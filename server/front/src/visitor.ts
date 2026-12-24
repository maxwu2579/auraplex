// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// The visitor page: whoever scans the visitor QR code of an order sees the progress of that one order.
// There is no sign-in and no workspace token in the browser; this server checks the key and picks the fields.
import { randomBytes } from 'crypto'
import { getClient as getAccountClient } from '@hcengineering/account-client'
import { SortingOrder, systemAccountUuid, type Ref, type WorkspaceUuid } from '@hcengineering/core'
import departments, { orderExpectedEnd, type Order, type OrderPhoto, type OrderShare } from '@hcengineering/departments'
import { createClient } from '@hcengineering/server-client'
import { generateToken } from '@hcengineering/server-token'
import type { Express, Request, Response } from 'express'
import { keyMatches } from './tv'
import { visitorPage } from './visitorPage'

export type VisitPhoto = Pick<OrderPhoto, '_id' | 'stage' | 'createdOn' | 'thumb'>
export interface VisitData {
  order: Order
  photos: VisitPhoto[]
}
export interface VisitSource {
  /** The keys of all visitor links that are on in a workspace. */
  shares: (workspace: WorkspaceUuid) => Promise<Array<Pick<OrderShare, 'order' | 'key'>>>
  order: (workspace: WorkspaceUuid, order: Ref<Order>) => Promise<VisitData | undefined>
}

/** Everything a visitor gets. No customer, price, payment, note, file, employee or other order. */
export function buildVisit ({ order, photos }: VisitData, now: number): Record<string, unknown> {
  const done = order.state === 'done'
  return {
    number: order.number,
    title: order.title,
    done,
    current: done ? order.stages.length : order.current,
    stages: order.stages.map((it, index) => ({
      name: it.name,
      state:
        done || index < order.current
          ? 'done'
          : index === order.current && order.state === 'active' && it.status !== 'waiting'
            ? 'active'
            : 'waiting'
    })),
    expected: orderExpectedEnd(order, now),
    photos: photos.map((it) => ({
      id: it._id,
      stage: order.stages.find((stage) => stage.id === it.stage)?.name,
      at: it.createdOn
    }))
  }
}

const maxPhotos = 24
function database (accountsUrl: string): VisitSource {
  const read = async <T>(
    workspace: WorkspaceUuid,
    use: (client: Awaited<ReturnType<typeof createClient>>) => Promise<T>
  ): Promise<T> => {
    const token = generateToken(systemAccountUuid, workspace, { service: 'visitor' })
    const login = await getAccountClient(accountsUrl, token, 5000).selectWorkspace('', 'internal')
    if (login === undefined) throw new Error('workspace not found')
    const client = await createClient(login.endpoint, token, undefined, 5000)
    try {
      return await use(client)
    } finally {
      await client.close()
    }
  }
  return {
    shares: async (workspace) =>
      await read(workspace, async (client) =>
        (await client.findAll(departments.class.OrderShare, {})).filter((it) => it.key !== '')
      ),
    order: async (workspace, id) =>
      await read(workspace, async (client) => {
        const order = (await client.findAll(departments.class.Order, { _id: id }))[0]
        if (order === undefined) return undefined
        const photos = await client.findAll(
          departments.class.OrderPhoto,
          { order: id, hidden: { $ne: true } },
          { sort: { createdOn: SortingOrder.Descending }, limit: maxPhotos }
        )
        return { order, photos }
      })
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const keyPattern = /^[0-9a-f]{48}$/
const ttl = 10_000

/** Many visitors, or someone guessing, cause at most one read every few seconds. */
function cached<T> (limit: number, load: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const entries = new Map<string, { expires: number, value: Promise<T> }>()
  return async (key) => {
    const now = Date.now()
    const found = entries.get(key)
    if (found !== undefined && found.expires > now) return await found.value
    if (entries.size >= limit) entries.clear()
    const value = load(key)
    entries.set(key, { expires: now + ttl, value })
    return await value
  }
}

export function registerVisitor (
  app: Express,
  accountsUrl: string,
  source: VisitSource = database(accountsUrl),
  onError: (err: any) => void = () => {}
): void {
  const shares = cached(200, async (workspace) => await source.shares(workspace as WorkspaceUuid))
  const orders = cached(50, async (id) => {
    const [workspace, order] = id.split('/')
    return await source.order(workspace as WorkspaceUuid, order as Ref<Order>)
  })
  /** The order this key opens, or undefined; every kind of refusal looks the same from outside. */
  const visit = async (req: Request): Promise<VisitData | undefined> => {
    const workspace = req.headers['x-visit-workspace']
    const key = req.headers['x-visit-key']
    if (typeof workspace !== 'string' || !uuid.test(workspace) || typeof key !== 'string' || !keyPattern.test(key)) {
      return undefined
    }
    const share = (await shares(workspace)).find((it) => keyMatches(it.key, key))
    if (share === undefined) return undefined
    const data = await orders(workspace + '/' + share.order)
    return data === undefined || data.order.state === 'cancelled' ? undefined : data
  }

  app.get('/visit', (_req: Request, res: Response) => {
    const nonce = randomBytes(16).toString('base64')
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; img-src 'self' data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
    )
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    res.setHeader('Cache-Control', 'no-store')
    res.type('html').send(visitorPage(nonce))
  })

  const answer = (path: string, reply: (data: VisitData, req: Request, res: Response) => void): void => {
    // The key travels in a header, so it is not written to the request log.
    app.get(path, (req: Request, res: Response) => {
      void (async () => {
        res.setHeader('Cache-Control', 'no-store')
        const data = await visit(req)
        if (data === undefined) res.sendStatus(403)
        else reply(data, req, res)
      })().catch((err) => {
        onError(err)
        if (!res.headersSent) res.sendStatus(503)
      })
    })
  }
  answer('/visit-api/order', (data, _req, res) => {
    res.json(buildVisit(data, Date.now()))
  })
  answer('/visit-api/photo', (data, req, res) => {
    const photo = data.photos.find((it) => it._id === req.headers['x-visit-photo'])
    if (photo === undefined) res.sendStatus(404)
    else res.json({ src: photo.thumb })
  })
}
