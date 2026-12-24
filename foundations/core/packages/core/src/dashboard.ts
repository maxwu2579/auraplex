// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
export const dashboardCards = [
  ['mineApproval', 'applications'],
  ['pendingApproval', 'applications'],
  ['approved', 'applications'],
  ['rejected', 'applications'],
  ['approvalTime', 'applications'],
  ['orderNew', 'orders'],
  ['orderStages', 'orders'],
  ['orderLate', 'orders'],
  ['orderPaid', 'orders'],
  ['orderMine', 'orders'],
  ['customerNew', 'prospects'],
  ['mailSent', 'prospects'],
  ['mailReceived', 'prospects'],
  ['cardReview', 'prospects'],
  ['todoDone', 'time'],
  ['todoLate', 'time'],
  ['whatsapp', 'whatsapp'],
  ['employeeRank', 'time'],
  ['customerCalls', 'whatsapp'],
  ['inboxUnowned', 'whatsapp'],
  ['orderUrgent', 'orders']
] as const

export type DashboardCardId = (typeof dashboardCards)[number][0]
export const dashboardListDestinations: Partial<Record<DashboardCardId, readonly [string, string]>> = {
  orderNew: ['orders', 'orders'],
  orderUrgent: ['orders', 'orders'],
  orderStages: ['orders', 'orders'],
  orderLate: ['orders', 'orders'],
  orderPaid: ['orders', 'orders'],
  orderMine: ['orders', 'orders'],
  customerNew: ['prospects', 'directory'],
  cardReview: ['prospects', 'review']
}

export interface DashboardTile {
  id: DashboardCardId
  size: 'small' | 'wide'
}
export interface DashboardRow {
  id: string
  title: string
  at: number
  person?: string
  group?: string
  value?: number
  href?: string
}
export interface DashboardTotal {
  value: number
  previous: number
  average: number
  best?: string
  top?: string
  trend: Array<{ name: string, value: number }>
  breakdown: Array<{ name: string, value: number }>
  ranking: Array<{ name: string, value: number }>
}

export function dashboardLayout (value: unknown, allowed: readonly DashboardCardId[]): DashboardTile[] | undefined {
  if (!Array.isArray(value) || value.length > dashboardCards.length) return undefined
  const ids = new Set<string>()
  const result: DashboardTile[] = []
  for (const item of value) {
    if (
      item == null ||
      typeof item !== 'object' ||
      !allowed.includes(item.id) ||
      ids.has(item.id) ||
      (item.size !== 'small' && item.size !== 'wide')
    ) {
      return undefined
    }
    ids.add(item.id)
    result.push({ id: item.id, size: item.size })
  }
  return result
}

export function dashboardScope (
  actor: string,
  owner: boolean,
  departments: readonly { id: string, leads: string[], members: string[], createdOn?: number }[],
  requestedMember?: string,
  requestedDepartment?: string
): { people: Set<string> | undefined, departments: Set<string>, primary?: string } {
  const primary = departments
    .filter((department) => department.members.includes(actor))
    .sort((a, b) => {
      const age = (a.createdOn ?? 0) - (b.createdOn ?? 0)
      return age !== 0 ? age : a.id.localeCompare(b.id)
    })[0]?.id
  const managed = departments.filter((department) => owner || department.leads.includes(actor))
  const visible = departments.filter(
    (department) => owner || department.members.includes(actor) || department.leads.includes(actor)
  )
  let people = owner ? undefined : new Set([actor, ...managed.flatMap((department) => department.members)])
  if (requestedDepartment !== undefined) {
    const selected = visible.find((department) => department.id === requestedDepartment)
    people = new Set(selected?.members.filter((member) => people === undefined || people.has(member)))
  }
  if (requestedMember !== undefined) {
    people = new Set(people === undefined || people.has(requestedMember) ? [requestedMember] : [])
  }
  return { people, departments: new Set(visible.map(({ id }) => id)), primary }
}
