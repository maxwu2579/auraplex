// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { WahaClient } from './waha'
import { denied, FeatureError, field, invalid } from './wahaFeatures'

interface Member {
  id: string
  role: string
}
const validId = (id: unknown): id is string => typeof id === 'string' && /^\d{5,32}@(c\.us|lid)$/.test(id)
const memberIds = (rows: unknown): Member[] =>
  Array.isArray(rows)
    ? rows.flatMap((row) =>
      validId(row?.id) && ['participant', 'admin', 'superadmin'].includes(row.role)
        ? [{ id: row.id, role: row.role }]
        : []
    )
    : []

export async function manageGroup (
  api: WahaClient,
  session: string,
  ownPhone: string,
  input: Record<string, unknown>,
  getPhone: (channel: string) => Promise<{ phone: string } | undefined>,
  reserve: () => void
): Promise<object> {
  const action = field(input.action)
  const base = '/api/' + session + '/groups'
  const people = async (): Promise<Array<{ id: string }>> => {
    const ids = input.people
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 20) return invalid()
    const channels = [...new Set(ids.map((entry) => field(entry, 512)))]
    const contacts = await Promise.all(channels.map(getPhone))
    if (contacts.some((person) => person === undefined)) return denied()
    return [...new Set(contacts.map((person) => person?.phone).filter((phone) => phone !== ownPhone))].map((phone) => ({
      id: phone + '@c.us'
    }))
  }
  const mutate = async (path: string, method: 'POST' | 'PUT', data?: object): Promise<unknown> => {
    reserve()
    const result = await api.feature(path, method, data)
    if (result === false || (Array.isArray(result) && result.some((item) => item?.success === false))) {
      throw new FeatureError(409, 'Failed')
    }
    return result
  }
  if (action === 'create') {
    const participants = await people()
    if (participants.length === 0) return invalid()
    await mutate(base, 'POST', { name: field(input.text), participants })
    return {}
  }
  const group = field(input.group)
  if (!/^[0-9-]{5,40}@g\.us$/.test(group) || !(await api.groups(session)).some((item) => item.id === group)) {
    return denied()
  }
  const path = base + '/' + encodeURIComponent(group)
  const members = memberIds(await api.feature(path + '/participants/v2'))
  let self = members.find((member) => member.id === ownPhone + '@c.us')
  if (self === undefined) {
    const identity = await api
      .feature<{ lid?: string }>('/api/' + session + '/lids/pn/' + encodeURIComponent(ownPhone))
      .catch(() => undefined)
    self = members.find((member) => member.id === identity?.lid)
  }
  const admin = self?.role === 'admin' || self?.role === 'superadmin'
  if (action === 'inspect' && !admin) return { admin: false }
  if (action === 'leave') {
    if (self === undefined) return denied()
    await mutate(path + '/leave', 'POST', {})
    return {}
  }
  if (!admin) return denied()
  const security = path + '/settings/security/'
  const requestsPath = path + '/participants/join-requests'
  if (action === 'inspect') {
    const [record, message, info, approval, waiting] = await Promise.all([
      api.feature<{ subject?: string, description?: string }>(path),
      api.feature<{ adminsOnly?: boolean }>(security + 'messages-admin-only'),
      api.feature<{ adminsOnly?: boolean }>(security + 'info-admin-only'),
      api.feature<{ newMembersApprovalRequired?: boolean }>(security + 'membership-approval'),
      api.feature<unknown>(requestsPath)
    ])
    return {
      admin,
      members,
      subject: String(record.subject ?? '').slice(0, 160),
      description: String(record.description ?? '').slice(0, 1024),
      messageAdmin: message.adminsOnly === true,
      infoAdmin: info.adminsOnly === true,
      approval: approval.newMembersApprovalRequired === true,
      applicants: Array.isArray(waiting) ? waiting.map((value) => value?.requesterId).filter(validId) : []
    }
  }
  switch (action) {
    case 'subject':
      await mutate(path + '/subject', 'PUT', { subject: field(input.text) })
      break
    case 'description': {
      const description = input.text === '' ? '' : field(input.text, 1024)
      await mutate(path + '/description', 'PUT', { description })
      break
    }
    case 'picture': {
      const data = field(input.image, 800000)
      if (!/^[a-z0-9+/=]+$/i.test(data) || !['image/png', 'image/jpeg'].includes(String(input.mime))) return invalid()
      const bytes = Buffer.from(data, 'base64')
      if (
        !(bytes[0] === 0xff && bytes[1] === 0xd8 && input.mime === 'image/jpeg') &&
        !(bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && input.mime === 'image/png')
      ) {
        return invalid()
      }
      await mutate(path + '/picture', 'PUT', { file: { data, mimetype: input.mime } })
      break
    }
    case 'messageAdmin':
    case 'infoAdmin':
    case 'approval': {
      if (typeof input.enabled !== 'boolean') return invalid()
      const suffix = {
        messageAdmin: 'messages-admin-only',
        infoAdmin: 'info-admin-only',
        approval: 'membership-approval'
      }[action]
      await mutate(
        security + suffix,
        'PUT',
        action === 'approval' ? { newMembersApprovalRequired: input.enabled } : { adminsOnly: input.enabled }
      )
      break
    }
    case 'invite':
    case 'resetInvite': {
      if (action === 'resetInvite') await mutate(path + '/invite-code/revoke', 'POST', {})
      const result = await api.feature<string | { code?: string, inviteCode?: string }>(path + '/invite-code')
      const code = typeof result === 'string' ? result : (result?.code ?? result?.inviteCode)
      if (typeof code !== 'string' || !/^[a-z0-9]{6,80}$/i.test(code)) throw new FeatureError(409, 'Failed')
      return { link: 'https://chat.whatsapp.com/' + code }
    }
    case 'add':
      await mutate(path + '/participants/add', 'POST', { participants: await people() })
      break
    case 'remove':
    case 'promote':
    case 'demote':
    case 'approve':
    case 'reject': {
      const id = field(input.member)
      if (!validId(id) || id === self?.id) return denied()
      const approvals = action === 'approve' || action === 'reject'
      if (!approvals && !members.some((item) => item.id === id && item.role !== 'superadmin')) return denied()
      const route = approvals ? requestsPath + '/' : action === 'remove' ? path + '/participants/' : path + '/admin/'
      await mutate(route + action, 'POST', { participants: [{ id }] })
      break
    }
    default:
      return invalid()
  }
  return {}
}
