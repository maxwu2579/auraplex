// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { readWahaDisplay } from './wahaDisplay'
import { createHash, createHmac, timingSafeEqual } from 'crypto'
import type { Config } from './config'
import { SendError } from './graph'
import type { WebhookBatch } from './webhook'
import type { WhatsAppProvider } from './provider'
import { FeatureError } from './wahaFeatures'

export interface WahaSession {
  status: string
  me?: { id?: string }
  config?: Record<string, unknown>
}

export function sessionName (workspace: string, owner: string): string {
  return (
    'huly-' +
    createHash('sha256')
      .update(JSON.stringify([workspace, owner]))
      .digest('hex')
      .slice(0, 32)
  )
}

export function verifyWahaSignature (raw: Buffer, signature: string, secret: string): boolean {
  if (secret === '' || !/^[a-f0-9]{128}$/i.test(signature)) return false
  const expected = createHmac('sha512', secret).update(raw).digest()
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
}

export class WahaKeyRejected extends Error {}

export class WahaClient implements WhatsAppProvider<string, string, WahaSession | undefined, void> {
  constructor (
    private readonly config: Config,
    private readonly request: typeof fetch = fetch
  ) {}

  private async call (path: string, method = 'GET', body?: unknown): Promise<Response> {
    const { wahaUrl, wahaApiKey } = this.config
    if (wahaUrl === undefined || wahaUrl === '' || wahaApiKey === undefined || wahaApiKey === '') {
      throw new SendError('UNCONFIGURED', 'WhatsApp 未配置，请联系管理员。')
    }
    const response = await this.request(new URL(path, wahaUrl), {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { 'X-Api-Key': wahaApiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    if ([401, 403].includes(response.status)) throw new WahaKeyRejected()
    return response
  }

  async feature<T = unknown>(path: string, method = 'GET', body?: unknown, missingUnsupported = false): Promise<T> {
    const response = await this.call(path, method, body)
    if (response.status === 501 || response.status === 405 || (missingUnsupported && response.status === 404)) {
      throw new FeatureError(422, 'Unsupported')
    }
    if (!response.ok) {
      throw new FeatureError(response.status === 429 ? 429 : 409, response.status === 429 ? 'TooFast' : 'Failed')
    }
    return (await response.json().catch(() => ({}))) as T
  }

  async optionalFeature<T>(path: string): Promise<T | undefined> {
    try {
      return await this.feature<T>(path, 'GET', undefined, true)
    } catch (err) {
      if (err instanceof FeatureError && err.code === 'Unsupported') return undefined
      throw err
    }
  }

  async screenshot (session: string): Promise<string> {
    const response = await this.call('/api/screenshot?' + new URLSearchParams({ session }).toString())
    if ([404, 405, 501].includes(response.status)) throw new FeatureError(422, 'Unsupported')
    const mime = response.headers.get('content-type')?.split(';')[0]
    if (!response.ok || response.body === null || !['image/png', 'image/jpeg'].includes(mime ?? '')) {
      await response.body?.cancel()
      throw new FeatureError(409, 'Failed')
    }
    const reader = response.body.getReader()
    let size = 0
    const chunks: Uint8Array[] = []
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 4 * 1024 * 1024) throw new FeatureError(413, 'Failed')
        chunks.push(value)
      }
    } finally {
      await reader.cancel().catch(() => {})
    }
    const bytes = Buffer.concat(chunks)
    if (
      mime === 'image/png'
        ? bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
        : bytes.subarray(0, 3).toString('hex') !== 'ffd8ff'
    ) {
      throw new FeatureError(409, 'Failed')
    }
    return 'data:' + mime + ';base64,' + bytes.toString('base64')
  }

  async createSessionKey (session: string, controlOnly = false): Promise<{ id: string, key: string }> {
    const result = await this.call('/api/keys', 'POST', {
      session,
      isAdmin: false,
      isActive: true,
      actions: {
        read: !controlOnly,
        send: !controlOnly,
        control: controlOnly,
        setting: false,
        app: false,
        delete: false
      }
    })
    if (!result.ok) throw new Error('WAHA key creation failed')
    const key = (await result.json()) as { id?: unknown, key?: unknown }
    if (typeof key.id !== 'string' || typeof key.key !== 'string' || key.id === '' || key.key === '') {
      throw new Error('Invalid WAHA key')
    }
    return { id: key.id, key: key.key }
  }

