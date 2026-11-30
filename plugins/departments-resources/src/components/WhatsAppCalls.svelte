<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { formatName } from '@hcengineering/contact'
  import type { OperationDomain } from '@hcengineering/core'
  import departments from '@hcengineering/departments'
  import { getClient } from '@hcengineering/presentation'
  import { Label, WorkSurface } from '@hcengineering/ui'

  interface Call { _id: string, title?: string, actor?: string, time: number, outcome: string, note?: string }
  interface Person { id: string, name: string }
  const s = departments.string
  const labels: Record<string, typeof s.CustomerConnected> = {
    connected: s.CustomerConnected, missed: s.CustomerMissed, voicemail: s.CustomerVoicemail, wrong: s.CustomerWrongNumber
  }
  let person = ''
  let rows: Call[] = []
  let people: Person[] = []
  let error = false
  let generation = 0

  async function load (): Promise<void> {
    const current = ++generation
    try {
      const { value } = await getClient().domainRequest<{ rows: Call[], people: Person[] }>(
        'customer-work' as OperationDomain, { op: 'callList', person })
      if (generation !== current) return
      rows = value.rows
      people = value.people
      error = false
    } catch {
      if (generation === current) error = true
    }
  }
  onMount(() => {
    void load()
    return () => { generation++ }
  })
</script>

<WorkSurface>
  <label><Label label={s.DashboardEmployee} />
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
    </article>
  {:else}
    {#if !error}<p><Label label={s.DashboardEmpty} /></p>{/if}
  {/each}
</WorkSurface>

<style>
  article { padding: .75rem; margin: .5rem 0; color: var(--theme-caption-color); }
  select { color: var(--theme-caption-color); background: var(--theme-button-default); }
</style>
