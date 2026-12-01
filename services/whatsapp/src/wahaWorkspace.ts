// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Response } from 'express'
import type { Doc, WorkspaceUuid } from '@hcengineering/core'
import type { ConnectionStore } from './integrations'
import { manageLabels } from './wahaLabels'
import { manageGroup } from './wahaGroups'
import { avatar } from './wahaAvatar'
import type { Config } from './config'
import { WahaClient, sessionName } from './waha'
import { denied, FeatureError, field, invalid, messagePath, Pacing, phoneNumber, supports, unsupported, wahaEngine } from './wahaFeatures'

export interface CheckableCard extends Doc { mobile?: string, phone?: string, whatsappExists?: boolean, whatsappCheckedOn?: number }

type Entry = NonNullable<Awaited<ReturnType<ConnectionStore['get']>>>
interface Access {
  entry: Entry
  settings: Config
  workspace: WorkspaceUuid
  phone: (channel: string) => Promise<string | undefined>
  addressBook: (channel: string) => Promise<{ name: string, phone: string } | undefined>
  checkCard: (id: string, check: (phone: string) => Promise<boolean>) => Promise<{ exists: boolean }>
  change: (id: string, content: string, revoke: boolean) => Promise<void>
}

const reads = new Set(['capabilities', 'presence', 'pollResults', 'avatar', 'chatState', 'about'])
const paces = new Pacing()
interface Poll { chatId: string, options: string[], votes: Map<string, { at: number, selected: string[] }> }
const polls = new Map<string, Poll>()

export function acceptPollVote (session: string, payload: any): void {
  const poll = polls.get(session + ':' + payload?.poll?.id)
  const { from, timestamp, selectedOptions } = payload?.vote ?? {}
  if (poll === undefined || typeof from !== 'string' || !Number.isFinite(timestamp) || !Array.isArray(selectedOptions)) return
  if ((poll.votes.get(from)?.at ?? 0) > timestamp || (!poll.votes.has(from) && poll.votes.size >= 500)) return
  poll.votes.set(from, { at: timestamp, selected: selectedOptions.filter((item) => poll.options.includes(item)) })
}