  async removeSessionKey (id: string): Promise<void> {
    const result = await this.call('/api/keys/' + encodeURIComponent(id), 'DELETE')
    if (!result.ok && result.status !== 404) throw new Error('WAHA key deletion failed')
  }

  async status (session: string): Promise<WahaSession | undefined> {
    const res = await this.call('/api/sessions/' + session)
    if (res.status === 404) return undefined
    if (!res.ok) throw new Error('WAHA unavailable')
    return (await res.json()) as WahaSession
  }

  async me (session: string): Promise<{ id?: string } | undefined> {
    const res = await this.call('/api/sessions/' + session + '/me')
    return res.ok ? (((await res.json()) as { id?: string } | null) ?? undefined) : undefined
  }

  async resolveLid (session: string, lid: string): Promise<string | undefined> {
    if (!/^\d+@lid$/.test(lid)) return undefined
    try {
      const res = await this.call('/api/' + session + '/lids/' + encodeURIComponent(lid))
      if (!res.ok) return undefined
      const { pn } = (await res.json()) as { pn?: string }
      return typeof pn === 'string' && /^\d+@c\.us$/.test(pn) ? pn : undefined
    } catch (err) {
      if (err instanceof WahaKeyRejected) throw err
      return undefined
    }
  }

  private sessionConfig (existing: Record<string, unknown> = {}): Record<string, unknown> {
    const webjs = existing.webjs as Record<string, unknown> | undefined
    return {
      ...existing,
      webjs: { ...webjs, tagsEventsOn: true },
      webhooks: [
        {
          url: this.config.wahaWebhookUrl ?? this.config.publicUrl + '/webhook/waha',
          events: ['message.any', 'message.ack', 'session.status', 'call.received', 'poll.vote'],
          retries: { policy: 'linear', delaySeconds: 2, attempts: 12 },
          hmac: { key: this.config.wahaWebhookSecret }
        }
      ]
    }
  }

  async checkConnection (): Promise<boolean> {
    try {
      return (await this.call('/api/server/version')).ok
    } catch {
      return false
    }
  }

  async refreshWebhook (session: string): Promise<void> {
    const existing = await this.status(session)
    if (existing === undefined) return
    const result = await this.call('/api/sessions/' + session, 'PUT', {
      name: session,
      config: this.sessionConfig(existing.config)
    })
    if (!result.ok) throw new Error('WAHA webhook update failed')
  }

  async messageMedia (session: string, chatId: string, id: string): Promise<unknown> {
    const result = await this.call(
      '/api/' +
        session +
        '/chats/' +
        encodeURIComponent(chatId) +
        '/messages/' +
        encodeURIComponent(id) +
        '?downloadMedia=true'
    )
    if (!result.ok) return undefined
    return ((await result.json()) as { media?: unknown }).media
  }

  async bind (session: string): Promise<void> {
    const existing = await this.status(session)
    if (existing === undefined) {
      const res = await this.call('/api/sessions', 'POST', { name: session, start: true, config: this.sessionConfig() })
      if (!res.ok) {
        const detail = (await res.text()).slice(0, 4000)
        if (/only.{0,60}(default|one session)|core.{0,60}(default|session)|default.{0,60}session/i.test(detail)) {
          throw new Error('SingleSession')
        }
        throw new Error('WAHA unavailable')
      }
    } else if (['FAILED', 'STOPPED'].includes(existing.status)) {
      const res = await this.call(
        '/api/sessions/' + session + '/' + (existing.status === 'FAILED' ? 'restart' : 'start'),
        'POST'
      )
      if (!res.ok && existing.status === 'FAILED') {
        const logout = await this.call('/api/sessions/' + session + '/logout', 'POST')
        if (logout.ok) {
          const start = await this.call('/api/sessions/' + session + '/start', 'POST')
          if (start.ok) return
        }
      }
      if (!res.ok) throw new Error('WAHA unavailable')
    }
  }

