// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { createHash } from 'node:crypto'
import type { Response } from 'express'
import type { Doc, WorkspaceUuid } from '@hcengineering/core'
import type { ConnectionStore } from './integrations'
import { manageLabels } from './wahaLabels'
import { manageGroup } from './wahaGroups'
import { avatar } from './wahaAvatar'
import type { WhatsappMessageDisplay } from '@hcengineering/whatsapp'
import { inspectLink, outboundLink } from './wahaLinkPreview'
import type { WahaMedia } from './wahaMedia'
import { validImage } from './wahaProfile'
import { applyProfile, readProfile, type ProfileTemplate } from './wahaProfile'
import { groupInvite } from './wahaInvite'
import { quotaStatus, withinNewChatQuota } from './wahaQuota'
import { updateGroupDisplay } from './wahaDisplay'
import type { Config } from './config'
import { WahaClient, sessionName } from './waha'
import {
  denied,
  FeatureError,
  field,
  invalid,
  messagePath,
  Pacing,
  phoneNumber,
  supports,
  unsupported,
  wahaEngine
} from './wahaFeatures'

export interface CheckableCard extends Doc {
  mobile?: string
  phone?: string
  whatsappExists?: boolean
  whatsappCheckedOn?: number
}

type Entry = NonNullable<Awaited<ReturnType<ConnectionStore['get']>>>
interface Access {
  entry: Entry
  settings: Config
  workspace: WorkspaceUuid
  phone: (channel: string) => Promise<string | undefined>
  customerTags: (channel: string, labels?: string[]) => Promise<string[]>
  addressBook: (channel: string) => Promise<{ name: string, phone: string } | undefined>
  checkCard: (id: string, check: (phone: string) => Promise<boolean>) => Promise<{ exists: boolean }>
  recordSend: (id: string, phone: string, content: string, display?: WhatsappMessageDisplay) => Promise<void>
  profileTemplate?: ProfileTemplate
  employeeName: () => Promise<string>
  media: WahaMedia
  canBlock: boolean
  audit: (action: string) => Promise<void>
  annotate: (id: string, display: WhatsappMessageDisplay) => Promise<void>
  change: (id: string, content: string, revoke: boolean) => Promise<void>
}

const reads = new Set([
  'stickers',
  'stickerImage',
  'inspectLink',
  'profile',
  'inviteInfo',
  'blockState',
  'quota',
  'capabilities',
  'presence',
  'pollResults',
  'avatar',
  'chatState',
  'about'
])
const paces = new Pacing()
interface Poll {
  id: string
  chatId: string
  options: string[]
  votes: Record<string, { at: number, selected: number[] }>
}
const storedPolls = (value: unknown): Poll[] => (Array.isArray(value) ? value : [])

