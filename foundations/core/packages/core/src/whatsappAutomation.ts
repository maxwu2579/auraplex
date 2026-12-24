// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
export type WhatsappSchedule = 'offHours' | 'weekend'
export interface WhatsappHours {
  start: string
  end: string
}
export interface WhatsappReply {
  enabled: boolean
  text: string
}
export interface WhatsappCondition {
  waSchedule?: WhatsappSchedule
  waKeywords?: string
  waNew?: boolean
}
export interface WhatsappEvent {
  text: string
  first: boolean
  at: number
  hours?: WhatsappHours
  holiday?: boolean
}

export const defaultWhatsappHours: Readonly<WhatsappHours> = { start: '09:00', end: '18:00' }
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/

export function validWhatsappHours (value: Partial<WhatsappHours> | null | undefined): value is WhatsappHours {
  return (
    typeof value?.start === 'string' &&
    typeof value.end === 'string' &&
    clock.test(value.start) &&
    clock.test(value.end) &&
    value.start < value.end
  )
}

export function validWhatsappCondition (condition: WhatsappCondition): boolean {
  return (
    (condition.waSchedule === undefined || condition.waSchedule === 'offHours' || condition.waSchedule === 'weekend') &&
    (condition.waKeywords === undefined ||
      (typeof condition.waKeywords === 'string' && condition.waKeywords.length <= 250)) &&
    (condition.waNew === undefined || typeof condition.waNew === 'boolean')
  )
}

export function matchesWhatsappEvent (condition: WhatsappCondition, event: WhatsappEvent): boolean {
  const local = new Date(event.at + 8 * 3600_000)
  const weekday = local.getUTCDay()
  const dayOff = weekday === 0 || weekday === 6 || event.holiday === true
  const time = local.toISOString().slice(11, 16)
  const { start, end } = event.hours ?? defaultWhatsappHours
  if (condition.waSchedule === 'weekend' && !dayOff) return false
  if (condition.waSchedule === 'offHours' && !dayOff && time >= start && time < end) return false
  if (condition.waNew === true && !event.first) return false
  const keywords = (condition.waKeywords ?? '')
    .split(/[,，\n]/)
    .map((key) => key.trim().toLowerCase())
    .filter(Boolean)
  const text = event.text.toLowerCase()
  return keywords.length === 0 || keywords.some((key) => text.includes(key))
}

export type WhatsappRuleRunBlock = 'cooldown' | 'hourlyLimit'
export interface WhatsappReservation {
  phone: string
  customer: string
  rule: string
  at: number
}
const hour = 3600_000
export function reserveWhatsappReply (
  history: WhatsappReservation[],
  next: WhatsappReservation
): { block: WhatsappRuleRunBlock } | { history: WhatsappReservation[] } {
  const recent = history.filter((entry) => entry.at > next.at - 12 * hour)
  if (recent.some((entry) => entry.customer === next.customer && entry.rule === next.rule)) return { block: 'cooldown' }
  if (recent.filter((entry) => entry.phone === next.phone && entry.at > next.at - hour).length >= 30) {
    return { block: 'hourlyLimit' }
  }
  return { history: [...recent, next] }
}
