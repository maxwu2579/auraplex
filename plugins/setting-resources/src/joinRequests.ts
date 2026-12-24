// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { PendingJoinRequest } from '@hcengineering/account-client'
import { AccountRole, getCurrentAccount } from '@hcengineering/core'
import platform, { PlatformError } from '@hcengineering/platform'
import { writable } from 'svelte/store'
import { getAccountClient } from './utils'

interface State {
  rows: PendingJoinRequest[]
  failed: boolean
}

// The sidebar and Members share one poll. Clear personal information when the workspace closes.
let revision = 0
export const requests = writable<State>({ rows: [], failed: false }, (set) => {
  set({ rows: [], failed: false })
  if (getCurrentAccount().role !== AccountRole.Owner) return
  const client = getAccountClient()
  let busy = false
  let stopped = false
  async function load (): Promise<void> {
    if (document.hidden || busy || stopped) return
    const version = revision
    busy = true
    try {
      const status = await client.getJoinRequestStatus()
      const rows = status.canCreate === true && !stopped && !document.hidden ? await client.listJoinRequests() : []
      if (!stopped && version === revision) set({ rows, failed: false })
    } catch (err) {
      if (!stopped && version === revision) {
        const forbidden = err instanceof PlatformError && err.status.code === platform.status.Forbidden
        set({ rows: [], failed: !forbidden })
      }
    } finally {
      busy = false
    }
  }
  const refresh = (): void => {
    void load()
  }
  refresh()
  const timer = setInterval(refresh, 60000)
  document.addEventListener('visibilitychange', refresh)
  return () => {
    stopped = true
    clearInterval(timer)
    document.removeEventListener('visibilitychange', refresh)
    set({ rows: [], failed: false })
  }
})

export function removeRequest (uuid: string): void {
  revision++
  requests.update(({ rows }) => ({ rows: rows.filter((row) => row.accountUuid !== uuid), failed: false }))
}