export function registerWahaWorkspace (
  app: import('express').Express,
  store: ConnectionStore,
  request: typeof fetch,
  context: (res: Response, write: boolean) => Promise<Access>
): void {
  app.post('/api/workspace-feature', (req, res) => {
    void (async () => {
      const input = req.body
      if (input == null || typeof input !== 'object' || Array.isArray(input)) return invalid()
      if ('employee' in input || 'session' in input || 'owner' in input) return denied()
      const op = field(input.op)
      const { entry, settings, workspace, phone, change, addressBook, checkCard } = await context(res, !reads.has(op) && !(op === 'labels' && ['status', 'chat', 'match'].includes(input.action)))
      const session = sessionName(workspace, entry.socialId)
      const engine = await wahaEngine(new WahaClient(settings, request), session)
      if (op === 'capabilities') { res.json({ engine }); return }
      if (op === 'chatState') {
        res.json({ archived: Object.keys(entry.data?.wahaArchived ?? {}), unread: Object.keys(entry.data?.wahaUnread ?? {}) })
        return
      }
      if (!supports(engine, op)) return unsupported()

      const value = await store.wahaRequest(entry, settings, request, async (scoped) => {
        const api = new WahaClient(scoped, request)
        const chat = async (value: unknown, group: unknown): Promise<string> => {
          if (group !== undefined) {
            const id = field(group)
            if (!/^[0-9-]{5,40}@g\.us$/.test(id) || !(await api.groups(session)).some((row) => row.id === id)) return denied()
            return id
          }
          const number = await phone(field(value, 512))
          if (number === undefined || number === entry.data?.wahaPhone) return denied()
          return number + '@c.us'
        }
        const check = async (number: string): Promise<boolean> => {
          paces.reserve(workspace + ':number-check', 1000)
          const result = await api.feature<{ numberExists?: boolean }>('/api/contacts/check-exists?' + new URLSearchParams({ session, phone: number }))
          if (typeof result.numberExists !== 'boolean') throw new FeatureError(409, 'Failed')
          return result.numberExists
        }
        if (op === 'checkCard') return await checkCard(field(input.card, 512), check)
        if (op === 'labels') return { labels: await manageLabels(api, session, entry.data?.wahaLabelsEnabled === true, input,
          async () => await chat(input.channel, input.group), async (enabled) => await store.saveWahaHistory(entry, { wahaLabelsEnabled: enabled }),
          () => paces.reserve(session + ':outgoing', 1000)) }
        if (op === 'manageGroup') return { group: await manageGroup(api, session, String(entry.data?.wahaPhone ?? ''), input,
          addressBook, () => paces.reserve(session + ':outgoing', 1000)) }
        const chatId = await chat(input.channel, input.group)
        const base = '/api/' + session
        const chatPath = base + '/chats/' + encodeURIComponent(chatId)
        const args = { session, chatId }
        const send = async (path: string, data: object): Promise<unknown> => {
          paces.reserve(session + ':outgoing', 1000)
          return await api.feature(path, 'POST', data)
        }
        const message = async (): Promise<{ id: string, timestamp?: number, fromMe?: boolean }> => {
          const id = field(input.id, 300)
          const result = await api.feature<{ id?: string, fromMe?: boolean, timestamp?: number, from?: string, to?: string }>(messagePath(chatPath, id))
          if (result.id !== id || !(id.includes('_' + chatId + '_') || result.from === chatId || result.to === chatId)) return denied()
          return { ...result, id }
        }
        switch (op) {
          case 'about': {
            const result = await api.feature<{ about?: unknown }>('/api/contacts/about?' + new URLSearchParams({ session, contactId: chatId }))
            return { about: typeof result.about === 'string' ? result.about.slice(0, 400) : undefined }
          }
          case 'checkContact':
            return { exists: await check(chatId.split('@')[0]) }
          case 'saveContact': {
            const person = await addressBook(field(input.channel, 512))
            if (person === undefined) return denied()
            paces.reserve(session + ':outgoing', 1000)
            await api.feature(base + '/contacts/' + encodeURIComponent(chatId), 'PUT', { firstName: person.name, lastName: '' })
            return {}
          }
          case 'avatar':
            return { image: await avatar(api, request, session + ':' + chatId, chatPath + '/picture', engine === 'MOCK') }
          case 'seen':
          case 'unread':
          case 'archive': {
            const enabled = input.enabled !== false
            const path = op === 'seen' ? '/messages/read' : op === 'unread' ? '/unread' : enabled ? '/archive' : '/unarchive'
            await api.feature(chatPath + path, 'POST', {})
            if (input.group === undefined) await store.setWahaChatFlag(entry, op === 'archive' ? 'wahaArchived' : 'wahaUnread',
              field(input.channel, 512), op !== 'seen' && enabled)
            return {}
          }
          case 'pin': {
            const item = await message()
            paces.reserve(session + ':outgoing', 1000)
            await api.feature(messagePath(chatPath, item.id) + (input.enabled === false ? '/unpin' : '/pin'), 'POST', { duration: 86400 })
            return {}
          }
          case 'presence': {
            const path = base + '/presence/' + encodeURIComponent(chatId)
            if (input.subscribe === true) {
              paces.reserve(session + ':presence', 2000)
              await api.feature(path + '/subscribe', 'POST', {})
            }
            const response = await api.feature<{ presences?: Array<{ lastKnownPresence?: string }> }>(path)
            return { presence: response.presences?.[0]?.lastKnownPresence }
          }
          case 'reply':
            return await send('/api/sendText', { ...args, text: field(input.text, 4096), reply_to: (await message()).id })
          case 'reaction':
            return await send('/api/reaction', { ...args, messageId: (await message()).id, reaction: field(input.text, 18) })
          case 'forward':
            return await send('/api/forwardMessage', { session, chatId: await chat(input.destination, input.destinationGroup), messageId: (await message()).id })
          case 'edit':
          case 'revoke': {
            const item = await message()
            const age = Date.now() - Number(item.timestamp) * 1000
            if (item.fromMe !== true || !Number.isFinite(age) || age < 0 || age > (op === 'edit' ? 15 * 60000 : 2 * 86400000)) return denied()
            paces.reserve(session + ':outgoing', 1000)
            const text = op === 'edit' ? field(input.text, 4096) : '（已撤回 / Revoked）'
            await api.feature(messagePath(chatPath, item.id), op === 'edit' ? 'PUT' : 'DELETE', op === 'edit' ? { text } : undefined)
            if (input.group === undefined) await change(item.id, text, op === 'revoke')
            return {}
          }
          case 'star':
            await api.feature('/api/star', 'PUT', { ...args, messageId: (await message()).id, star: input.enabled !== false })
            return {}
          case 'location': {
            const latitude = Number(input.latitude)
            const longitude = Number(input.longitude)
            if (input.latitude === '' || input.longitude === '' || input.latitude == null || input.longitude == null ||
              !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return invalid()
            return await send('/api/sendLocation', { ...args, latitude, longitude, title: field(input.text) })
          }
          case 'contact': {
            const person = await addressBook(field(input.destination, 512))
            if (person === undefined) return denied()
            return await send('/api/sendContactVcard', { ...args, contacts: [{
              fullName: person.name, phoneNumber: '+' + person.phone, whatsappId: person.phone
            }] })
          }
          case 'poll': {
            if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 12) return invalid()
            const options: string[] = input.options.map((value: unknown) => field(value, 100))
            if (new Set(options).size !== options.length) return invalid()
            const result = await send('/api/sendPoll', { ...args, poll: { name: field(input.text), options, multipleAnswers: false } }) as { id?: string }
            if (typeof result?.id !== 'string') throw new FeatureError(409, 'Failed')
            if (polls.size >= 1000) { const first = polls.keys().next(); if (!first.done) polls.delete(first.value) }
            polls.set(session + ':' + result.id, { chatId, options, votes: new Map() })
            return { id: result.id }
          }
          case 'pollResults': {
            const poll = polls.get(session + ':' + field(input.id, 300))
            return { results: poll?.chatId !== chatId ? [] : poll.options.map((option) => ({
              option, count: [...poll.votes.values()].filter((vote) => vote.selected.includes(option)).length
            })) }
          }
          case 'event': {
            const startTime = Math.floor(Number(input.at) / 1000)
            if (!Number.isSafeInteger(startTime) || startTime <= Date.now() / 1000) return invalid()
            return await send(base + '/events', { chatId, event: {
              name: field(input.text), startTime, location: { name: field(input.address) }
            } })
          }
          default:
            return invalid()
        }
      })
      // Upstream payloads may contain media URLs. Only allow the fields used by the UI.
      const result = value as { id?: unknown, presence?: unknown, results?: unknown, image?: string, about?: string, exists?: boolean, group?: object, labels?: object }
      res.json({
        id: typeof result?.id === 'string' && /^[\w@.:-]{1,300}$/.test(result.id) ? result.id : undefined,
        presence: ['online', 'available', 'typing', 'composing'].includes(String(result?.presence)) ? result.presence : undefined,
        image: result?.image,
        about: result?.about,
        exists: result?.exists,
        group: result?.group,
        labels: result?.labels,
        results: Array.isArray(result?.results) ? result.results : undefined
      })
    })().catch((err) => {
      if (err instanceof FeatureError) res.status(err.status).json({ code: err.code })
      else res.status(503).json({ code: 'Unavailable' })
    })
  })
}
