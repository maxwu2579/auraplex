// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { dashboardListDestinations, type DashboardCardId, type OperationDomain } from '@hcengineering/core'
import { getCurrentLocation, location, navigate } from '@hcengineering/ui'
import { readable, type Readable } from 'svelte/store'
import { getClient } from './utils'

interface Result {
  active: boolean
  ids?: ReadonlySet<string>
  failed?: boolean
}

export function dashboardListFilter (alias: string, page: string): Readable<Result> {
  return readable<Result>({ active: false }, (set) => {
    let serial = 0
    const unsubscribe = location.subscribe((loc) => {
      const version = ++serial
      const query = loc.query ?? {}
      const metric = query.dashboard as DashboardCardId | undefined
      const target =
        metric === undefined || !Object.prototype.hasOwnProperty.call(dashboardListDestinations, metric)
          ? undefined
          : dashboardListDestinations[metric]
      if (target?.[0] !== alias || target[1] !== page || loc.path[2] !== alias || loc.path[3] !== page) {
        set({ active: false })
        return
      }
      set({ active: true })
      void getClient()
        .domainRequest<string[]>('dashboard' as OperationDomain, {
        op: 'list',
        metric,
        from: Number(query.from),
        to: Number(query.to),
        employee: query.employee,
        department: query.department
      })
        .then(({ value }) => {
          if (serial === version) set({ active: true, ids: new Set(value) })
        })
        .catch(() => {
          if (serial === version) set({ active: true, failed: true })
        })
    })
    return () => {
      serial++
      unsubscribe()
    }
  })
}

export function clearDashboardListFilter (): void {
  const loc = getCurrentLocation()
  const query = { ...loc.query }
  for (const key of ['dashboard', 'from', 'to', 'employee', 'department']) {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete query[key]
  }
  navigate({ ...loc, query }, true)
}
