<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { getClient } from '@hcengineering/presentation'
  import { AccountRole, getCurrentAccount, type OperationDomain } from '@hcengineering/core'
  import { formatName } from '@hcengineering/contact'
  import departments from '@hcengineering/departments'
  import { Label, WorkSurface } from '@hcengineering/ui'
  import CustomerReplyQueue from './CustomerReplyQueue.svelte'
  import TaskFeed from './TaskFeed.svelte'
  import TaskRow from './TaskRow.svelte'
  import ProblemDesk from './ProblemDesk.svelte'
  import { problemSourceKey, taskProblemSource } from '../problems'

  const owner = getCurrentAccount().role === AccountRole.Owner
  const s = departments.string
  const sections = [s.TaskMailOverdue, s.TaskMailDueToday, s.TaskMailActiveOrders, s.TaskMailPendingApproval]
  let showTeam = false
  let sectionFilter: number | undefined
  onMount(() => {
    const check = (): void => {
      void getClient().domainRequest('customer-work' as OperationDomain, { op: 'callReminders' }).catch(() => {})
    }
    check()
    const timer = setInterval(check, 5 * 60_000)
    return () => { clearInterval(timer) }
  })
</script>

<WorkSurface>
<section class="today work-page">
  <h2><Label label={s.TodayTasks} /></h2>
  <ProblemDesk let:linked let:report={openReport} let:details>
  <CustomerReplyQueue />
  <TaskFeed includeDepartment let:mine let:reports let:manages let:now>
    {#if manages}
      <nav class="work-surface-tabs">
        <button class="work-surface-button" aria-pressed={!showTeam} on:click={() => { showTeam = false }}><Label label={s.TodayTasks} /></button>
        <button class="work-surface-button" aria-pressed={showTeam} on:click={() => { showTeam = true }}><Label label={s.MyDepartmentTasks} /></button>
      </nav>
    {/if}
    {#if manages && showTeam}
      {#each reports as report (report.person._id)}
        <details>
          <summary>{formatName(report.person.name)} · <Label label={s.TaskOverdueCount} params={{ count: report.overdue.length }} /></summary>
          <ul>{#each report.overdue as item (item.source._id)}<TaskRow {item} {now} overdue actions={owner} reportProblems={owner} problem={linked.get(problemSourceKey(taskProblemSource(item)))}
            on:report={(event) => openReport(event.detail)} on:problem={(event) => details(event.detail)} />{/each}</ul>
        </details>
      {:else}
        <p><Label label={s.TaskEmpty} /></p>
      {/each}
    {:else}
      <nav class="work-surface-tabs">
        <button class="work-surface-button" aria-pressed={sectionFilter === undefined} on:click={() => { sectionFilter = undefined }}>
          <Label label={s.DashboardAll} /> <span class="work-surface-count">{mine.length}</span>
        </button>
        {#each sections as label, section}
          <button class="work-surface-button" aria-pressed={sectionFilter === section} on:click={() => { sectionFilter = section }}>
            <Label {label} /> <span class="work-surface-count">{mine.filter((row) => row.section === section).length}</span>
          </button>
        {/each}
      </nav>
      {#if !mine.some((row) => sectionFilter === undefined || row.section === sectionFilter)}
        <p><Label label={s.TaskEmpty} /></p>
      {/if}
      {#each sections as label, section}
        {@const sectionRows = mine.filter((row) => row.section === section)}
        {#if sectionRows.length > 0 && (sectionFilter === undefined || sectionFilter === section)}
          <h3 class="work-section-title" class:overdue={section === 0}><Label {label} /></h3>
          <ul>
            {#each sectionRows as { item } (item.source._id)}
              <TaskRow {item} {now} overdue={section === 0} actions reportProblems problem={linked.get(problemSourceKey(taskProblemSource(item)))}
                on:report={(event) => openReport(event.detail)} on:problem={(event) => details(event.detail)} />
            {/each}
          </ul>
        {/if}
      {/each}
    {/if}
  </TaskFeed>
  </ProblemDesk>
</section>
</WorkSurface>

<style>
  .today { overflow: auto; flex: 1; padding: clamp(0.75rem, 3vw, 2rem); color: var(--theme-caption-color); }
  nav { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  nav button { padding: 0.55rem 0.75rem; color: var(--theme-caption-color); }
  nav button[aria-pressed='true'] { color: var(--theme-link-color); }
  ul { padding: 0; margin: 0 0 1rem; }
  details { border-bottom: 1px solid var(--theme-divider-color); padding: 0.65rem 0; }
  summary { cursor: pointer; }
  .today h3.overdue { color: var(--theme-overdue); }
</style>
