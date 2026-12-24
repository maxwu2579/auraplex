<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import departments, {
    singaporeZone,
    taskDayMs,
    type ProblemView,
    type ScheduledTask
  } from '@hcengineering/departments'
  import { getCurrentEmployee } from '@hcengineering/contact'
  import core, { AccountRole, getCurrentAccount, hasAccountRole } from '@hcengineering/core'
  import { departmentModuleLevel, getClient } from '@hcengineering/presentation'
  import processModel from '@hcengineering/process'
  import type { ToDo } from '@hcengineering/time'
  import { Label, WorkMenu, languageStore } from '@hcengineering/ui'
  import { createEventDispatcher } from 'svelte'
  import { translateCB } from '@hcengineering/platform'
  import { taskProblemSource } from '../problems'

  export let item: ScheduledTask
  export let now: number
  export let overdue: boolean
  export let actions = false
  export let problem: ProblemView | undefined = undefined
  export let reportProblems = false
  const dispatch = createEventDispatcher()
  const s = departments.string
  const client = getClient()
  const me = getCurrentAccount().uuid
  const owner = getCurrentAccount().role === AccountRole.Owner
  const member = hasAccountRole(getCurrentAccount(), AccountRole.User)
  let busy = false
  let failed = false
  let moreLabel = ''
  $: translateCB(s.TodayMoreActions, {}, $languageStore, (label) => {
    moreLabel = label
  })

  async function finish (): Promise<void> {
    if (busy) return
    busy = true
    failed = false
    try {
      if (item.kind === 'todo') {
        const todo = item.source as ToDo
        const ops = client.apply(todo._id, 'today-task-complete')
        ops.match(todo._class, { _id: todo._id, doneOn: null, user: todo.user })
        const employee = getCurrentEmployee()
        await ops.update(todo, { doneOn: Date.now(), ...(owner && employee !== undefined ? { user: employee } : {}) })
        if (!(await ops.commit()).result) throw new Error('Task already completed')
      }
      if (item.order !== undefined) {
        const { doc, stage } = item.order
        const ops = client.apply(doc._id, 'today-task-complete')
        await ops.createDoc(departments.class.OrderAction, core.space.Workspace, {
          order: doc._id,
          kind: 'complete',
          stage: stage.id,
          actor: me
        })
        if (!(await ops.commit()).result) throw new Error('Order action refused')
      }
    } catch {
      failed = true
    } finally {
      busy = false
    }
  }

  $: actionableTodo =
    item.kind === 'todo' && !client.getHierarchy().isDerived(item.source._class, processModel.class.ProcessToDo)
  $: due =
    item.due === undefined
      ? ''
      : new Intl.DateTimeFormat($languageStore, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: singaporeZone
      }).format(item.due)
  $: source = actionableTodo || item.kind !== 'todo' ? taskProblemSource(item) : undefined
  $: typeLabel =
    item.kind === 'order'
      ? s.TaskTypeOrder
      : item.kind === 'issue'
        ? s.TaskTypeIssue
        : item.kind === 'approval'
          ? s.TaskTypeApproval
          : s.TaskTypeTodo
</script>

<li>
  <a href={item.href}>{item.title}</a>
  <div class="task-meta">
    <span class="tag"><Label label={typeLabel} /></span>
    {#if due}<time datetime={new Date(item.due ?? 0).toISOString()}>{due}</time>{/if}
    {#if overdue && item.due !== undefined}
      <span class="late"
        ><Label label={s.OrderOverdueDays} params={{ count: Math.ceil((now - item.due) / taskDayMs) }} /></span
      >
    {/if}
  </div>
  <div class="task-actions">
    {#if actions && actionableTodo && (item.assignee === me || owner)}
      <label
        ><input
          type="checkbox"
          checked={false}
          disabled={busy}
          on:change={(event) => {
            event.currentTarget.checked = false
            void finish()
          }}
        />
        <Label label={s.TaskFinishTodo} /></label
      >
    {:else if actions && item.order?.stage.status === 'active' && (item.assignee === me || owner) && $departmentModuleLevel('orders') !== 'none'}
      <button disabled={busy} on:click={finish}><Label label={s.OrderCompleteStage} /></button>
    {/if}
    {#if member && reportProblems && source !== undefined && (item.assignee === me || owner)}
      {#if problem !== undefined}
        <button on:click={() => dispatch('problem', problem?._id)}>
          <Label
            label={problem.status === 'resolved' ? s.ProblemResolved : s.ProblemReportedTo}
            params={{ department: problem.departmentName }}
          />
        </button>
      {/if}
      {#if problem?.status !== 'open'}
        <WorkMenu compact label={moreLabel} let:close>
          <button
            on:click={() => {
              close()
              dispatch('report', source)
            }}><Label label={s.ProblemReport} /></button
          >
        </WorkMenu>
      {/if}
    {/if}
    {#if failed}<span role="alert"><Label label={s.OrderActionDenied} /></span>{/if}
  </div>
</li>

<style>
  li {
    list-style: none;
    display: grid;
    grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, auto);
    gap: var(--theme-work-gap);
    align-items: center;
    padding: var(--theme-work-gap) var(--theme-card-padding);
    background: var(--theme-surface);
    border-bottom: 1px solid var(--theme-line);
    overflow-wrap: anywhere;
  }
  a {
    color: var(--theme-heading);
    font-weight: 600;
  }
  a:hover {
    color: var(--theme-link-color);
    text-decoration: underline;
  }
  .task-meta,
  .task-actions {
    display: flex;
    gap: var(--theme-work-gap);
    align-items: center;
    flex-wrap: wrap;
    min-width: 0;
  }
  .task-actions {
    justify-content: flex-end;
  }
  .task-meta {
    color: var(--theme-muted);
    font-size: var(--theme-section-size);
    font-variant-numeric: tabular-nums;
  }
  .tag,
  .late {
    padding: var(--theme-work-gap-xs) var(--theme-work-gap);
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
  }
  .late {
    color: var(--theme-overdue);
  }
  button {
    padding: var(--theme-work-gap-xs) var(--theme-work-gap);
    color: var(--theme-text);
    background: var(--theme-surface);
    min-height: var(--theme-row-control-height);
    border: 1px solid var(--theme-control-border);
    border-radius: var(--theme-card-radius);
    cursor: pointer;
  }
  @media (max-width: 60rem) {
    li {
      grid-template-columns: minmax(0, 1fr) minmax(0, auto);
    }
    li > a {
      grid-column: 1 / -1;
    }
  }
  @media (max-width: 40rem) {
    li {
      grid-template-columns: minmax(0, 1fr);
    }
    .task-actions {
      justify-content: flex-start;
    }
  }
</style>
