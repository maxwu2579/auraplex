<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { formatName } from '@hcengineering/contact'
  import type { OperationDomain } from '@hcengineering/core'
  import departments from '@hcengineering/departments'
  import { getClient } from '@hcengineering/presentation'
  import { Label, WorkSurface } from '@hcengineering/ui'
  import CallDetailsFields from './CallDetailsFields.svelte'

  interface Call {
    _id: string
    title?: string
    actor?: string
    time: number
    outcome: string
    note?: string
    incoming?: boolean
    canConfirm?: boolean
  }
  interface Person {
    id: string
    name: string
  }
  const s = departments.string
  const labels: Record<string, typeof s.CustomerConnected> = {
    pending: s.CustomerCallPending,
    connected: s.CustomerConnected,
    missed: s.CustomerMissed,
    voicemail: s.CustomerVoicemail,
    wrong: s.CustomerWrongNumber
  }
  let person = ''
  let rows: Call[] = []
  let people: Person[] = []
  let error = false
  let editing: string | undefined
  let note = ''
  let next = ''
  let busy = false

  async function confirm (call: Call, outcome: 'connected' | 'missed'): Promise<void> {
    if (busy) return
    busy = true
    try {
      const { value } = await getClient().domainRequest<{ success?: boolean }>('customer-work' as OperationDomain, {
        op: 'callConfirm',
        call: call._id,
        outcome,
        note: outcome === 'connected' ? note : '',
        next: outcome === 'connected' && next ? Date.parse(next + 'T00:00:00+08:00') : undefined
      })
      if (value?.success === false) throw new Error('Call already confirmed')
      editing = undefined
      await load()
    } catch {
      error = true
    } finally {
      busy = false
    }
  }
  let generation = 0

  async function load (): Promise<void> {
    const current = ++generation
    try {
      const { value } = await getClient().domainRequest<{ rows: Call[], people: Person[] }>(
        'customer-work' as OperationDomain,
        { op: 'callList', person }
      )
      if (generation !== current) return
      rows = value.rows
      people = value.people
      error = false
    } catch {
      if (generation === current) {
        rows = []
        error = true
      }
    }
  }
  onMount(() => {
    void load()
    return () => {
      generation++
    }
  })
</script>

<WorkSurface>
  <label
    ><Label label={s.DashboardEmployee} />
    <select bind:value={person} on:change={load}>
      <option value=""><Label label={s.DashboardEveryone} /></option>
      {#each people as employee (employee.id)}<option value={employee.id}>{formatName(employee.name)}</option>{/each}
    </select>
  </label>
  {#if error}<p role="alert"><Label label={s.DashboardError} /></p>{/if}
  {#each rows as call (call._id)}
    <article class="work-surface-card">
      <strong>{call.title ?? '—'}</strong> · {formatName(people.find(({ id }) => id === call.actor)?.name ?? '')}
      · <time>{new Date(call.time).toLocaleString()}</time>
      · <Label label={labels[call.outcome] ?? s.CustomerRecordCall} />
      {#if call.note}<p>{call.note}</p>{/if}
      {#if call.canConfirm}
        {#if editing === call._id}
          <form on:submit|preventDefault={() => confirm(call, 'connected')}>
            <CallDetailsFields bind:note bind:next />
            <button class="work-surface-button work-surface-primary" disabled={busy}
              ><Label label={s.DashboardSave} /></button
            >
            <button
              type="button"
              class="work-surface-button"
              on:click={() => {
                editing = undefined
              }}><Label label={s.DashboardCancel} /></button
            >
          </form>
        {:else}
          <button
            class="work-surface-button"
            disabled={busy}
            on:click={() => {
              note = ''
              next = ''
              editing = call._id
            }}><Label label={s.CustomerConnected} /></button
          >
          <button class="work-surface-button" disabled={busy} on:click={() => confirm(call, 'missed')}
            ><Label label={s.CustomerMissed} /></button
          >
        {/if}
      {/if}
    </article>
  {:else}
    {#if !error}<p><Label label={s.DashboardEmpty} /></p>{/if}
  {/each}
</WorkSurface>

<style>
  article {
    padding: 0.75rem;
    margin: 0.5rem 0;
    color: var(--theme-caption-color);
  }
  select {
    color: var(--theme-caption-color);
    background: var(--theme-button-default);
  }
</style>
