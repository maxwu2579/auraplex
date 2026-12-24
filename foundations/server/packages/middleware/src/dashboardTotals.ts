// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { DashboardCardId, DashboardRow, DashboardTotal } from '@hcengineering/core'

const dayMs = 86_400_000
function group (
  rows: DashboardRow[],
  getKey: (row: DashboardRow) => string | undefined
): Array<{ name: string, value: number }> {
  const out = new Map<string, number>()
  for (const row of rows) {
    const key = getKey(row)
    if (key !== undefined) out.set(key, (out.get(key) ?? 0) + (row.value ?? 1))
  }
  return [...out.entries()].map(([name, value]) => ({ name, value }))
}

export function dashboardTotal (
  id: DashboardCardId,
  rows: DashboardRow[],
  start: number,
  end: number,
  people: ReadonlyMap<string, string>
): DashboardTotal {
  const current = rows.filter((row) => row.at >= start && row.at < end)
  const previous = rows.filter((row) => row.at >= start - (end - start) && row.at < start)
  const sum = (values: DashboardRow[]): number => values.reduce((total, row) => total + (row.value ?? 1), 0)
  const total = (values: DashboardRow[]): number =>
    id === 'approvalTime' && values.length > 0 ? sum(values) / values.length : sum(values)
  const days = (timestamp: number): string => new Date(timestamp + 8 * 3600000).toISOString().slice(0, 10)
  const trend = group(current, (row) => days(row.at)).sort((a, b) => a.name.localeCompare(b.name))
  const breakdown = group(current, (row) => row.group)
    .sort((a, b) => b.value - a.value)
    .slice(0, 12)
  const ranking = group(current, (row) => (row.person === undefined ? undefined : people.get(row.person)))
    .sort((a, b) => b.value - a.value)
    .slice(0, 30)
  return {
    value: total(current),
    previous: total(previous),
    average: sum(current) / Math.max(1, Math.round((end - start) / dayMs)),
    best: [...trend].sort((a, b) => b.value - a.value)[0]?.name,
    top: ranking[0]?.name,
    trend,
    breakdown,
    ranking
  }
}