export async function acceptPollVote (store: ConnectionStore, entry: Entry, payload: any): Promise<void> {
  const id = payload?.poll?.id
  const { from, timestamp, selectedOptions } = payload?.vote ?? {}
  if (
    typeof id !== 'string' ||
    typeof from !== 'string' ||
    !Number.isFinite(timestamp) ||
    !Array.isArray(selectedOptions)
  ) {
    return
  }
  const voter = createHash('sha256').update(from).digest('hex').slice(0, 24)
  await store.mutateWahaData(entry, (data) => {
    const polls = storedPolls(data.wahaPolls)
    const poll = polls.find((row) => row.id === id)
    if (
      poll === undefined ||
      (poll.votes[voter]?.at ?? 0) > timestamp ||
      (poll.votes[voter] === undefined && Object.keys(poll.votes).length >= 250)
    ) {
      return undefined
    }
    poll.votes[voter] = {
      at: timestamp,
      selected: poll.options.flatMap((option, index) => (selectedOptions.includes(option) ? [index] : []))
    }
    return { wahaPolls: polls }
  })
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
      const {
        entry,
        settings,
        workspace,
        phone,
        change,
        addressBook,
        checkCard,
        customerTags,
        recordSend,
        annotate,
        audit,
        canBlock,
        profileTemplate,
        employeeName,
        media
      } = await context(res, !reads.has(op) && !(op === 'labels' && ['status', 'chat', 'match'].includes(input.action)))
      const session = sessionName(workspace, entry.socialId)
      const admin = new WahaClient(settings, request)
      const engine = await wahaEngine(admin, session)
      if (op === 'capabilities') {
        res.json({ engine, polls: storedPolls(entry.data?.wahaPolls).map((poll) => poll.id) })
        return
      }
      if (op === 'chatState') {
        res.json({
          archived: Object.keys(entry.data?.wahaArchived ?? {}),
          unread: Object.keys(entry.data?.wahaUnread ?? {})
        })
        return
      }
      const blocked = Object.keys(entry.data?.wahaBlocked ?? {}).filter((n) => /^[1-9]\d{6,14}$/.test(n))
      if (op === 'blockState') {
        res.json({ blocked, canBlock, available: supports(engine, 'block') })
        return
      }
      if (
        op !== 'quota' &&
        !supports(
          engine,
          op === 'inviteInfo'
            ? 'joinInvite'
            : op === 'applyProfile'
              ? 'profile'
              : op === 'inspectLink'
                ? 'customPreview'
                : ['stickers', 'stickerImage'].includes(op)
                    ? 'stickerSend'
                    : op
        )
      ) {
        return unsupported()
      }

      const value = await store.wahaRequest(entry, settings, request, async (scoped) => {
        const api = new WahaClient(scoped, request)
        const chat = async (value: unknown, group: unknown): Promise<string> => {
          if (group !== undefined) {
            const id = field(group)
            if (!/^[0-9-]{5,40}@g\.us$/.test(id) || !(await api.groups(session)).some((row) => row.id === id)) {
              return denied()
            }
            return id
          }
          const number = await phone(field(value, 512))
          if (number === undefined || number === entry.data?.wahaPhone) return denied()
          return number + '@c.us'
        }
        const check = async (number: string): Promise<boolean> => {
          paces.reserve(workspace + ':number-check', 1000)
          const result = await api.feature<{ numberExists?: boolean }>(
            '/api/contacts/check-exists?' + new URLSearchParams({ session, phone: number }).toString()
          )
          if (typeof result.numberExists !== 'boolean') throw new FeatureError(409, 'Failed')
          return result.numberExists
        }
        const recent = Array.isArray(entry.data?.wahaStickers)
          ? (entry.data.wahaStickers as string[]).filter((id) => /^sticker-[a-f0-9]{64}$/.test(id)).slice(0, 20)
          : []
        if (op === 'stickers') return { stickers: recent }
        const recentSticker = async (): Promise<Buffer> => {
          const id = field(input.stickerId, 80)
          if (!recent.includes(id)) return denied()
          const bytes = await media.read(session, id)
          if (bytes === undefined) return invalid()
          return bytes
        }
        if (op === 'stickerImage') {
          return { image: 'data:image/webp;base64,' + (await recentSticker()).toString('base64') }
        }
        if (op === 'inspectLink') {
          paces.reserve(session + ':link-preview', 1000)
          const preview = await inspectLink(session, input.url)
          await audit('prepared a link preview')
          return { preview }
        }
        if (op === 'profile') {
          const profile = await readProfile(api, request, session, engine === 'MOCK')
          await audit('read own profile')
          return { profile: { ...profile, hasTemplate: profileTemplate !== undefined } }
        }
        if (op === 'applyProfile') {
          if (profileTemplate === undefined) return invalid()
          paces.reserve(session + ':outgoing', 2000)
          await applyProfile(api, session, profileTemplate, await employeeName())
          await audit('applied company profile')
          return {}
        }
        if (op === 'inviteInfo' || op === 'joinInvite') {
          const invite = await groupInvite(api, request, session, input, engine === 'MOCK')
          await audit(op === 'joinInvite' ? 'joined group by invitation' : 'previewed group invitation')
          return { invite }
        }
        if (op === 'block') {
          if (!canBlock) return denied()
          if (typeof input.enabled !== 'boolean') return invalid()
          const number =
            input.channel === undefined
              ? phoneNumber(input.phone)
              : (await chat(input.channel, undefined)).split('@')[0]
          if (number === entry.data?.wahaPhone || (input.enabled === false && !blocked.includes(number))) {
            return denied()
          }
          paces.reserve(session + ':outgoing', 1000)
          await api.feature(
            input.enabled === true ? '/api/contacts/block' : '/api/contacts/unblock',
            'POST',
            { session, contactId: number + '@c.us' },
            true
          )
          await store.mutateWahaData(entry, (data) => {
            const next = { ...data.wahaBlocked }
            if (input.enabled === true) next[number] = true
            // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
            else delete next[number]
            return { wahaBlocked: next }
          })
          await audit(input.enabled === true ? 'blocked contact' : 'unblocked contact')
          return {}
        }
        if (op === 'quota') {
          const target = input.channel === undefined ? undefined : await chat(input.channel, undefined)
          const quota = await quotaStatus(admin, api, session, target)
          if (target === undefined) await audit('read outreach quota')
          return { quota }
        }
        if (op === 'checkCard') return await checkCard(field(input.card, 512), check)
        if (op === 'labels') {
          return {
            labels: await manageLabels(
              api,
              session,
              entry.data?.wahaLabelsEnabled === true,
              input,
              async () => await chat(input.channel, input.group),
              async (enabled) => {
                await store.saveWahaHistory(entry, { wahaLabelsEnabled: enabled })
              },
              () => {
                paces.reserve(session + ':outgoing', 1000)
              },
              async (labels) => await customerTags(field(input.channel, 512), labels)
            )
          }
        }
        if (op === 'manageGroup') {
          return {
            group: await manageGroup(api, session, String(entry.data?.wahaPhone ?? ''), input, addressBook, () => {
              paces.reserve(session + ':outgoing', 1000)
            })
          }
        }
        const chatId = await chat(input.channel, input.group)
        const base = '/api/' + session
        const chatPath = base + '/chats/' + encodeURIComponent(chatId)
        const args = { session, chatId }
        const display = async (id: string, patch: WhatsappMessageDisplay): Promise<void> => {
          if (input.group === undefined) await annotate(id, patch)
          else {
            await store.mutateWahaData(entry, (data) => ({
              wahaGroupMessageDisplay: updateGroupDisplay(data.wahaGroupMessageDisplay ?? [], chatId, id, patch)
            }))
          }
        }
        const send = async (
          path: string,
          data: object,
          summary?: string,
          metadata?: WhatsappMessageDisplay,
          optional = false
        ): Promise<{ id?: string }> => {
          paces.reserve(session + ':outgoing', 1000)
          const target = (data as { chatId?: string }).chatId ?? chatId
          const value = await withinNewChatQuota(
            admin,
            api,
            session,
            target,
            async () => await api.feature<{ id?: string }>(path, 'POST', data, optional)
          )
          if (summary !== undefined && chatId.endsWith('@c.us') && typeof value?.id === 'string') {
            await recordSend(value.id, chatId.split('@')[0], summary, metadata).catch(() => {})
          } else if (input.group !== undefined && metadata !== undefined && typeof value?.id === 'string') {
            await display(value.id, metadata)
          }
          return value
        }
        const message = async (): Promise<{
          id: string
          timestamp?: number
          fromMe?: boolean
          body?: string
          hasMedia?: boolean
        }> => {
          const id = field(input.id, 300)
          const result = await api.feature<{
            id?: string
            fromMe?: boolean
            timestamp?: number
            from?: string
            to?: string
            body?: string
            hasMedia?: boolean
          }>(messagePath(chatPath, id))
          if (
            result.id !== id ||
            !(id.includes('_' + chatId + '_') || result.from === chatId || result.to === chatId)
          ) {
            return denied()
          }
          return { ...result, id }
        }
        switch (op) {
          case 'stickerSend': {
            const bytes =
              input.stickerId !== undefined ? await recentSticker() : validImage(input.data, 'image/webp', 500 * 1024)
            const result = await send(
              '/api/sendSticker',
              { ...args, file: { mimetype: 'image/webp', data: bytes.toString('base64') } },
              '[贴纸 / Sticker]',
              { sticker: true },
              true
            )
            const key = 'sticker-' + createHash('sha256').update(bytes).digest('hex')
            await media
              .write(session, key, bytes, { mimetype: 'image/webp', filename: 'sticker.webp' })
              .then(async () => {
                await store.mutateWahaData(entry, (data) => {
                  const items = Array.isArray(data.wahaStickers) ? (data.wahaStickers as string[]) : []
                  const others = items.filter((id) => id !== key)
                  return { wahaStickers: [key, ...others.slice(0, 19)] }
                })
              })
              .catch(() => {})
            for (const id of recent.filter((id) => id !== key).slice(19)) await media.remove(session, id)
            await audit('sent sticker')
            return result
          }
          case 'customPreview': {
            const text = field(input.text, 4096)
            const preview = await outboundLink(session, input)
            const result = await send(
              '/api/send/link-custom-preview',
              { ...args, text, preview, linkPreviewHighQuality: false },
              text,
              undefined,
              true
            )
            await audit('sent custom link preview')
            return result
          }
          case 'about': {
            const result = await api.feature<{ about?: unknown }>(
              '/api/contacts/about?' + new URLSearchParams({ session, contactId: chatId }).toString()
            )
            return { about: typeof result.about === 'string' ? result.about.slice(0, 400) : undefined }
          }
          case 'checkContact':
            return { exists: await check(chatId.split('@')[0]) }
          case 'saveContact': {
            const person = await addressBook(field(input.channel, 512))
            if (person === undefined) return denied()
            paces.reserve(session + ':outgoing', 1000)
            await api.feature(base + '/contacts/' + encodeURIComponent(chatId), 'PUT', {
              firstName: person.name,
              lastName: ''
            })
            return {}
          }
          case 'avatar':
            return {
              image: await avatar(api, request, session + ':' + chatId, chatPath + '/picture', engine === 'MOCK')
            }
          case 'seen':
          case 'unread':
          case 'archive': {
            const enabled = input.enabled !== false
            const path =
              op === 'seen' ? '/messages/read' : op === 'unread' ? '/unread' : enabled ? '/archive' : '/unarchive'
            await api.feature(chatPath + path, 'POST', {})
            if (input.group === undefined) {
              await store.setWahaChatFlag(
                entry,
                op === 'archive' ? 'wahaArchived' : 'wahaUnread',
                field(input.channel, 512),
                op !== 'seen' && enabled
              )
            }
            return {}
          }
          case 'pin': {
            const item = await message()
            paces.reserve(session + ':outgoing', 1000)
            await api.feature(messagePath(chatPath, item.id) + (input.enabled === false ? '/unpin' : '/pin'), 'POST', {
              duration: 86400
            })
            const pinnedOn = Date.now()
            await display(item.id, { pinnedOn, pinnedUntil: input.enabled === false ? 0 : pinnedOn + 86_400_000 })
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
          case 'reply': {
            const original = await message()
            const text = field(input.text, 4096)
            const originalText = typeof original.body === 'string' ? original.body.trim().slice(0, 240) : ''
            const quote = originalText !== '' ? originalText : original.hasMedia === true ? '📎' : '…'
            return await send('/api/sendText', { ...args, text, reply_to: original.id, linkPreview: false }, text, {
              quote
            })
          }
          case 'reaction': {
            const item = await message()
            const reaction = input.text === '' ? '' : field(input.text, 18)
            paces.reserve(session + ':outgoing', 1000)
            await api.feature('/api/reaction', 'PUT', { session, messageId: item.id, reaction })
            await display(item.id, { reaction })
            return {}
          }
          case 'forward':
            return await send('/api/forwardMessage', {
              session,
              chatId: await chat(input.destination, input.destinationGroup),
              messageId: (await message()).id
            })
          case 'edit':
          case 'revoke': {
            const item = await message()
            const age = Date.now() - Number(item.timestamp) * 1000
            if (
              item.fromMe !== true ||
              !Number.isFinite(age) ||
              age < 0 ||
              age > (op === 'edit' ? 15 * 60000 : 2 * 86400000)
            ) {
              return denied()
            }
            paces.reserve(session + ':outgoing', 1000)
            const text = op === 'edit' ? field(input.text, 4096) : '（已撤回 / Revoked）'
            await api.feature(
              messagePath(chatPath, item.id),
              op === 'edit' ? 'PUT' : 'DELETE',
              op === 'edit' ? { text } : undefined
            )
            if (input.group === undefined) await change(item.id, text, op === 'revoke')
            else if (op === 'revoke') await display(item.id, { revoked: true })
            return {}
          }
          case 'star': {
            const item = await message()
            const starred = input.enabled !== false
            await api.feature('/api/star', 'PUT', { ...args, messageId: item.id, star: starred })
            await display(item.id, { starred })
            return {}
          }
          case 'location': {
            if (input.latitude === '' && input.longitude === '') {
              const address = field(input.text, 200)
              const text =
                address + '\nhttps://www.openstreetmap.org/search?' + new URLSearchParams({ query: address }).toString()
              return await send('/api/sendText', { ...args, text, linkPreview: false }, text)
            }
            const latitude = Number(input.latitude)
            const longitude = Number(input.longitude)
            if (
              input.latitude === '' ||
              input.longitude === '' ||
              input.latitude == null ||
              input.longitude == null ||
              !Number.isFinite(latitude) ||
              !Number.isFinite(longitude) ||
              Math.abs(latitude) > 90 ||
              Math.abs(longitude) > 180
            ) {
              return invalid()
            }
            const title = input.text === '' ? undefined : field(input.text, 200)
            const coordinates = latitude + ', ' + longitude
            return await send(
              '/api/sendLocation',
              { ...args, latitude, longitude, title },
              title === undefined ? coordinates : title + ' (' + coordinates + ')'
            )
          }
          case 'contact': {
            const person = await addressBook(field(input.destination, 512))
            if (person === undefined) return denied()
            return await send(
              '/api/sendContactVcard',
              {
                ...args,
                contacts: [
                  {
                    fullName: person.name,
                    phoneNumber: '+' + person.phone,
                    whatsappId: person.phone
                  }
                ]
              },
              person.name + ' · +' + person.phone
            )
          }
          case 'poll': {
            if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 12) return invalid()
            const options: string[] = input.options.map((value: unknown) => field(value, 100))
            if (new Set(options).size !== options.length) return invalid()
            const question = field(input.text)
            const result = await send(
              '/api/sendPoll',
              { ...args, poll: { name: question, options, multipleAnswers: false } },
              question,
              { poll: true }
            )
            if (typeof result?.id !== 'string') throw new FeatureError(409, 'Failed')
            await store.mutateWahaData(entry, (data) => ({
              wahaPolls: [...storedPolls(data.wahaPolls).slice(-19), { id: result.id, chatId, options, votes: {} }]
            }))
            return { id: result.id }
          }
          case 'pollResults': {
            const id = field(input.id, 300)
            const poll = storedPolls(entry.data?.wahaPolls).find((item) => item.id === id)
            return {
              results:
                poll?.chatId !== chatId
                  ? []
                  : poll.options.map((option, index) => ({
                    option,
                    count: Object.values(poll.votes).filter((vote) => vote.selected.includes(index)).length
                  }))
            }
          }
          case 'event': {
            const startTime = Math.floor(Number(input.at) / 1000)
            if (!Number.isSafeInteger(startTime) || startTime <= Date.now() / 1000) return invalid()
            const name = field(input.text)
            const place = field(input.address)
            return await send(
              base + '/events',
              { chatId, event: { name, startTime, location: { name: place } } },
              name + ' · ' + new Date(startTime * 1000).toISOString() + ' · ' + place
            )
          }
          default:
            return invalid()
        }
      })
      // Upstream payloads may contain media URLs. Only allow the fields used by the UI.
      const result = value as {
        id?: unknown
        presence?: unknown
        results?: unknown
        quota?: object
        invite?: object
        profile?: object
        preview?: object
        stickers?: string[]
        image?: string
        about?: string
        exists?: boolean
        group?: object
        labels?: object
      }
      res.json({
        id: typeof result?.id === 'string' && /^[\w@.:-]{1,300}$/.test(result.id) ? result.id : undefined,
        presence: ['online', 'available', 'typing', 'composing'].includes(String(result?.presence))
          ? result.presence
          : undefined,
        image: result?.image,
        about: result?.about,
        exists: result?.exists,
        group: result?.group,
        labels: result?.labels,
        quota: result?.quota,
        invite: result?.invite,
        profile: result?.profile,
        preview: result?.preview,
        stickers: result?.stickers,
        results: Array.isArray(result?.results) ? result.results : undefined
      })
    })().catch((err) => {
      if (err instanceof FeatureError) res.status(err.status).json({ code: err.code })
      else res.status(503).json({ code: 'Unavailable' })
    })
  })
}
