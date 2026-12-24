// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { safeAvatar } from './wahaAvatar'
import type { Config } from './config'
import { WahaClient } from './waha'
import { FeatureError, field, invalid } from './wahaFeatures'

export interface ProfileTemplate {
  name: string
  about: string
  picture: { mimetype: string, data: string } | 'remove' | null
}

export function validImage (data: unknown, mime: unknown, limit: number): Buffer {
  if (
    typeof data !== 'string' ||
    data.length === 0 ||
    data.length > Math.ceil(limit / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
  ) {
    return invalid()
  }
  const bytes = Buffer.from(data, 'base64')
  if (bytes.length > limit || bytes.toString('base64') !== data) return invalid()
  const valid =
    mime === 'image/png'
      ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      : mime === 'image/jpeg'
        ? bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
        : mime === 'image/webp' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
  return valid ? bytes : invalid()
}

export function profileTemplate (value: unknown): ProfileTemplate {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return invalid()
  const { name, about, picture } = value as Record<string, unknown>
  if (typeof about !== 'string' || about.length > 139) return invalid()
  if (picture === 'remove' || picture === null) return { name: field(name, 100), about, picture }
  if (picture == null || typeof picture !== 'object' || Array.isArray(picture)) return invalid()
  const file = picture as Record<string, unknown>
  if (file.mimetype !== 'image/png' && file.mimetype !== 'image/jpeg') return invalid()
  const bytes = validImage(file.data, file.mimetype, 1024 * 1024)
  return { name: field(name, 100), about, picture: { mimetype: file.mimetype, data: bytes.toString('base64') } }
}

export async function withWahaControlKey<T> (
  settings: Config,
  request: typeof fetch,
  session: string,
  action: (api: WahaClient) => Promise<T>
): Promise<T> {
  const admin = new WahaClient(settings, request)
  const key = await admin.createSessionKey(session, true)
  try {
    return await action(new WahaClient({ ...settings, wahaApiKey: key.key }, request))
  } finally {
    await admin.removeSessionKey(key.id).catch(() => {})
  }
}

export async function readProfile (
  api: WahaClient,
  request: typeof fetch,
  session: string,
  mock: boolean
): Promise<{ name?: string, about?: string, image?: string }> {
  const value = await api.feature<{
    name?: unknown
    about?: unknown
    status?: unknown
    picture?: unknown
    testPng?: unknown
  }>('/api/' + session + '/profile', 'GET', undefined, true)
  return {
    name: typeof value.name === 'string' ? value.name.slice(0, 100) : undefined,
    about:
      typeof value.about === 'string'
        ? value.about.slice(0, 139)
        : typeof value.status === 'string'
          ? value.status.slice(0, 139)
          : undefined,
    image: await safeAvatar(
      {
        url: typeof value.picture === 'string' ? value.picture : undefined,
        testPng: typeof value.testPng === 'string' ? value.testPng : undefined
      },
      request,
      mock
    ).catch(() => undefined)
  }
}

export async function applyProfile (
  api: WahaClient,
  session: string,
  template: ProfileTemplate,
  employee: string
): Promise<void> {
  const path = '/api/' + session + '/profile/'
  const name = template.name.replace(/\{(?:员工名|employee)\}/g, () => employee).slice(0, 100)
  const change = async (field: string, method: 'PUT' | 'DELETE', data?: object): Promise<void> => {
    const result = await api.feature<{ success?: boolean }>(path + field, method, data, true)
    if (result?.success === false) throw new FeatureError(409, 'Failed')
  }
  await change('name', 'PUT', { name })
  await change('status', 'PUT', { status: template.about })
  if (template.picture === 'remove') await change('picture', 'DELETE')
  else if (template.picture !== null) await change('picture', 'PUT', { file: template.picture })
}
