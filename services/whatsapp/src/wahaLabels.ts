// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { WahaClient } from './waha'
import { denied, FeatureError, field, invalid, unsupported } from './wahaFeatures'

interface Label {
  id: string
  name: string
  color: number
}
const idValid = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9_-]{1,64}$/i.test(id)
export function editableLabels (value: unknown): Label[] {
  return Array.isArray(value)
    ? value.flatMap((row) =>
      idValid(row?.id) &&
        typeof row.name === 'string' &&
        [undefined, 0, 4, 5, 16].includes(row.type) &&
        row.isActive !== false
        ? [{ id: row.id, name: row.name.slice(0, 100), color: Number.isInteger(row.color) ? row.color : 0 }]
        : []
    )
    : []
}

export async function manageLabels (
  api: WahaClient,
  session: string,
  current: boolean,
  input: Record<string, unknown>,
  getChat: () => Promise<string>,
  setSync: (enabled: boolean) => Promise<void>,
  reserve: () => void,
  customerTags?: (labels?: string[]) => Promise<string[]>
): Promise<object> {
  const action = field(input.action)
  const path = '/api/' + session + '/labels'
  if (action === 'toggle' && input.enabled === false) {
    await setSync(false)
    return { enabled: false }
  }
  const list = await api.feature<unknown>(path).catch((err) => {
    if (err instanceof FeatureError) return undefined
    throw err
  })
  const labels = editableLabels(list)
  const profile =
    labels.length === 0 && Array.isArray(list)
      ? await api.feature<{ isBusiness?: boolean }>('/api/' + session + '/profile').catch(() => undefined)
      : undefined
  const available = Array.isArray(list) && (labels.length > 0 || profile?.isBusiness === true || current)
  if (action === 'status') return { available, enabled: current && available, labels: current ? labels : [] }
  if (!available) return unsupported()
  if (action === 'toggle' && input.enabled === true) {
    await setSync(true)
    return { available, enabled: true, labels }
  }
  if (!current) return denied()
  if (action === 'chat') {
    const chat = await getChat()
    return { labels: editableLabels(await api.feature(path + '/chats/' + encodeURIComponent(chat))) }
  }
  if ((action === 'import' || action === 'export') && customerTags !== undefined) {
    const chat = await getChat()
    const target = path + '/chats/' + encodeURIComponent(chat)
    const remote = editableLabels(await api.feature(target))
    const local = await customerTags()
    reserve()
    if (action === 'export') {
      const names = [
        ...new Set([...local, ...remote.map((row) => row.name)].map((name) => name.trim().slice(0, 48)).filter(Boolean))
      ]
      await customerTags(names.slice(0, 12))
    } else {
      for (const name of local) {
        if (!labels.some((row) => row.name === name)) await api.feature(path, 'POST', { name, color: 1 })
      }
      const latest = editableLabels(await api.feature(path))
      const ids = [
        ...new Set([
          ...remote.map((row) => row.id),
          ...latest.filter((row) => local.includes(row.name)).map((row) => row.id)
        ])
      ]
      await api.feature(target, 'PUT', { labels: ids.map((id) => ({ id })) })
    }
    return {}
  }
  if (action === 'assign') {
    const ids = input.ids
    if (!Array.isArray(ids) || ids.length > 20 || !ids.every((id) => labels.some((row) => row.id === id))) {
      return invalid()
    }
    const chat = await getChat()
    reserve()
    await api.feature(path + '/chats/' + encodeURIComponent(chat), 'PUT', {
      labels: [...new Set(ids)].map((id) => ({ id }))
    })
    return {}
  }
  if (action === 'create') {
    reserve()
    await api.feature(path, 'POST', { name: field(input.text, 100), color: 1 })
    return {}
  }
  const id = field(input.labelId)
  const label = labels.find((row) => row.id === id)
  if (label === undefined) return denied()
  const target = path + '/' + encodeURIComponent(id)
  if (action === 'match') {
    const raw = await api.feature<unknown>(target + '/chats')
    const rows = Array.isArray(raw) ? raw : raw != null && typeof raw === 'object' ? Object.values(raw) : []
    const phones = await Promise.all(
      rows.slice(0, 500).map(async (row) => {
        const chat = typeof row === 'string' ? row : typeof row?.id === 'string' ? row.id : row?.id?._serialized
        if (typeof chat !== 'string') return ''
        const address = chat.endsWith('@lid') ? await api.resolveLid(session, chat) : chat
        return typeof address === 'string' && /^\d+@c\.us$/.test(address) ? address.split('@')[0] : ''
      })
    )
    return { phones: [...new Set(phones.filter(Boolean))] }
  }
  if (action === 'rename' || action === 'delete') {
    reserve()
    await api.feature(
      target,
      action === 'rename' ? 'PUT' : 'DELETE',
      action === 'rename' ? { name: field(input.text, 100), color: label.color } : undefined
    )
    return {}
  }
  return invalid()
}
