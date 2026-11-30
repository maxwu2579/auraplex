<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { formatName } from '@hcengineering/contact'
  import type { OperationDomain } from '@hcengineering/core'
  import departments from '@hcengineering/departments'
  import { getClient } from '@hcengineering/presentation'
  import { Label, WorkSurface } from '@hcengineering/ui'

  interface Reply {
    customer: string, name: string, company?: string, message: string, at: number, source: 'mail' | 'whatsapp'
  }
  export let showEmpty = false
  export let source: 'mail' | 'whatsapp' | undefined = undefined
  $: displayed = source === undefined ? rows : rows.filter((row) => row.source === source)
  const client = getClient()
  const s = departments.string
  const domain = 'customer-work' as OperationDomain
  let visible = false
  let rows: Reply[] = []
  let people: Array<{ id: string, name: string }> = []
  let assign: Reply | undefined
  let chosen = ''
  let error = false
  let busy = false
  let generation = 0
  async function load (): Promise<void> {
    const current = ++generation
    try {
      const { value } = await client.domainRequest<{ rows: Reply[], people: typeof people, visible: boolean }>(domain, { op: 'queue' })
      if (current !== generation) return
      rows = value.rows
      people = value.people
      visible = value.visible
    } catch { error = true }
  }
  async function claim (row: Reply, assignee?: string): Promise<void> {
    if (busy) return
    busy = true
    error = false
    try {
      const { value } = await client.domainRequest<{ success?: boolean }>(domain, { op: 'claim', customer: row.customer, assignee })
      if (value?.success === false) throw new Error('Already assigned')
      assign = undefined
    } catch { error = true } finally {
      busy = false
      await load()
    }
  }
  onMount(() => {
    void load()
    const timer = setInterval(() => { void load() }, 45_000)
    return () => { clearInterval(timer); generation++ }
  })
</script>

{#if visible && (showEmpty || rows.length > 0)}
  <WorkSurface>
  <section class="reply-queue">
    <h3><Label label={s.CustomerReplies} params={{ count: displayed.length }} /></h3>
    <p><Label label={s.CustomerReplyWindow} /></p>
    {#if error}<p role="alert"><Label label={s.DashboardError} /></p>{/if}
    {#each displayed as row (row.customer)}
      <div class="reply work-surface-card">
        <strong>{row.source === 'whatsapp' ? formatName(row.name) : row.name}{row.company ? ' · ' + row.company : ''}</strong>
        <time>{new Date(row.at).toLocaleString()}</time>
        <p>{row.message}</p>
        <div class="reply-actions">
          <button class="work-surface-button work-surface-primary" disabled={busy} on:click={() => claim(row)}><Label label={s.CustomerClaim} /></button>
          <button class="work-surface-button" on:click={() => { assign = row; chosen = '' }}><Label label={s.CustomerAssign} /></button>
        </div>
        {#if assign?.customer === row.customer}
          <select bind:value={chosen}>
            <option value=""><Label label={s.DashboardEmployee} /></option>
            {#each people as employee (employee.id)}<option value={employee.id}>{formatName(employee.name)}</option>{/each}
          </select>
          <button disabled={busy || chosen === ''} on:click={() => claim(row, chosen)}><Label label={s.DashboardSave} /></button>
        {/if}
      </div>
    {/each}
  </section>
</WorkSurface>
{/if}

<style>
  .reply-queue { color: var(--theme-caption-color); margin: 0 0 .8rem; }
  .reply { border: 1px solid var(--theme-divider-color); border-radius: 8px; padding: .65rem; margin: .5rem 0; background: var(--theme-popup-color); }
  .reply time { color: var(--theme-content-color); font-size: .8rem; margin-inline-start: .5rem; }
  p { overflow-wrap: anywhere; }
  .reply-actions { display: flex; gap: .4rem; align-items: center; }
  .reply-actions button { margin-inline-end: 0; white-space: nowrap; }
  button, select { border: 1px solid var(--theme-divider-color); border-radius: .3rem; padding: .35rem .55rem; margin-inline-end: .35rem; color: var(--theme-caption-color); }
  button.primary { color: var(--theme-link-color); background: var(--theme-bg-accent-color); }
  [role='alert'] { color: var(--theme-error-color); }
</style>