  async pairCode (session: string, phoneNumber: string): Promise<string> {
    const result = await this.feature<{ code?: unknown }>('/api/' + session + '/auth/request-code', 'POST', {
      phoneNumber
    })
    if (typeof result.code !== 'string' || !/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/i.test(result.code)) {
      throw new FeatureError(409, 'Failed')
    }
    return result.code.replace('-', '').toUpperCase()
  }

  async qr (session: string): Promise<string | undefined> {
    const res = await this.call('/api/' + session + '/auth/qr')
    if (!res.ok) return undefined
    const mime = res.headers.get('content-type')?.split(';')[0]
    if (mime === 'image/png') return Buffer.from(await res.arrayBuffer()).toString('base64')
    if (mime !== 'application/json') return undefined
    const { data, mimetype } = (await res.json()) as { data?: string, mimetype?: string }
    return mimetype === 'image/png' && typeof data === 'string' ? data : undefined
  }

  async disconnect (session: string): Promise<void> {
    const logout = await this.call('/api/sessions/' + session + '/logout', 'POST')
    if (!logout.ok && logout.status !== 404) throw new Error('WAHA unavailable')
    const remove = await this.call('/api/sessions/' + session, 'DELETE')
    if (!remove.ok && remove.status !== 404) throw new Error('WAHA unavailable')
  }

  async sendMedia (
    session: string,
    phone: string,
    bytes: Buffer,
    mime: string,
    filename: string,
    caption: string
  ): Promise<string> {
    const method =
      mime === 'image/jpeg'
        ? 'sendImage'
        : mime.startsWith('video/')
          ? 'sendVideo'
          : mime.startsWith('audio/')
            ? 'sendVoice'
            : 'sendFile'
    const response = await this.call('/api/' + method, 'POST', {
      session,
      chatId: phone.endsWith('@g.us') ? phone : phone + '@c.us',
      caption,
      file: { data: bytes.toString('base64'), mimetype: mime, filename },
      ...(method === 'sendVideo' || method === 'sendVoice' ? { convert: true } : {})
    })
    if (!response.ok) throw new SendError('WAHA_SEND', '附件发送失败，请检查连接。')
    const { id } = (await response.json()) as { id?: string }
    if (typeof id !== 'string' || id === '') throw new SendError('WAHA_SEND', '附件发送状态未确认。')
    return id
  }

  async groups (session: string): Promise<Array<{ id: string, name: string }>> {
    const result = await this.call(
      '/api/' + session + '/groups?' + new URLSearchParams({ limit: '100', exclude: 'participants' }).toString()
    )
    if (!result.ok) throw new Error('WAHA groups unavailable')
    const response = (await result.json()) as
      | Array<{ id?: unknown, name?: string, subject?: string }>
      | Record<string, { id?: unknown, name?: string, subject?: string }>
    return Object.values(response).flatMap((group) => {
      const id =
        typeof group.id === 'string' ? group.id : (group.id as { _serialized?: string } | undefined)?._serialized
      if (id === undefined || !/^[0-9-]{5,40}@g\.us$/.test(id)) return []
      return [{ id, name: String(group.name ?? group.subject ?? id).slice(0, 160) }]
    })
  }

  async historyChats (session: string, offset: number, limit: number): Promise<Array<{ id: string }>> {
    const res = await this.call(
      '/api/' +
        session +
        '/chats?' +
        new URLSearchParams({
          offset: String(offset),
          limit: String(limit),
          sortBy: 'messageTimestamp',
          sortOrder: 'desc'
        }).toString()
    )
    if (!res.ok) throw new Error('WAHA chats unavailable')
    const rows: unknown = await res.json()
    if (!Array.isArray(rows)) throw new Error('Invalid WAHA chats')
    return rows
  }

