<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { Button, Label } from '@hcengineering/ui'
  import { formatName, type Employee } from '@hcengineering/contact'
  import { generateId, getCurrentAccount, type AccountUuid } from '@hcengineering/core'
  import departments, { type DepartmentAccess, type OrderFlowStage } from '@hcengineering/departments'
  import OrderFlowChart from './OrderFlowChart.svelte'
  import StepFields from './StepFields.svelte'
  import type { DraftStage } from './flow'

  export let stages: DraftStage[]
  export let depts: DepartmentAccess[]
  export let staff: Employee[]
  export let owner: boolean
  export let moduleCanEdit: boolean
  export let busy: boolean
  export let openStage = ''
  const me = getCurrentAccount()
  // A cleared number field gives null; an empty time limit means no limit.
  $: if (stages.some((stage) => stage.limitDays === null)) {
    stages = stages.map((stage) => ({ ...stage, limitDays: stage.limitDays ?? undefined }))
  }
  $: adminOf = (department?: string): boolean =>
    owner || (depts.find((it) => it._id === department)?.administrators.includes(me.uuid) ?? false)

  function changeTeam (stage: DraftStage, id: string): void {
    const dept = depts.find((item) => item._id === id)
    if (stage.name === depts.find((it) => it._id === stage.department)?.name && dept) stage.name = dept.name
    stage.department = dept?._id
    for (const step of stage.steps) delete step.assignee
    stages = [...stages]
  }

  function dropDepartment (id: string, position: number): void {
    const dept = depts.find((item) => item._id === id)
    if (!owner || dept === undefined || stages.length >= 30) return
    const stage = { id: generateId(), name: dept.name, department: dept._id, waitForPayment: position === 1, steps: [] }
    const next = [...stages]
    next.splice(position, 0, stage)
    stages = next
    openStage = stage.id
  }

  function dropStage (id: string, position: number): void {
    const from = stages.findIndex((item) => item.id === id)
    if (!owner || from < 0) return
    const next = [...stages]
    const [stage] = next.splice(from, 1)
    next.splice(position - Number(from < position), 0, stage)
    stages = next
  }

  function chooseApprover (stage: OrderFlowStage, value: string): void {
    stage.approval =
      value === ''
        ? undefined
        : value === 'admins'
          ? { by: 'deptAdmins' }
          : { by: 'person', person: value as AccountUuid }
    stages = [...stages]
  }

  function move (i: number, by: number): void {
    const j = i + by
    if (j < 0 || j >= stages.length) return
    const next = [...stages]
    ;[next[i], next[j]] = [next[j], next[i]]
    stages = next
  }
  function remove (i: number): void {
    stages = stages.filter((_, k) => k !== i)
  }
  function addStep (i: number): void {
    stages[i].steps = [...stages[i].steps, { name: '' }]
  }
  function removeStep (i: number, j: number): void {
    stages[i].steps = stages[i].steps.filter((_, k) => k !== j)
  }
</script>

<OrderFlowChart
  cards={stages.map((item) => ({
    ...item,
    department: depts.find((dept) => dept._id === item.department)?.name ?? ''
  }))}
  departments={depts.map((dept) => ({ id: dept._id, name: dept.name }))}
  editable={owner && !busy && moduleCanEdit}
  selected={openStage}
  on:select={(event) => {
    openStage = openStage === event.detail ? '' : event.detail
  }}
  on:dropDepartment={(event) => {
    dropDepartment(event.detail.id, event.detail.position)
  }}
  on:dropStage={(event) => {
    dropStage(event.detail.id, event.detail.position)
  }}
/>
{#each stages as stage, i (stage.id)}
  {#if stage.id === openStage}
    <div class="stage">
      <div class="row">
        <b>{i + 1}.</b>
        {#if owner && moduleCanEdit}
          <input bind:value={stage.name} maxlength="40" />
          <select
            value={stage.department ?? ''}
            on:change={(event) => {
              changeTeam(stage, event.currentTarget.value)
            }}
          >
            <option value=""><Label label={departments.string.FlowMissing} /></option>
            {#each depts as d (d._id)}<option value={d._id}>{d.name}</option>{/each}
          </select>
          <button
            disabled={i === 0}
            on:click={() => {
              move(i, -1)
            }}>↑</button
          >
          <button
            disabled={i === stages.length - 1}
            on:click={() => {
              move(i, 1)
            }}>↓</button
          >
          <Button
            kind="regular"
            label={departments.string.FlowDeleteStage}
            disabled={stages.length <= 1}
            on:click={() => {
              remove(i)
            }}
          />
        {:else}
          <span>{stage.name}</span>
          <span class="hint">（{depts.find((d) => d._id === stage.department)?.name ?? ''}）</span>
        {/if}
      </div>
      {#if owner && moduleCanEdit}
        {#if owner}<label
            ><input type="checkbox" bind:checked={stage.waitForPayment} />
            <Label label={departments.string.OrderWaitForPayment} /></label
          >{/if}
        <label
          ><Label label={departments.string.FlowTimeLimit} />
          <input type="number" min="1" step="1" bind:value={stage.limitDays} /></label
        >
        <label
          ><Label label={departments.string.FlowApprover} />
          <select
            value={stage.approval?.by === 'person' ? stage.approval.person : stage.approval ? 'admins' : ''}
            on:change={(event) => {
              chooseApprover(stage, event.currentTarget.value)
            }}
          >
            <option value=""><Label label={departments.string.FlowNoApproval} /></option>
            <option value="admins"><Label label={departments.string.FlowDepartmentAdmins} /></option>
            {#each staff as person (person._id)}
              {#if person.personUuid}<option value={person.personUuid}>{formatName(person.name)}</option>{/if}
            {/each}
          </select>
        </label>
      {/if}
      <div class="steps">
        {#each stage.steps as _, j (j)}
          <div class="row">
            <StepFields
              bind:value={stage.steps[j]}
              {staff}
              team={depts.find((dept) => dept._id === stage.department)}
              disabled={!moduleCanEdit || !adminOf(stage.department)}
            />
            {#if moduleCanEdit && adminOf(stage.department)}<button
                on:click={() => {
                  removeStep(i, j)
                }}>×</button
              >{/if}
          </div>
        {/each}
        {#if moduleCanEdit && adminOf(stage.department)}<Button
            kind="regular"
            disabled={stage.steps.length >= 50}
            label={departments.string.FlowAddStep}
            on:click={() => {
              addStep(i)
            }}
          />{/if}
      </div>
    </div>
  {/if}
{/each}

<style>
  .stage {
    margin-top: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.6rem;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.4rem;
  }
  .steps {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding-inline-start: 1rem;
  }
  .row > * {
    max-width: 100%;
  }
  .row {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
  }
  input,
  select,
  button {
    color: var(--theme-content-color);
    background: var(--theme-button-default);
    border: 1px solid var(--theme-button-border);
    padding: 0.35rem 0.6rem;
    border-radius: 0.3rem;
    font: inherit;
  }
  button {
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .hint {
    color: var(--theme-dark-color);
    margin: 0;
  }
</style>
