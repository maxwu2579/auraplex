// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { WahaClient } from './waha'
import { FeatureError, supports, wahaEngine } from './wahaFeatures'

interface Quota {
  total?: number
  remaining?: number
  resetsAt?: number
  locked?: boolean
  unlocksAt?: number
  capped: boolean
}
interface Snapshot {
  quota: Quota
  established: Set<string>
  pending: Set<string>
}
const snapshots = new Map<string, { expires: number, value: Promise<Snapshot> }>()

export async function readQuota (admin: WahaClient, api: WahaClient, session: string): Promise<Snapshot> {
  const existing = snapshots.get(session)
  if (existing !== undefined && existing.expires > Date.now()) return await existing.value
  if (snapshots.size >= 1000) snapshots.delete(snapshots.keys().next().value ?? '')
  const value = (async () => {
    const engine = await wahaEngine(admin, session)
    const base = '/api/sessions/' + session
    const [cap, lock] = await Promise.all([
      supports(engine, 'quota')
        ? api.optionalFeature<{ totalQuota?: number, usedQuota?: number, cycleEnd?: number, cappingStatus?: string }>(
          base + '/capping'
        )
        : undefined,
      supports(engine, 'timelock')
        ? api.optionalFeature<{ isActive?: boolean, timeEnforcementEnds?: number }>(base + '/timelock')
        : undefined
    ])
    const total =
      typeof cap?.totalQuota === 'number' && Number.isSafeInteger(cap.totalQuota) && cap.totalQuota >= 0
        ? cap.totalQuota
        : undefined
    const remaining =
      total !== undefined &&
      typeof cap?.usedQuota === 'number' &&
      Number.isSafeInteger(cap.usedQuota) &&
      cap.usedQuota >= 0
        ? Math.max(0, total - cap.usedQuota)
        : undefined
    const date = (n: unknown): number | undefined =>
      typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n < 1e11 ? n * 1000 : undefined
    return {
      quota: {
        total,
        remaining,
        resetsAt: date(cap?.cycleEnd),
        locked: typeof lock?.isActive === 'boolean' ? lock.isActive : undefined,
        unlocksAt: date(lock?.timeEnforcementEnds),
        capped: cap?.cappingStatus === 'CAPPED'
      },
      established: new Set<string>(),
      pending: new Set<string>()
    }
  })()
  snapshots.set(session, { expires: Date.now() + 60_000, value })
  try {
    return await value
  } catch (err) {
    if (snapshots.get(session)?.value === value) snapshots.delete(session)
    throw err
  }
}

async function established (api: WahaClient, session: string, chat: string, state: Snapshot): Promise<boolean> {
  if (state.established.has(chat)) return true
  const rows = await api.historyMessages(session, chat, 1, Math.ceil(Date.now() / 1000), 0, 1).catch(() => [])
  if (rows.length === 0) return false
  state.established.add(chat)
  return true
}

export async function quotaStatus (
  admin: WahaClient,
  api: WahaClient,
  session: string,
  chat?: string
): Promise<Quota & { newChat?: boolean }> {
  const state = await readQuota(admin, api, session)
  const known = state.quota.remaining !== undefined || state.quota.locked !== undefined || state.quota.capped
  return {
    ...state.quota,
    newChat: chat !== undefined && known ? !(await established(api, session, chat, state)) : undefined
  }
}

export async function withinNewChatQuota<T> (
  admin: WahaClient,
  api: WahaClient,
  session: string,
  chat: string,
  send: () => Promise<T>
): Promise<T> {
  if (!/^\d+@c\.us$/.test(chat)) return await send()
  const state = await readQuota(admin, api, session)
  const { quota } = state
  if (
    (quota.locked !== true && !quota.capped && quota.remaining === undefined) ||
    (await established(api, session, chat, state))
  ) {
    return await send()
  }
  if (quota.locked === true) throw new FeatureError(409, 'NewChatLocked')
  if (quota.capped || quota.remaining === 0) throw new FeatureError(409, 'NewChatQuota')
  if (state.pending.has(chat)) throw new FeatureError(429, 'TooFast')
  state.pending.add(chat)
  if (quota.remaining !== undefined) quota.remaining--
  try {
    const result = await send()
    state.established.add(chat)
    return result
  } catch (err) {
    if (quota.remaining !== undefined) quota.remaining++
    throw err
  } finally {
    state.pending.delete(chat)
  }
}
