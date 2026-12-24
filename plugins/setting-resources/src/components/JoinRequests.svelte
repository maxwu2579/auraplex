<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { createEventDispatcher } from 'svelte'
  import { ensureEmployeeForPerson } from '@hcengineering/contact'
  import { AccountRole, type AccountUuid, getCurrentAccount } from '@hcengineering/core'
  import platform, { PlatformError, type IntlString } from '@hcengineering/platform'
  import { getClient, MessageBox, uiContext } from '@hcengineering/presentation'
  import { Label, showPopup } from '@hcengineering/ui'
  import { getAccountClient } from '../utils'
  import setting from '../plugin'
  import { requests, removeRequest } from '../joinRequests'

  export let teams: Array<{ id: string, name: string }>
  export let addEmployee: (uuid: AccountUuid, id: string) => Promise<void>
  const client = getAccountClient()
  const workspace = getClient()
  const me = getCurrentAccount()
  const dispatch = createEventDispatcher<{ approved: { uuid: AccountUuid, role: AccountRole } }>()
  const roles: Record<string, AccountRole.User | AccountRole.Maintainer> = {}
  const departments: Record<string, string> = {}
  let busy = false
  let notice: IntlString | undefined

  async function decide (uuid: AccountUuid, approve: boolean): Promise<void> {
    if (busy) return
    busy = true
    notice = undefined
    const team = departments[uuid]
    try {
      if (approve) {
        const { person, email, role } = await client.approveJoinRequest(uuid, roles[uuid] ?? AccountRole.User)
        dispatch('approved', { uuid, role })
        notice = setting.string.JoinSuccess
        if (team) {
          try {
            const account = { uuid, role, primarySocialId: email._id, socialIds: [email._id], fullSocialIds: [email] }
            const employee = await ensureEmployeeForPerson(uiContext, me, account, workspace, [email], person)
            if (!employee) throw new Error('Employee unavailable')
            await addEmployee(uuid, team)
          } catch {
            notice = setting.string.JoinPartial
          }
        }
      } else {
        await client.rejectJoinRequest(uuid)
        notice = setting.string.JoinRefused
      }
      removeRequest(uuid)
    } catch (err) {
      if (err instanceof PlatformError && err.status.code === platform.status.Conflict) {
        notice = setting.string.JoinHandled
        removeRequest(uuid)
      } else notice = setting.string.JoinFailed
    } finally {
      busy = false
    }
  }

  function reject (uuid: AccountUuid): void {
    showPopup(MessageBox, {
      label: setting.string.JoinReject,
      message: setting.string.JoinConfirm,
      okLabel: setting.string.JoinReject,
      action: async () => {
        await decide(uuid, false)
      }
    })
  }
</script>

{#if $requests.rows.length > 0}
  <section>
    <h3><Label label={setting.string.JoinHeader} /> · {$requests.rows.length}</h3>
    {#each $requests.rows as row (row.accountUuid)}
      <div class="request">
        <div class="identity">
          <strong>{row.name}</strong>
          <span>{row.email} · {new Date(row.createdOn).toLocaleString()}</span>
          {#if !row.verified}<span class="warning"><Label label={setting.string.JoinWarning} /></span>{/if}
        </div>
        <label
          ><Label label={setting.string.MemberPageCompanyRole} />
          <select
            disabled={busy}
            value={roles[row.accountUuid] ?? AccountRole.User}
            on:change={(e) => {
              roles[row.accountUuid] =
                e.currentTarget.value === AccountRole.Maintainer ? AccountRole.Maintainer : AccountRole.User
            }}
          >
            <option value={AccountRole.User}><Label label={setting.string.User} /></option>
            <option value={AccountRole.Maintainer}><Label label={setting.string.Maintainer} /></option>
          </select>
        </label>
        <label
          ><Label label={setting.string.MemberPageDepartment} />
          <select disabled={busy} bind:value={departments[row.accountUuid]}>
            <option value=""><Label label={setting.string.JoinNoDepartment} /></option>
            {#each teams as team (team.id)}<option value={team.id}>{team.name}</option>{/each}
          </select>
        </label>
        <button class="approve" disabled={busy} on:click={() => decide(row.accountUuid, true)}
          ><Label label={setting.string.JoinApprove} /></button
        >
        <button
          disabled={busy}
          on:click={() => {
            reject(row.accountUuid)
          }}><Label label={setting.string.JoinReject} /></button
        >
      </div>
    {/each}
  </section>
{/if}
{#if notice}<p role="status"><Label label={notice} /></p>{/if}
{#if $requests.failed}<p role="alert"><Label label={setting.string.JoinLoadFailed} /></p>{/if}

<style>
  section {
    max-height: 38vh;
    overflow: auto;
    flex-shrink: 0;
    padding: 1rem;
    border: 1px solid var(--theme-line);
    background: var(--theme-surface);
    border-radius: 0.75rem;
  }
  h3 {
    color: var(--theme-heading);
    margin: 0 0 0.65rem;
  }
  .request {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
    padding-block: 0.8rem;
    border-top: 1px solid var(--theme-line);
  }
  .identity {
    display: grid;
    gap: 0.25rem;
    flex: 1 1 15rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  span,
  label {
    color: var(--theme-muted);
    font-size: 0.85rem;
  }
  label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  .warning {
    color: var(--theme-warn);
  }
  button,
  select {
    color: var(--theme-text);
    background: var(--theme-surface);
    border: 1px solid var(--theme-control-border);
    border-radius: 0.4rem;
    padding: 0.5rem 0.7rem;
    max-width: 100%;
  }
  button {
    cursor: pointer;
  }
  button:disabled {
    cursor: wait;
    opacity: 0.6;
  }
  .approve {
    color: var(--theme-on-accent);
    background: var(--theme-accent);
    border-color: var(--theme-accent);
  }
</style>
