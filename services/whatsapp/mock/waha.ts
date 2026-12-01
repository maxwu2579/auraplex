// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createHmac, randomUUID } from 'node:crypto'

interface Session {
  name: string
  status: string
  me?: { id: string }
  config: { webhooks: Array<{ url: string, hmac: { key: string } }> }
}
const sessions = new Map<string, Session>()
const keys = new Map<string, { id: string, key: string, session: string, control: boolean, send: boolean }>()
const labelsBySession = new Map<string, Map<string, { id: string, name: string, color: number, type: number }>>()
const chatLabels = new Map<string, string[]>()
const groupState = new Map<string, { subject: string, description: string, members: Array<{ id: string, role: string }>, settings: Record<string, boolean>, applicants: string[], invite: string }>()
const profiles = new Map<string, { name?: string, status?: string, testPng?: string }>()
const blockedBySession = new Map<string, Set<string>>()
const history = new Map<string, Array<Record<string, any>>>()
const files = new Map<string, { session: string, bytes: Buffer, type: string }>()
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aW6kAAAAASUVORK5CYII=', 'base64')
function requiredEnv (name: string): string {
  const value = process.env[name]
  if (!value) throw new Error('Local WAHA simulator requires credentials from the environment')
  return value
}
const key = requiredEnv('WHATSAPP_WAHA_API_KEY')
const secret = requiredEnv('WHATSAPP_WAHA_WEBHOOK_SECRET')

