// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Prospect } from '@hcengineering/prospects'

export type ProspectFilterField = 'source' | 'country' | 'industry' | 'status' | 'period'
export interface ProspectFilter {
  field: ProspectFilterField
  value: string
}

export function readProspectFilter (query?: Record<string, string | null>): ProspectFilter | undefined {
  const field = query?.statsField
  const value = query?.statsValue
  if (
    (field === 'source' || field === 'country' || field === 'industry' || field === 'status' || field === 'period') &&
    typeof value === 'string'
  ) {
    return { field, value }
  }
}

export function matchesProspectFilter (prospect: Prospect, filter: ProspectFilter | undefined, now: Date): boolean {
  if (filter === undefined) return true
  const { field, value } = filter
  if (field !== 'period') {
    const text = (prospect[field] ?? '').trim()
    return (text !== '' ? text : '未填写') === value
  }
  if (value !== 'week' && value !== 'month') return true
  const start = new Date(now.getFullYear(), now.getMonth(), value === 'month' ? 1 : now.getDate())
  if (value === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  const created = prospect.createdOn ?? prospect.modifiedOn
  return created >= start.getTime() && created <= now.getTime()
}
