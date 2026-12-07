<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import departments, { singaporeZone, taskDayMs, type ProblemView, type ScheduledTask } from '@hcengineering/departments'
  import { getCurrentEmployee } from '@hcengineering/contact'
  import core, { AccountRole, getCurrentAccount, hasAccountRole } from '@hcengineering/core'
  import { departmentModuleLevel, getClient } from '@hcengineering/presentation'
  import processModel from '@hcengineering/process'
  import type { ToDo } from '@hcengineering/time'
  import { Label, languageStore } from '@hcengineering/ui'
  import { createEventDispatcher } from 'svelte'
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
          order: doc._id, kind: 'complete', stage: stage.id, actor: me
        })
        if (!(await ops.commit()).result) throw new Error('Order action refused')
      }
    } catch {
      failed = true
    } finally {
      busy = false
    }
  }

  $: actionableTodo = item.kind === 'todo' && !client.getHierarchy().isDerived(item.source._class, processModel.class.ProcessToDo)
  $: due = item.due === undefined ? '' : new Intl.DateTimeFormat($languageStore, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: singaporeZone
  }).format(item.due)
  $: source = actionableTodo || item.kind !== 'todo' ? taskProblemSource(item) : undefined
  $: typeLabel = item.kind === 'order' ? s.TaskTypeOrder : item.kind === 'issue' ? s.TaskTypeIssue
    : item.kind === 'approval' ? s.TaskTypeApproval : s.TaskTypeTodo
</script>

<li class:overdue>
  <a href={item.href}>{item.title}</a>
  <span class="tag"><Label label={typeLabel} /></span>
  {#if due}<time datetime={new Date(item.due ?? 0).toISOString()}>{due}</time>{/if}
  {#if overdue && item.due !== undefined}
    <span><Label label={s.OrderOverdueDays} params={{ count: Math.ceil((now - item.due) / taskDayMs) }} /></span>
  {/if}
  {#if actions && actionableTodo && (item.assignee === me || owner)}
    <label><input type="checkbox" checked={false} disabled={busy} on:change={(event) => {
      event.currentTarget.checked = false
      void finish()
    }} /> <Label label={s.TaskFinishTodo} /></label>
  {:else if actions && item.order?.stage.status === 'active' && (item.assignee === me || owner) && $departmentModuleLevel('orders') !== 'none'}
    <button disabled={busy} on:click={finish}><Label label={s.OrderCompleteStage} /></button>
  {/if}
  {#if member && reportProblems && source !== undefined && (item.assignee === me || owner)}
    {#if problem !== undefined}
      <button on:click={() => dispatch('problem', problem?._id)}>
        <Label label={problem.status === 'resolved' ? s.ProblemResolved : s.ProblemReportedTo} params={{ department: problem.departmentName }} />
      </button>
    {/if}
    {#if problem?.status !== 'open'}
      <button on:click={() => dispatch('report', source)}><Label label={s.ProblemReport} /></button>
    {/if}
  {/if}
  {#if failed}<span role="alert"><Label label={s.OrderActionDenied} /></span>{/if}
</li>

<style>
  li { list-style: none; display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; padding: 0.6rem 0; }
  a { color: var(--theme-link-color); overflow-wrap: anywhere; }
  .tag { border: 1px solid var(--theme-divider-color); padding: 0.1rem 0.4rem; border-radius: 0.4rem; }
  .overdue, .overdue a { color: var(--theme-error-color); }
  button { padding: 0.4rem 0.8rem; color: var(--theme-caption-color); background: var(--theme-button-default); border: 1px solid var(--theme-button-border); border-radius: 0.4rem; cursor: pointer; }
</style>
