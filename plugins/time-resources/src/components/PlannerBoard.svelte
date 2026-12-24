<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { formatName, type Employee } from '@hcengineering/contact'
  import {
    AccountRole,
    compareWorkPriority,
    getCurrentAccount,
    type OperationDomain,
    type Ref,
    type WorkPriority
  } from '@hcengineering/core'
  import { getClient } from '@hcengineering/presentation'
  import { openDocFromRef } from '@hcengineering/view-resources'
  import time, { plannerPriority, plannerPriorityValue, type PlannerStatus, type ToDo } from '@hcengineering/time'
  import { Label, WorkCard, WorkPrioritySelect, WorkSurface, languageStore, showPanel } from '@hcengineering/ui'
  import { translate } from '@hcengineering/platform'

  const client = getClient()
  const domain = 'planner-board' as OperationDomain
  const columns: PlannerStatus[] = ['backlog', 'todo', 'inProgress', 'blocked', 'done', 'cancelled']
  const s = time.string
  const labels = [
    s.PlannerBacklog,
    s.PlannerTodo,
    s.PlannerInProgress,
    s.PlannerBlocked,
    s.PlannerDone,
    s.PlannerCancelled
  ]
  const sources = [s.PlannerOrder, s.PlannerApplication, s.PlannerProspect, s.PlannerManual]
  let labelsText: string[] = []
  let sourceText: string[] = []
  let docs: ToDo[] = []
  let people: Employee[] = []
  let me: Ref<Employee> | undefined
  let selected = ''
  let onlyMine = false
  let priority: WorkPriority | '' = ''
  const owner = getCurrentAccount().role === AccountRole.Owner
  let search = ''
  let error = false
  let dragged: ToDo | undefined
  let hover: PlannerStatus | undefined
  let blocked: ToDo | undefined
  let reason = ''
  let ticket = 0

  async function load (): Promise<void> {
    const token = ++ticket
    try {
      const { value } = await client.domainRequest<{ todos: ToDo[], people: Employee[], mine?: Ref<Employee> }>(
        domain,
        { op: 'list' }
      )
      if (token !== ticket) return
      docs = value.todos
      people = value.people
      me = value.mine
      error = false
    } catch {
      if (token === ticket) error = true
    }
  }

  async function text (locale: string): Promise<void> {
    labelsText = await Promise.all(labels.map(async (label) => await translate(label, {}, locale)))
    sourceText = await Promise.all(sources.map(async (label) => await translate(label, {}, locale)))
  }
  $: void text($languageStore)

  function columnFor (item: ToDo): PlannerStatus {
    if (item.doneOn != null) return 'done'
    return item.auraplexStatus === undefined || item.auraplexStatus === 'done' ? 'todo' : item.auraplexStatus
  }

  function origin (item: ToDo): number {
    const cls = item.attachedToClass ?? ''
    if (cls.startsWith('departments:class:Order')) return 0
    if (cls.startsWith('card:') || item._class.startsWith('process:')) return 1
    if (cls.startsWith('prospects:')) return 2
    return 3
  }

  async function open (item: ToDo): Promise<void> {
    if (origin(item) !== 3 && (await openDocFromRef(item.attachedToClass, item.attachedTo))) return
    showPanel(time.component.EditToDo, item._id, item._class, 'content')
  }

  async function move (item: ToDo, status: PlannerStatus, note?: string): Promise<void> {
    if (status === columnFor(item)) return
    if (status === 'blocked' && note === undefined) {
      blocked = item
      reason = ''
      return
    }
    try {
      const result = await client.domainRequest<{ success?: boolean }>(domain, {
        op: 'move',
        id: item._id,
        status,
        reason: note
      })
      if (result.value?.success === false) throw new Error('Board card changed')
      await load()
    } catch {
      error = true
    }
  }

  async function setPriority (item: ToDo, priority: WorkPriority | ''): Promise<void> {
    if (priority === '') return
    try {
      const result = await client.domainRequest<{ success?: boolean }>(domain, {
        op: 'priority',
        id: item._id,
        priority: plannerPriorityValue[priority]
      })
      if (result.value?.success === false) throw new Error('Board card changed')
      await load()
    } catch {
      error = true
    }
  }

  function selectStatus (item: ToDo, event: Event): void {
    const select = event.currentTarget as HTMLSelectElement
    void move(item, select.value as PlannerStatus)
    select.value = columnFor(item)
  }

  function drop (status: PlannerStatus): void {
    const item = dragged
    dragged = undefined
    hover = undefined
    if (item !== undefined) void move(item, status)
  }

  $: names = new Map(people.map((person) => [person._id, formatName(person.name)]))
  $: available = docs.filter(
    (item) =>
      (!onlyMine || item.user === me) &&
      (priority === '' || plannerPriority(item.priority) === priority) &&
      (selected === '' || item.user === selected) &&
      item.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  )
  $: rows = columns.map((column) =>
    available
      .filter((item) => columnFor(item) === column)
      .sort(
        (a, b) =>
          compareWorkPriority(plannerPriority(a.priority), plannerPriority(b.priority)) ||
          (a.dueDate ?? Number.MAX_SAFE_INTEGER) - (b.dueDate ?? Number.MAX_SAFE_INTEGER)
      )
  )
  onMount(() => {
    void load()
    const timer = setInterval(() => {
      void load()
    }, 15_000)
    return () => {
      clearInterval(timer)
      ticket++
    }
  })
