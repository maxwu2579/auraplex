<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { JoinRequestStatus } from '@hcengineering/account-client'
  import { SocialIdType } from '@hcengineering/core'
  import platform, { PlatformError } from '@hcengineering/platform'
  import { Label } from '@hcengineering/ui'
  import { logOut } from '@hcengineering/workbench'
  import { onMount } from 'svelte'
  import login from '../plugin'
  import { getAccountClient, goTo, navigateToWorkspace } from '../utils'
  import CreateWorkspaceForm from './CreateWorkspaceForm.svelte'
  import SelectWorkspace from './SelectWorkspace.svelte'

  export let page: 'selectWorkspace' | 'createWorkspace' | 'joinRequest'
  export let navigateUrl: string | undefined
  const client = getAccountClient()
  let view: 'select' | 'create' | 'check' = 'check'
  let allowed = false
  let email = ''
  let status: JoinRequestStatus['status']
  let canRetry = false
  let offline = false
  let unconfirmed = false
  let busy = false
  let stopped = false

  // A single gate covers password, OTP, provider callbacks and direct links. Invitations have their own routes.
  async function check (retry = false): Promise<void> {
    if (busy || stopped || document.hidden || view !== 'check') return
    busy = true
    try {
      if (page !== 'joinRequest' && (await client.isReadOnlyGuest())) {
        if (!stopped) view = 'select'
        return
      }
      const info = await client.getJoinRequestStatus().catch((err): JoinRequestStatus => {
        // An account service from before this feature: keep the usual workspace pages.
        if (err instanceof PlatformError && err.status.code === platform.status.UnknownMethod) return { enabled: false }
        throw err
      })
      if (stopped) return
      offline = unconfirmed = false
      allowed = !info.enabled || info.canCreate === true
      if (!info.enabled || (page === 'createWorkspace' && allowed)) {
        if (page === 'joinRequest') goTo('selectWorkspace', true)
        else view = page === 'createWorkspace' ? 'create' : 'select'
        return
      }

      if (page !== 'joinRequest' || info.status === 'approved' || info.status === undefined) {
        const workspaces = await client.getUserWorkspaces()
        if (stopped) return
        if (workspaces.length > 0) {
          if (page === 'joinRequest' && info.status === 'approved') {
            const targets = workspaces.filter((ws) => ws.name === info.workspaceName)
            if (targets.length === 1) {
              const result = await client.selectWorkspace(targets[0].url)
              if (!stopped) navigateToWorkspace(targets[0].url, result, undefined, true)
              return
            }
          }
          view = 'select'
          return
        }
        if (page !== 'joinRequest') {
          goTo('joinRequest', true)
          return
        }
        if (info.status === 'approved') throw new Error('Membership not available yet')
      }
      if (!email) {
        const ids = await client.getSocialIds(false)
        email = ids.find((id) => id.type === SocialIdType.EMAIL && !id.isDeleted)?.value ?? ''
      }
      if (stopped || document.hidden) return
      status = info.status
      canRetry = status === 'rejected' && info.retryOn !== undefined && Date.now() >= info.retryOn
      if (!status || (retry && canRetry)) {
        await client.requestJoin()
        status = 'pending'
        canRetry = false
      }
    } catch (err) {
      if (stopped) return
      if (err instanceof PlatformError && err.status.code === platform.status.Unauthorized) goTo('login', true)
      else if (err instanceof PlatformError && err.status.code === platform.status.Forbidden) unconfirmed = true
      else offline = true
    } finally {
      busy = false
    }
  }

  onMount(() => {
    const refresh = (): void => {
      void check()
    }
    refresh()
    const timer = setInterval(refresh, 15000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
    }
  })
</script>

{#if view === 'create'}
  <CreateWorkspaceForm />
{:else if view === 'select'}
  <SelectWorkspace {navigateUrl} canCreate={allowed} />
{:else}
  <section class="request">
    <h2 aria-live="polite">
      <Label
        label={offline
          ? login.string.JoinOffline
          : unconfirmed
            ? login.string.JoinUnconfirmed
            : status === 'rejected'
              ? login.string.JoinDenied
              : status === 'pending'
                ? login.string.JoinWaiting
                : login.string.JoinChecking}
      />
    </h2>
    {#if email}<p>{email}</p>{/if}
    {#if canRetry}<button class="primary" disabled={busy} on:click={() => check(true)}
        ><Label label={login.string.JoinRetry} /></button
      >{/if}
    <button
      on:click={async () => {
        stopped = true
        try {
          await logOut()
        } finally {
          goTo('login', true)
        }
      }}
    >
      <Label label={login.string.JoinLogout} />
    </button>
  </section>
{/if}

<style>
  .request {
    display: grid;
    gap: 1.25rem;
    padding: clamp(1rem, 6vw, 4rem);
    text-align: center;
    overflow-wrap: anywhere;
  }
  h2 {
    font-size: 1.35rem;
    line-height: 1.5;
    color: var(--theme-heading);
  }
  p {
    color: var(--theme-muted);
  }
  button {
    color: var(--theme-accent);
    background: transparent;
    padding: 0.75rem;
    border-radius: 0.5rem;
    cursor: pointer;
  }
  .primary {
    background: var(--theme-accent);
    color: var(--theme-on-accent);
  }
</style>
