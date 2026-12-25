// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { type Class, type Doc, type Ref, type Tx, type TxApplyIf } from '@hcengineering/core'

export const tvSettingsId = 'departments:ids:TvSettings'
export const tvSettingsClass = 'departments:class:TvSettings' as Ref<Class<Doc>>

/** A search or sort by the key would tell what it is. */
export function asksForTvKey (asked: unknown): boolean {
  return /"(?:[^"]*\.)?key"\s*:/.test(JSON.stringify(asked) ?? '')
}

/** Copies documents and history records, leaving out the key of the TV link. */
export function withoutTvKey (value: unknown, settings: boolean): unknown {
  if (Array.isArray(value)) return value.map((it) => withoutTvKey(it, settings))
  if (value === null || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  const inside = settings || record._class === tvSettingsClass || record.objectClass === tvSettingsClass
  return Object.fromEntries(
    Object.entries(record).flatMap(([name, it]) => (inside && name === 'key' ? [] : [[name, withoutTvKey(it, inside)]]))
  )
}

/** Does this write carry the key of the TV link? */
export function hasTvKey (tx: Tx): boolean {
  if (tx._class === core.class.TxApplyIf) return (tx as TxApplyIf).txes.some(hasTvKey)
  const { objectClass, attributes, operations } = tx as Tx & Record<string, any>
  return objectClass === tvSettingsClass && ('key' in (attributes ?? {}) || 'key' in (operations ?? {}))
}

const kinds = ['pickup', 'delivery', 'notice', 'custom']
const states = ['waiting', 'arrived', 'left']
const image = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/
const text = (value: unknown, max: number): boolean =>
  value == null || (typeof value === 'string' && value.length <= max)

/** Fields of the TV settings. Only super admins make, replace or switch off the link (its key). */
export function validTvSettings (values: Record<string, unknown>, owner: boolean): boolean {
  if (
    Object.keys(values).some((key) => !['welcome', 'subtitle', 'sideTitle', 'images', 'language', 'key'].includes(key))
  ) {
    return false
  }
  if (
    'key' in values &&
    (!owner || !(values.key === '' || (typeof values.key === 'string' && /^[0-9a-f]{48}$/.test(values.key))))
  ) {
    return false
  }
  if (!text(values.welcome, 80) || !text(values.subtitle, 120) || !text(values.sideTitle, 40)) return false
  if (values.language != null && values.language !== 'zh' && values.language !== 'en') return false
  return (
    values.images == null ||
    (Array.isArray(values.images) &&
      values.images.length <= 2 &&
      values.images.every((it) => typeof it === 'string' && it.length <= 150_000 && image.test(it)))
  )
}

function validLines (value: unknown): boolean {
  return (
    value == null ||
    (Array.isArray(value) &&
      value.length <= 10 &&
      value.every(
        (it) =>
          it != null &&
          typeof it === 'object' &&
          Object.keys(it).every((key) => key === 'label' || key === 'value') &&
          typeof it.label === 'string' &&
          it.label.length <= 20 &&
          typeof it.value === 'string' &&
          it.value.length <= 120
      ))
  )
}

/** Fields of a card; a new one needs a kind and a title. */
export function validTvCard (values: Record<string, unknown>, create: boolean): boolean {
  if (Object.keys(values).some((key) => !['kind', 'title', 'text', 'lines', 'at', 'status'].includes(key))) return false
  if ((create || 'kind' in values) && !kinds.includes(values.kind as string)) return false
  if (
    (create || 'title' in values) &&
    (typeof values.title !== 'string' || values.title.trim() === '' || values.title.length > 60)
  ) {
    return false
  }
  if (!text(values.text, 300) || !validLines(values.lines)) return false
  if (values.at != null && !(Number.isSafeInteger(values.at) && (values.at as number) > 0)) return false
  return values.status == null || states.includes(values.status as string)
}

/** A new order photo: a small inline JPEG for the TV, the stored file, and a stage of that order. */
export function validOrderPhoto (values: Record<string, unknown>, actor: string, stages: string[]): boolean {
  if (Object.keys(values).some((key) => !['order', 'actor', 'stage', 'thumb', 'file'].includes(key))) return false
  return (
    typeof values.order === 'string' &&
    values.actor === actor &&
    stages.includes(values.stage as string) &&
    typeof values.thumb === 'string' &&
    values.thumb.length <= 80_000 &&
    /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(values.thumb) &&
    typeof values.file === 'string' &&
    /^[\w-]{8,100}$/.test(values.file)
  )
}
