<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { formatName } from '@hcengineering/contact'
  import type { OperationDomain } from '@hcengineering/core'
  import departments from '@hcengineering/departments'
  import { getClient } from '@hcengineering/presentation'
  import { Label, WorkSurface } from '@hcengineering/ui'

  interface Reply {
    customer: string
    name: string
    company?: string
    message: string
    at: number
    source: 'mail' | 'whatsapp'
  }
  export let showEmpty = false
  export let compact = false
  export let expanded = true
  export let count = 0
  export let available = false
  $: count = displayed.length
  $: available = visible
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
      const { value } = await client.domainRequest<{ rows: Reply[], people: typeof people, visible: boolean }>(domain, {
        op: 'queue'
      })
      if (current !== generation) return
      rows = value.rows
      people = value.people
      visible = value.visible
    } catch {
      error = true
    }
  }
  async function claim (row: Reply, assignee?: string): Promise<void> {
    if (busy) return
    busy = true
    error = false
    try {
      const { value } = await client.domainRequest<{ success?: boolean }>(domain, {
        op: 'claim',
        customer: row.customer,
        assignee
      })
      if (value?.success === false) throw new Error('Already assigned')
      assign = undefined
    } catch {
      error = true
    } finally {
      busy = false
      await load()
    }
  }
  onMount(() => {
    void load()
    const timer = setInterval(() => {
      void load()
    }, 45_000)
    return () => {
      clearInterval(timer)
      generation++
    }
  })
</script>

{#if expanded && visible && (showEmpty || rows.length > 0)}
  <WorkSurface>
    <section class="reply-queue">
      {#if !compact}<h3><Label label={s.CustomerReplies} params={{ count: displayed.length }} /></h3>{/if}
      <p><Label label={s.CustomerReplyWindow} /></p>
      {#if error}<p role="alert"><Label label={s.DashboardError} /></p>{/if}
      {#if compact && displayed.length === 0}<p><Label label={s.DashboardEmpty} /></p>{/if}
      {#each displayed as row (row.customer)}
        <div class="reply work-surface-card" class:compact>
          <strong
            >{row.source === 'whatsapp' ? formatName(row.name) : row.name}{row.company
              ? ' · ' + row.company
              : ''}</strong
          >
          {#if !compact}<time>{new Date(row.at).toLocaleString()}</time>{/if}
          <p>{row.message}</p>
          {#if compact}<time>{new Date(row.at).toLocaleString()}</time>{/if}
          <div class="reply-actions">
            <button
              class="work-surface-button"
              class:work-surface-primary={!compact}
              disabled={busy}
              on:click={() => claim(row)}><Label label={s.CustomerClaim} /></button
            >
            <button
              class="work-surface-button"
              on:click={() => {
                assign = row
                chosen = ''
              }}><Label label={s.CustomerAssign} /></button
            >
          </div>
          {#if assign?.customer === row.customer}
            <div class="reply-assignment">
              <select bind:value={chosen}>
                <option value=""><Label label={s.DashboardEmployee} /></option>
                {#each people as employee (employee.id)}<option value={employee.id}>{formatName(employee.name)}</option
                  >{/each}
              </select>
              <button disabled={busy || chosen === ''} on:click={() => claim(row, chosen)}
                ><Label label={s.DashboardSave} /></button
              >
            </div>
          {/if}
        </div>
      {/each}
    </section>
  </WorkSurface>
{/if}

<style>
  .reply-queue {
    container-type: inline-size;
  }
  .reply.compact {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) auto auto;
    align-items: center;
    gap: var(--theme-work-gap);
    padding: var(--theme-work-gap) var(--theme-card-padding);
    border-radius: var(--theme-card-radius);
  }
  .compact :is(strong, p, time) {
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
  }
  .compact time {
    font-variant-numeric: tabular-nums;
    color: var(--theme-muted);
    font-size: var(--theme-section-size);
  }
  .compact .reply-actions button {
    white-space: normal;
  }
  .reply-assignment {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: var(--theme-work-gap);
  }
  .reply-assignment select {
    min-width: 0;
    max-width: 100%;
  }
  @container (max-width: 40rem) {
    .reply.compact {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .compact time {
      grid-column: 2;
      grid-row: 1;
    }
    .compact p {
      grid-column: 1 / -1;
    }
    .compact .reply-actions {
      grid-column: 1 / -1;
      flex-wrap: wrap;
    }
  }
  @container (max-width: 18rem) {
    .reply.compact {
      grid-template-columns: minmax(0, 1fr);
    }
    .compact time {
      grid-column: 1;
      grid-row: auto;
    }
  }
  .reply-queue {
    color: var(--theme-caption-color);
    margin: 0 0 0.8rem;
  }
  .reply {
    border: 1px solid var(--theme-divider-color);
    border-radius: 8px;
    padding: 0.65rem;
    margin: 0.5rem 0;
    background: var(--theme-popup-color);
  }
  .reply time {
    color: var(--theme-content-color);
    font-size: 0.8rem;
    margin-inline-start: 0.5rem;
  }
  p {
    overflow-wrap: anywhere;
  }
  .reply-actions {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .reply-actions button {
    margin-inline-end: 0;
    white-space: nowrap;
  }
  button,
  select {
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.3rem;
    padding: 0.35rem 0.55rem;
    margin-inline-end: 0.35rem;
    color: var(--theme-caption-color);
  }
  button.primary {
    color: var(--theme-link-color);
    background: var(--theme-bg-accent-color);
  }
  [role='alert'] {
    color: var(--theme-error-color);
  }
</style>
