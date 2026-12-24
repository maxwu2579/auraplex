<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { AccountUuid, StepFields } from '@hcengineering/core'
  import { formatName, type Employee } from '@hcengineering/contact'
  import departments, { type DepartmentAccess } from '@hcengineering/departments'
  import { Label } from '@hcengineering/ui'
  export let value: StepFields<AccountUuid>
  export let staff: Employee[]
  export let team: DepartmentAccess | undefined
  export let disabled = false
  // A cleared number field gives null; an empty estimate means no estimate.
  $: if (value.estimateDays === null) value.estimateDays = undefined
  $: members = new Set(team ? [...team.administrators, ...team.supervisors, ...team.employees] : [])
</script>

<label
  ><Label label={departments.string.FlowStep} />
  <input {disabled} bind:value={value.name} maxlength="60" required />
</label>
<label
  ><Label label={departments.string.OrderPage9} />
  <select disabled={disabled || !team} bind:value={value.assignee}>
    <option value={undefined}><Label label={departments.string.OrderUnassigned} /></option>
    {#each staff as person (person._id)}
      {#if person.personUuid && members.has(person.personUuid)}
        <option value={person.personUuid}>{formatName(person.name)}</option>
      {/if}
    {/each}
  </select>
</label>
<label
  ><Label label={departments.string.StepEstimate} />
  <input {disabled} type="number" min="1" step="1" bind:value={value.estimateDays} />
</label>

<style>
  label {
    display: flex;
    gap: 0.35rem;
    align-items: center;
    color: var(--theme-muted);
    flex-wrap: wrap;
  }
  input,
  select {
    color: var(--theme-text);
    background: var(--theme-surface);
    border: 1px solid var(--theme-control-border);
    border-radius: 0.35rem;
    padding: 0.45rem;
    max-width: 100%;
  }
  input[type='number'] {
    width: 6rem;
  }
</style>