</script>

<WorkSurface>
  <div class="planner-board work-page">
    <header>
      <input type="search" bind:value={search} aria-labelledby="planner-search-label" />
      <span id="planner-search-label"><Label label={s.PlannerSearch} /></span>
      <label
        ><Label label={s.PlannerMember} />
        <select bind:value={selected}>
          <option value=""><Label label={s.PlannerEveryone} /></option>
          {#each people as person (person._id)}<option value={person._id}>{names.get(person._id)}</option>{/each}
        </select>
      </label>
      <WorkPrioritySelect
        value={priority}
        allowAll
        on:change={(event) => {
          priority = event.detail
        }}
      />
      <label><input type="checkbox" bind:checked={onlyMine} /> <Label label={s.PlannerOnlyMine} /></label>
    </header>
    {#if error}<p role="alert"><Label label={s.PlannerUpdateFailed} /></p>{/if}
    {#if blocked}
      <form
        class="block-note"
        on:submit|preventDefault={() => {
          if (blocked !== undefined) void move(blocked, 'blocked', reason)
          blocked = undefined
        }}
      >
        <label><Label label={s.PlannerBlockedReason} /> <input bind:value={reason} maxlength="500" /></label>
        <button><Label label={s.PlannerSave} /></button>
        <button
          type="button"
          on:click={() => {
            blocked = undefined
          }}><Label label={s.PlannerCancel} /></button
        >
      </form>
    {/if}
    <div class="columns">
      {#each columns as column, index (column)}
        <section
          class:drop-target={hover === column}
          aria-label={labelsText[index]}
          on:dragover|preventDefault={() => {
            hover = column
          }}
          on:drop|preventDefault={() => {
            drop(column)
          }}
        >
          <h2><Label label={labels[index]} /> <span class="work-surface-count">{rows[index].length}</span></h2>
          {#each rows[index] as item (item._id)}
            {@const due = item.dueDate == null ? '' : new Date(item.dueDate).toLocaleDateString($languageStore)}
            <WorkCard
              title={item.title}
              label={sourceText[origin(item)] ?? ''}
              code={item.title.match(/ORD-\d+/)?.[0] ?? ''}
              subtitle={item.auraplexBlockedReason ?? ''}
              {due}
              late={item.doneOn == null && item.dueDate != null && item.dueDate < Date.now()}
              priority={plannerPriority(item.priority)}
              assignee={names.get(item.user) ?? ''}
              draggable={owner || item.user === me}
              on:dragstart={(event) => {
                dragged = item
                event.dataTransfer?.setData('text/plain', item._id)
              }}
              on:dragend={() => {
                dragged = undefined
                hover = undefined
              }}
              on:click={() => open(item)}
            >
              <svelte:fragment slot="footer">
                <select
                  class="move"
                  aria-label={item.title}
                  value={column}
                  disabled={!owner && item.user !== me}
                  on:change={(event) => {
                    selectStatus(item, event)
                  }}
                >
                  {#each columns as option, i}<option value={option}>{labelsText[i] ?? option}</option>{/each}
                </select>
                {#if owner || item.user === me}
                  <WorkPrioritySelect
                    value={plannerPriority(item.priority)}
                    on:change={(event) => setPriority(item, event.detail)}
                  />
                {/if}
              </svelte:fragment>
            </WorkCard>
          {/each}
        </section>
      {/each}
    </div>
  </div>
</WorkSurface>

<style>
  .planner-board {
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 1rem;
    overflow: auto;
    flex: 1;
    color: var(--theme-caption-color);
  }
  header,
  .block-note {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    flex-wrap: wrap;
    margin-bottom: 0.75rem;
  }
  header label,
  .block-note label {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }
  input,
  select,
  button {
    color: var(--theme-caption-color);
    background: var(--theme-button-default);
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.3rem;
    padding: 0.35rem;
  }
  .columns {
    display: grid;
    grid-template-columns: repeat(6, minmax(12rem, 1fr));
    align-items: stretch;
    gap: 0.65rem;
    flex: 1 0 auto;
  }
  section {
    min-height: 7rem;
    padding: 0.6rem;
    border-radius: var(--theme-card-radius);
    border: 1px solid var(--theme-line);
    background: var(--theme-column-background);
  }
  h2 {
    font-size: var(--theme-section-size);
    display: flex;
    gap: 0.45rem;
    align-items: center;
    text-transform: uppercase;
    margin: 0 0 0.65rem;
  }
  h2 span {
    border-radius: 1rem;
    padding: 0.12rem 0.5rem;
    background: var(--theme-button-default);
  }
  .drop-target {
    border-color: var(--theme-link-color);
  }
  .move {
    max-width: 100%;
  }
  [role='alert'] {
    color: var(--theme-error-color);
  }
  @media (max-width: 680px) {
    .columns {
      grid-template-columns: 1fr;
    }
  }
</style>
