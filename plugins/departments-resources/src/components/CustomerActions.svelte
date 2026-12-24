<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import contact, { formatName } from '@hcengineering/contact'
  import { onMount } from 'svelte'
  import type { OperationDomain } from '@hcengineering/core'
  import departments from '@hcengineering/departments'
  import { getClient } from '@hcengineering/presentation'
  import { Label } from '@hcengineering/ui'
  import CallDetailsFields from './CallDetailsFields.svelte'

  export let customer: string
  export let phone = ''
  export let prospect = false
  export let summary = false
  const client = getClient()
  const domain = 'customer-work' as OperationDomain
  const s = departments.string
  const options = [
    { id: 'connected', label: s.CustomerConnected },
    { id: 'missed', label: s.CustomerMissed },
    { id: 'voicemail', label: s.CustomerVoicemail },
    { id: 'wrong', label: s.CustomerWrongNumber }
  ]
  let open = false
  let loaded = false
  let error = false
  let busy = false
  let outcome = options[0].id
  let note = ''
  let next = ''
  let labels = ''
  let assignee = ''
  let calls: Array<{ _id: string, time: number, outcome: string, note: string, next?: number }> = []
  $: digits = phone.replace(/[^0-9]/g, '')
  async function load (): Promise<void> {
    try {
      const { value } = await client.domainRequest<{ labels: string[], calls: typeof calls, assignee?: string }>(
        domain,
        { op: 'history', customer, prospect }
      )
      labels = value.labels.join(', ')
      calls = value.calls
      if (summary && value.assignee !== undefined) {
        const employee = await client.findOne(contact.mixin.Employee, {
          personUuid: value.assignee as import('@hcengineering/core').AccountUuid
        })
        assignee = employee === undefined ? '' : formatName(employee.name)
      }
      loaded = true
    } catch {
      loaded = false
    }
  }
  async function save (op: 'call' | 'tags'): Promise<void> {
    if (busy) return
    busy = true
    error = false
    try {
      const { value } = await client.domainRequest<{ success?: boolean }>(domain, {
        customer,
        prospect,
        op,
        outcome,
        note,
        next: next ? Date.parse(next + 'T00:00:00+08:00') : undefined,
        labels: labels
          .split(/[,，]/)
          .map((item) => item.trim())
          .filter(Boolean)
      })
      if (value?.success === false) throw new Error('Customer changed')
      if (op === 'call') {
        note = ''
        next = ''
      }
      await load()
    } catch {
      error = true
    } finally {
      busy = false
    }
  }
  onMount(() => {
    void load()
  })
</script>

<div class="customer-actions">
  {#if summary && loaded}
    <p><Label label={s.FlowAssignee} params={{ name: assignee || '—' }} /></p>
    <p><Label label={s.CustomerLabels} /> · {labels || '—'}</p>
  {/if}
  {#if /^\d{5,20}$/.test(digits) && !phone.includes('@')}
    <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer"
      ><Label label={s.CustomerCallWhatsApp} /></a
    >
  {/if}
  {#if loaded}
    <button
      type="button"
      on:click={() => {
        open = !open
      }}><Label label={s.CustomerRecordCall} /></button
    >
  {/if}
  {#if open && loaded}
    <div class="form">
      <label
        ><Label label={s.CustomerCallOutcome} /><select bind:value={outcome}>
          {#each options as option (option.id)}<option value={option.id}><Label label={option.label} /></option>{/each}
        </select></label
      >
      <CallDetailsFields bind:note bind:next />
      <button type="button" disabled={busy} on:click={() => save('call')}><Label label={s.DashboardSave} /></button>
      <label><Label label={s.CustomerLabels} /><input bind:value={labels} /></label>
      <button type="button" disabled={busy} on:click={() => save('tags')}><Label label={s.DashboardSave} /></button>
      {#if error}<p role="alert"><Label label={s.DashboardError} /></p>{/if}
    </div>
  {/if}
  {#if loaded && (open || summary)}
    {#each open ? calls : calls.slice(0, 3) as call (call._id)}
      <p>
        <Label label={options.find((option) => option.id === call.outcome)?.label ?? s.CustomerRecordCall} />
        · {new Date(call.time).toLocaleString()}
        {call.note}
        {#if call.next}
          · <Label label={s.CustomerNextDate} /> {new Date(call.next).toLocaleDateString()}{/if}
      </p>
    {/each}
  {/if}
</div>

<style>
  .customer-actions {
    margin-block: 0.5rem;
    color: var(--theme-caption-color);
  }
  a {
    color: var(--theme-link-color);
    margin-inline-end: 0.5rem;
  }
  button,
  input,
  select,
  textarea {
    color: var(--theme-caption-color);
    background: var(--theme-button-default);
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.35rem;
    padding: 0.4rem;
  }
  .form,
  label {
    display: grid;
    gap: 0.4rem;
  }
  .form {
    margin-top: 0.5rem;
  }
</style>
