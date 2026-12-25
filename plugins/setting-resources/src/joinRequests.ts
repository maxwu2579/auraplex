// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { PendingJoinRequest } from '@hcengineering/account-client'
import { AccountRole, getCurrentAccount } from '@hcengineering/core'
import platform, { PlatformError } from '@hcengineering/platform'
import { writable } from 'svelte/store'
import { getAccountClient } from './utils'

interface State {
  rows: PendingJoinRequest[]
  failed: boolean
  /** The server lets this super admin answer requests and open staff accounts in this workspace. */
  canManage: boolean
}

// The sidebar and Members share one poll. Clear personal information when the workspace closes.
let revision = 0
const closed: State = { rows: [], failed: false, canManage: false }
export const requests = writable<State>(closed, (set) => {
  set(closed)
  if (getCurrentAccount().role !== AccountRole.Owner) return
  const client = getAccountClient()
  let busy = false
  let stopped = false
  let canManage = false
  async function load (): Promise<void> {
    if (document.hidden || busy || stopped) return
    const version = revision
    busy = true
    try {
      const status = await client.getJoinRequestStatus()
      canManage = status.canManage === true
      const rows = canManage && !stopped && !document.hidden ? await client.listJoinRequests() : []
      if (!stopped && version === revision) set({ rows, failed: false, canManage })
    } catch (err) {
      if (!stopped && version === revision) {
        const forbidden = err instanceof PlatformError && err.status.code === platform.status.Forbidden
        if (forbidden) canManage = false
        set({ rows: [], failed: !forbidden, canManage })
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
    set(closed)
  }
})

export function removeRequest (uuid: string): void {
  revision++
  requests.update((it) => ({ ...it, rows: it.rows.filter((row) => row.accountUuid !== uuid), failed: false }))
}