  async historyMessages (
    session: string,
    chat: string,
    after: number,
    before: number,
    offset: number,
    limit: number
  ): Promise<Array<Record<string, unknown>>> {
    const res = await this.call(
      '/api/' +
        session +
        '/chats/' +
        encodeURIComponent(chat) +
        '/messages?' +
        new URLSearchParams({
          offset: String(offset),
          limit: String(limit),
          downloadMedia: 'false',
          'filter.timestamp.gte': String(after),
          'filter.timestamp.lte': String(before)
        }).toString()
    )
    if (!res.ok) throw new Error('WAHA history unavailable')
    const rows: unknown = await res.json()
    if (!Array.isArray(rows)) throw new Error('Invalid WAHA history')
    return rows
  }

  async send (session: string, phone: string, text: string): Promise<string> {
    const res = await this.call('/api/sendText', 'POST', {
      session,
      chatId: phone.endsWith('@g.us') ? phone : phone + '@c.us',
      text,
      linkPreview: false
    })
    if (!res.ok) throw new SendError('WAHA_SEND', '发送失败，请检查号码或重新扫码连接。')
    const { id } = (await res.json()) as { id?: string }
    if (typeof id !== 'string' || id === '') throw new SendError('WAHA_SEND', '发送状态未确认，请检查手机。')
    return id
  }
}

export function parseWahaEvent (
  event: string,
  session: string,
  ownPhone: string,
  payload: Record<string, unknown>
): WebhookBatch {
  const result: WebhookBatch = { messages: [], statuses: [] }
  if (typeof payload.id !== 'string' || payload.id === '') return result
  const outgoing = payload.fromMe === true
  const peer = payload.chatId ?? (outgoing && payload.to != null ? payload.to : payload.from)
  const phone =
    typeof peer === 'string'
      ? (peer.match(/^(\d+)@c\.us$/)?.[1] ?? (/^\d+@lid$/.test(peer) ? peer : undefined))
      : undefined
  if (phone === undefined || phone === ownPhone) return result
  if (event === 'message.ack') {
    const names: Record<string, 'sent' | 'delivered' | 'read' | 'failed'> = {
      SERVER: 'sent',
      DEVICE: 'delivered',
      READ: 'read',
      PLAYED: 'read',
      ERROR: 'failed'
    }
    const status =
      names[String(payload.ackName)] ??
      ({ 1: 'sent', 2: 'delivered', 3: 'read', 4: 'read' } as const)[Number(payload.ack) as 1 | 2 | 3 | 4]
    if (outgoing && status !== undefined) {
      result.statuses.push({ session, phoneNumberId: ownPhone, wamid: payload.id, status })
    }
    return result
  }
  if (event === 'call.received' && !outgoing && payload.isGroup !== true) {
    const timestamp = Number(payload.timestamp) * 1000
    if (Number.isFinite(timestamp) && timestamp > 0) {
      result.messages.push({
        session,
        outgoing: false,
        phoneNumberId: ownPhone,
        wamid: 'call:' + payload.id,
        phone,
        name: phone,
        content: '[WhatsApp 来电 / Incoming call]',
        timestamp
      })
    }
    return result
  }
  if (event !== 'message' && event !== 'message.any') return result
  const media = payload.media as Record<string, unknown> | undefined
  const placeholder = mediaPlaceholder(media?.mimetype)
  const body = typeof payload.body === 'string' ? payload.body : ''
  const content = payload.hasMedia === true ? [body, placeholder].filter(Boolean).join(' ') : body
  const timestamp = Number(payload.timestamp) * 1000
  if (content === '' || !Number.isFinite(timestamp) || timestamp <= 0) return result
  result.messages.push({
    session,
    outgoing,
    phoneNumberId: ownPhone,
    wamid: payload.id,
    phone,
    name: phone.endsWith('@lid') ? 'WhatsApp · ' + phone.slice(-8, -4) : phone,
    content,
    timestamp,
    ...readWahaDisplay(payload)
  })
  return result
}

/** Auraplex: the text shown for a media message without a caption, by file type. */
export function mediaPlaceholder (mimetype: unknown): string {
  const type = typeof mimetype === 'string' ? mimetype.split('/')[0] : ''
  return type === 'image' ? '[图片]' : type === 'video' ? '[视频]' : type === 'audio' ? '[语音]' : '[文件]'
}