function json (res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
}
async function read (req: IncomingMessage): Promise<Record<string, any>> {
  let value = ''
  for await (const chunk of req) {
    value += String(chunk)
    if (value.length > 1450 * 1024) throw new Error('Body too large')
  }
  return JSON.parse(value || '{}')
}
async function push (session: Session, event: string, payload: unknown): Promise<void> {
  const body = JSON.stringify({ id: randomUUID(), timestamp: Date.now(), session: session.name, event, payload })
  for (const hook of session.config.webhooks) {
    const url = new URL(hook.url)
    if (!['127.0.0.1', 'localhost', 'huly.local', 'whatsapp', 'host.docker.internal'].includes(url.hostname) ||
      !['http:', 'https:'].includes(url.protocol)) throw new Error('Local webhook only')
    const response = await fetch(url, { method: 'POST', redirect: 'error', headers: {
      'Content-Type': 'application/json', 'X-Webhook-Timestamp': String(Date.now()),
      'X-Webhook-Request-Id': randomUUID(), 'X-Webhook-Hmac-Algorithm': 'sha512', 'X-Webhook-Hmac': createHmac('sha512', secret).update(body).digest('hex')
    }, body })
    if (!response.ok) throw new Error('Local callback failed')
  }
}
async function handle (req: IncomingMessage, res: ServerResponse): Promise<void> {
  const supplied = req.headers['x-api-key']
  const scoped = [...keys.values()].find((value) => value.key === supplied)
  if (supplied !== key && scoped === undefined) { json(res, 401, {}); return }
  const url = new URL(req.url ?? '/', 'http://localhost')
  const path = url.pathname
  const parts = path.split('/')
  const method = req.method
  if (method === 'GET' && supplied === key && ['/health', '/ping', '/api/server/status'].includes(path)) {
    json(res, 200, path === '/health' ? { status: 'ok' } : path === '/ping' ? { message: 'pong' } : { uptime: process.uptime() * 1000 }); return
  }
  if (path === '/api/server/version' && method === 'GET' && supplied === key) {
    json(res, 200, { version: 'mock', engine: process.env.MOCK_WAHA_ENGINE ?? 'MOCK' }); return
  }
  if (path === '/api/keys' && method === 'POST' && supplied === key) {
    const body = await read(req)
    if (!sessions.has(body.session) || body.isAdmin !== false || typeof body.actions?.control !== 'boolean' ||
      body.actions?.setting !== false || body.actions?.delete !== false) { json(res, 422, {}); return }
    const created = { id: randomUUID(), key: randomUUID(), session: body.session, control: body.actions.control === true, send: body.actions.send === true }
    keys.set(created.id, created)
    json(res, 201, created); return
  }
  if (parts[1] === 'api' && parts[2] === 'keys' && method === 'DELETE' && supplied === key) {
    json(res, keys.delete(parts[3]) ? 200 : 404, {}); return
  }
  if (parts[1] === 'api' && parts[2] === 'files' && method === 'GET') {
    const stored = files.get(parts[3])
    if (stored === undefined || (scoped !== undefined && stored.session !== scoped.session)) { json(res, 404, {}); return }
    res.writeHead(200, { 'Content-Type': stored.type }).end(stored.bytes); return
  }
  if (method === 'GET' && ['/api/contacts/about', '/api/contacts/check-exists'].includes(path)) {
    const session = url.searchParams.get('session') ?? ''
    if (!sessions.has(session) || (scoped !== undefined && scoped.session !== session)) { json(res, 403, {}); return }
    json(res, 200, path.endsWith('/about') ? { about: 'Mock customer' } : { numberExists: /^155501/.test(url.searchParams.get('phone') ?? '') }); return
  }
  if (parts[2] === 'sessions' && ['capping', 'timelock'].includes(parts[4]) && method === 'GET') {
    if (!sessions.has(parts[3]) || (scoped !== undefined && scoped.session !== parts[3])) { json(res, 403, {}); return }
    const end = Math.floor(Date.now() / 1000) + 3600
    json(res, 200, parts[4] === 'capping' ? { totalQuota: 10, usedQuota: Number(process.env.MOCK_WAHA_QUOTA_USED ?? '0'), cycleEnd: end }
      : { isActive: process.env.MOCK_WAHA_TIMELOCK === '1', timeEnforcementEnds: end }); return
  }
  if (['/api/contacts/block', '/api/contacts/unblock'].includes(path) && method === 'POST') {
    const body = await read(req)
    if (!sessions.has(body.session) || (scoped !== undefined && scoped.session !== body.session)) { json(res, 403, {}); return }
    const phones = blockedBySession.get(body.session) ?? new Set<string>()
    blockedBySession.set(body.session, phones)
    if (path.endsWith('/unblock')) phones.delete(body.contactId)
    else phones.add(body.contactId)
    json(res, 200, {}); return
  }
  if (path === '/api/screenshot' && method === 'GET') {
    const session = url.searchParams.get('session') ?? ''
    const value = sessions.get(session)
    if (value === undefined || (scoped !== undefined && (!scoped.control || scoped.session !== session)) || value.status === 'WORKING') {
      json(res, 403, {}); return
    }
    res.writeHead(200, { 'Content-Type': 'image/png' }).end(png); return
  }
  const pathSession = sessions.get(parts[2])
  if (pathSession !== undefined && scoped?.control === true && scoped.session === pathSession.name && parts[3] === 'auth' && parts[4] === 'request-code' && method === 'POST') {
    const body = await read(req)
    if (pathSession.status !== 'SCAN_QR_CODE' || !/^155501\d{5}$/.test(body.phoneNumber)) { json(res, 409, {}); return }
    json(res, 200, { code: 'DEMO-CODE' }); return
  }
  if (parts[2] === 'sessions' && ['start', 'stop'].includes(parts[4]) && method === 'POST') {
    const session = sessions.get(parts[3])
    if (session === undefined || (scoped !== undefined && (!scoped.control || scoped.session !== session.name))) { json(res, 403, {}); return }
    session.status = parts[4] === 'stop' ? 'STOPPED' : session.me ? 'WORKING' : 'SCAN_QR_CODE'
    json(res, 200, { status: session.status })
    void push(session, 'session.status', { status: session.status }).catch(() => {})
    return
  }
  if (scoped?.control === true) { json(res, 403, {}); return }
  if (pathSession !== undefined && (scoped === undefined || scoped.session === pathSession.name)) {
    if (parts[3] === 'groups' && ['join-info', 'join'].includes(parts[4])) {
      const code = method === 'GET' ? url.searchParams.get('code') : (await read(req)).code
      if (typeof code !== 'string' || !/^[a-zA-Z0-9_-]{16,64}$/.test(code)) { json(res, 400, {}); return }
      if (parts[4] === 'join-info') { json(res, 200, { subject: 'Mock invited group', size: 12, testPng: png.toString('base64') }); return }
      const id = '155501234568@g.us'
      groupState.set(pathSession.name + ':' + id, { subject: 'Mock invited group', description: '', members: [], settings: {}, applicants: [], invite: code })
      json(res, 200, { id }); return
    }
    if (parts[3] === 'chats' && parts[5] === 'picture') { json(res, 200, { testPng: png.toString('base64') }); return }
    if (parts[3] === 'chats' && method === 'POST' && ['read','unread','archive','unarchive','pin','unpin'].some((op) => parts.at(-1) === op)) {
      json(res, 200, {}); return
    }
    if (parts[3] === 'contacts' && method === 'PUT') { await read(req); json(res, 200, {}); return }
    if (parts[3] === 'profile') {
      const profile = profiles.get(pathSession.name) ?? { name: 'Mock profile', status: 'Mock about' }
      if (method === 'GET') { json(res, 200, { ...profile, isBusiness: process.env.MOCK_WAHA_PERSONAL !== '1' }); return }
      if (scoped !== undefined && !scoped.send) { json(res, 403, {}); return }
      const body = await read(req)
      if (parts[4] === 'name') profile.name = body.name
      if (parts[4] === 'status') profile.status = body.status
      if (parts[4] === 'picture') profile.testPng = method === 'DELETE' ? undefined : png.toString('base64')
      profiles.set(pathSession.name, profile)
      json(res, 200, { success: true }); return
    }
    if (parts[3] === 'labels') {
      if (process.env.MOCK_WAHA_PERSONAL === '1') { json(res, 501, {}); return }
      const labels = labelsBySession.get(pathSession.name) ?? new Map()
      labelsBySession.set(pathSession.name, labels)
      if (!parts[4] && method === 'GET') { json(res, 200, [...labels.values()]); return }
      if (parts[4] === 'chats') {
        const key = pathSession.name + ':' + decodeURIComponent(parts[5])
        if (method === 'PUT') chatLabels.set(key, ((await read(req)).labels ?? []).map((item: { id: string }) => item.id))
        json(res, 200, (chatLabels.get(key) ?? []).map((id) => labels.get(id)).filter(Boolean)); return
      }
      if (parts[5] === 'chats' && method === 'GET') {
        const prefix = pathSession.name + ':'
        json(res, 200, [...chatLabels].filter(([key, values]) => key.startsWith(prefix) && values.includes(parts[4]))
          .map(([key]) => ({ id: key.slice(prefix.length) }))); return
      }
      if (method === 'POST' || method === 'PUT') {
        const body = await read(req); const id = parts[4] ?? randomUUID()
        labels.set(id, { id, name: body.name, color: body.color, type: 5 }); json(res, 200, labels.get(id)); return
      }
      if (method === 'DELETE') { labels.delete(parts[4]); json(res, 200, {}); return }
    }
    if (parts[3] === 'groups' && parts[4] === undefined && method === 'POST') {
      const body = await read(req); const id = String(Date.now()) + '@g.us'
      groupState.set(pathSession.name + ':' + id, { subject: body.name, description: '', members: [{ id: pathSession.me?.id ?? '', role: 'superadmin' },
        ...(body.participants ?? []).map((item: { id: string }) => ({ id: item.id, role: 'participant' }))], settings: {}, applicants: ['15550188888@c.us'], invite: randomUUID().replace(/-/g, '') })
      json(res, 201, { id }); return
    }
    if (parts[3] === 'groups' && parts[4] !== undefined) {
      const id = decodeURIComponent(parts[4]); const key = pathSession.name + ':' + id
      const group = groupState.get(key) ?? (id === '155501234567@g.us' ? { subject: 'Mock group', description: '',
        members: [{ id: pathSession.me?.id ?? '', role: process.env.MOCK_WAHA_GROUP_MEMBER === '1' ? 'participant' : 'superadmin' }],
        settings: {}, applicants: ['15550188888@c.us'], invite: 'MOCKGROUPINVITE' } : undefined)
      if (!group) { json(res, 404, {}); return }
      groupState.set(key, group)
      const op = parts[5]; const suffix = parts.at(-1) ?? ''
      if (method === 'GET') {
        if (suffix === 'v2') { json(res, 200, group.members); return }
        if (suffix === 'join-requests') { json(res, 200, group.applicants.map((requesterId) => ({ requesterId }))); return }
        if (suffix === 'invite-code') { json(res, 200, { code: group.invite }); return }
        if (op === 'settings') { json(res, 200, { adminsOnly: group.settings[suffix], newMembersApprovalRequired: group.settings[suffix] }); return }
        json(res, 200, { subject: group.subject, description: group.description }); return
      }
      const body = await read(req)
      if (op === 'subject') group.subject = body.subject
      if (op === 'description') group.description = body.description
      if (op === 'settings') group.settings[suffix] = Boolean(body.adminsOnly ?? body.newMembersApprovalRequired)
      if (suffix === 'revoke') group.invite = randomUUID().replace(/-/g, '')
      if (suffix === 'leave') { group.members = []; group.settings.left = true }
      for (const member of body.participants ?? []) {
        if (suffix === 'add' && !group.members.some((value) => value.id === member.id)) group.members.push({ id: member.id, role: 'participant' })
        if (suffix === 'remove') group.members = group.members.filter((value) => value.id !== member.id)
        if (suffix === 'approve' || suffix === 'reject') group.applicants = group.applicants.filter((value) => value !== member.id)
        const existing = group.members.find((value) => value.id === member.id)
        if (existing && (suffix === 'promote' || suffix === 'demote')) existing.role = suffix === 'promote' ? 'admin' : 'participant'
      }
      json(res, 200, true); return
    }
    if (parts[3] === 'presence') { json(res, 200, { presences: [{ lastKnownPresence: 'composing' }] }); return }
    if (parts[3] === 'events' && method === 'POST') {
      const body = await read(req); const id = 'fake-' + randomUUID()
      const payload = { id, fromMe: true, to: body.chatId, chatId: body.chatId, body: body.event?.name, timestamp: Math.floor(Date.now() / 1000) }
      history.set(pathSession.name, [...(history.get(pathSession.name) ?? []), payload]); json(res, 201, { id })
      void push(pathSession, 'message.any', payload).catch(() => {}); return
    }
    if (parts[3] === 'chats' && parts[5] === 'messages' && parts[6] !== undefined && (method === 'PUT' || method === 'DELETE')) {
      const id = decodeURIComponent(parts[6]); const chat = decodeURIComponent(parts[4])
      const row = (history.get(pathSession.name) ?? []).find((row) => row.id === id && row.chatId === chat)
      if (row === undefined || !row.fromMe) { json(res, 403, {}); return }
      row.body = method === 'PUT' ? (await read(req)).text : '[Revoked]'; if (method === 'DELETE') { row.hasMedia = false; row.type = 'revoked' }
      json(res, 200, {}); return
    }
  }
  if (parts[1] === 'api' && parts[3] === 'groups' && method === 'GET') {
    const session = parts[2]
    if (!sessions.has(session) || (scoped !== undefined && scoped.session !== session)) { json(res, 403, {}); return }
    const ids = new Set(['155501234567@g.us', ...(history.get(session) ?? []).map((row) => row.chatId)
      .filter((id) => typeof id === 'string' && id.endsWith('@g.us'))])
    for (const id of groupState.keys()) if (id.startsWith(session + ':')) ids.add(id.slice(session.length + 1))
    json(res, 200, [...ids].filter((id) => !groupState.get(session + ':' + id)?.settings.left)
      .map((id) => ({ id, name: groupState.get(session + ':' + id)?.subject ?? 'Mock group ' + id.split('@')[0] })))
    return
  }
  if (parts[1] === 'api' && (parts[3] === 'lids' || parts[3] === 'chats') && method === 'GET') {
    const session = parts[2]
    if (!sessions.has(session) || (scoped !== undefined && scoped.session !== session)) { json(res, 403, {}); return }
    if (parts[3] === 'lids') { json(res, 200, { lid: decodeURIComponent(parts[4]), pn: null }); return }
    const rows = history.get(session) ?? []
    const offset = Number(url.searchParams.get('offset') ?? 0)
    const limit = Number(url.searchParams.get('limit') ?? 50)
    if (parts[4] === undefined) {
      const chats = [...new Set(rows.map((row) => row.chatId))].map((id) => ({ id }))
      json(res, 200, chats.slice(offset, offset + limit)); return
    }
    const chat = decodeURIComponent(parts[4])
    const messages = rows.filter((row) => row.chatId === chat)
    if (parts[6] !== undefined) {
      const message = messages.find((row) => row.id === decodeURIComponent(parts[6]))
      json(res, message === undefined ? 404 : 200, message ?? {}); return
    }
    const after = Number(url.searchParams.get('filter.timestamp.gte') ?? 0)
    const before = Number(url.searchParams.get('filter.timestamp.lte') ?? Number.MAX_SAFE_INTEGER)
    json(res, 200, messages.filter((row) => row.timestamp >= after && row.timestamp <= before).slice(offset, offset + limit))
    return
  }
  if (path === '/api/sessions' && method === 'GET') {
    json(res, 200, [...sessions.values()].map(({ name, status }) => ({ name, status })))
    return
  }
  if (path === '/api/sessions' && method === 'POST') {
    const body = await read(req) as unknown as Session
    if (process.env.MOCK_WAHA_CORE === '1' && body.name !== 'default') {
      json(res, 422, { message: 'WAHA Core supports only the default session' }); return
    }
    if (sessions.has(body.name)) { json(res, 409, {}); return }
    const session = { ...body, status: 'SCAN_QR_CODE' }
    sessions.set(body.name, session)
    json(res, 201, { name: session.name, status: session.status }); return
  }
  if (['/api/sendSeen', '/api/reaction', '/api/star'].includes(path)) {
    const body = await read(req)
    json(res, sessions.has(body.session) && (scoped === undefined || scoped.session === body.session) ? 200 : 403, {})
    return
  }
  if (['/api/sendLocation', '/api/sendContactVcard', '/api/sendPoll', '/api/send/link-custom-preview', '/api/forwardMessage', '/api/sendText', '/api/sendImage', '/api/sendSticker', '/api/sendVideo', '/api/sendVoice', '/api/sendFile'].includes(path) && method === 'POST') {
    const body = await read(req)
    const session = sessions.get(body.session)
    if (scoped !== undefined && scoped.session !== body.session) { json(res, 403, {}); return }
    if (session?.status !== 'WORKING') { json(res, 422, {}); return }
    const id = 'fake-' + randomUUID()
    json(res, 201, { id })
    const payload = { id, fromMe: true, to: body.chatId, chatId: body.chatId,
      body: body.text ?? body.caption ?? body.title ?? body.poll?.name ?? body.contacts?.[0]?.fullName ??
        (history.get(session.name) ?? []).find((row) => row.id === body.messageId)?.body, timestamp: Math.floor(Date.now() / 1000) } as Record<string, any>
    if (path === '/api/sendPoll') payload.type = 'poll'
    if (path === '/api/sendSticker') payload.type = 'sticker'
    if (typeof body.reply_to === 'string') {
      const original = (history.get(session.name) ?? []).find((row) => row.id === body.reply_to && row.chatId === body.chatId)
      if (original !== undefined) payload.replyTo = { body: original.body, hasMedia: original.hasMedia }
    }
    if (typeof body.file?.data === 'string') {
      const file = randomUUID()
      files.set(file, { session: session.name, bytes: Buffer.from(body.file.data, 'base64'), type: body.file.mimetype })
      payload.hasMedia = true
      payload.media = { url: 'http://' + req.headers.host + '/api/files/' + file, mimetype: body.file.mimetype, filename: body.file.filename }
    }
    history.set(session.name, [...(history.get(session.name) ?? []), payload])
    void push(session, 'message.any', payload).catch(() => {})
    if (path === '/api/sendPoll') setTimeout(() => void push(session, 'poll.vote', { poll: { id }, vote: {
      from: '15550100002@c.us', selectedOptions: [body.poll.options[0]], timestamp: payload.timestamp + 1
    } }).catch(() => {}), 700)
    return
  }
  if (scoped !== undefined) { json(res, 403, {}); return }
  let session: Session | undefined
  if (parts[1] === 'api' && parts[2] === 'sessions') session = sessions.get(parts[3])
  else if (parts[1] === 'api' && parts[3] === 'auth' && parts[4] === 'qr') session = sessions.get(parts[2])
  else if (parts[1] === 'control') session = sessions.get(parts[2])
  if (session === undefined) { json(res, 404, {}); return }
  if (parts[1] === 'control' && method === 'POST') {
    const body = await read(req)
    if (parts[3] === 'scan') {
      const phone = String(body.phone ?? '15550100001')
      if (!/^155501\d{5}$/.test(phone)) { json(res, 400, {}); return }
      session.me = { id: phone + '@c.us' }
      session.status = 'WORKING'
      await push(session, 'session.status', { status: session.status })
    } else if (parts[3] === 'status') {
      session.status = String(body.status)
      await push(session, 'session.status', { status: session.status })
    } else if (parts[3] === 'event') {
      if (body.event === 'message.any' && body.payload != null) {
        const payload = { ...body.payload, chatId: body.payload.chatId ?? (body.payload.fromMe ? body.payload.to : body.payload.from) }
        history.set(session.name, [...(history.get(session.name) ?? []), payload])
      }
      await push(session, String(body.event), body.payload)
    } else { json(res, 404, {}); return }
    json(res, 200, {}); return
  }
  if (parts[4] === 'qr' && method === 'GET') {
    if (session.status !== 'SCAN_QR_CODE') { json(res, 409, {}); return }
    res.writeHead(200, { 'Content-Type': 'image/png' }).end(png); return
  }
  if (method === 'PUT') session.config = (await read(req)).config
  if (method === 'DELETE') sessions.delete(session.name)
  if (method === 'POST') {
    session.status = parts[4] === 'logout' ? 'STOPPED' : 'SCAN_QR_CODE'
    if (parts[4] === 'logout') delete session.me
  }
  json(res, 200, { name: session.name, status: session.status, me: session.me })
}

createServer((req, res) => {
  void handle(req, res).catch(() => json(res, 500, {}))
}).listen(Number(process.env.MOCK_WAHA_PORT ?? 8096), process.env.MOCK_WAHA_BIND ?? '127.0.0.1')
