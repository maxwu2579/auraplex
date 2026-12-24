<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount, tick } from 'svelte'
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
  const sectionOrder = [0, 3, 2, 1]
  let showTeam = false
  let replyCount = 0
  let replyVisible = false
  let replyExpanded = true
  let showEmptyReplies = false
  let replies: HTMLElement

  function selectSection (section?: number): void {
    showTeam = false
    sectionFilter = section
  }

  async function showReplies (): Promise<void> {
    replyExpanded = true
    showEmptyReplies = true
    await tick()
    replies?.scrollIntoView({ block: 'nearest' })
  }
  let sectionFilter: number | undefined
  onMount(() => {
    const check = (): void => {
      void getClient()
        .domainRequest('customer-work' as OperationDomain, { op: 'callReminders' })
        .catch(() => {})
    }
    check()
    const timer = setInterval(check, 5 * 60_000)
    return () => {
      clearInterval(timer)
    }
  })
</script>

<WorkSurface>
  <section class="today work-page">
    <ProblemDesk let:linked let:report={openReport} let:details>
      <TaskFeed includeDepartment let:mine let:reports let:manages let:now>
        <nav class="overview">
          {#each [0, 3, 2] as section}
            <button
              class="work-panel"
              class:late-count={section === 0 && mine.some((row) => row.section === section)}
              class:review-count={section === 3 && mine.some((row) => row.section === section)}
              aria-pressed={!showTeam && sectionFilter === section}
              on:click={() => {
                selectSection(section)
              }}
            >
              <Label label={sections[section]} /><strong>{mine.filter((row) => row.section === section).length}</strong>
            </button>
          {/each}
          {#if replyVisible}
            <button class="work-panel" on:click={showReplies} aria-controls="today-reply-queue">
              <Label label={s.TodayReplyCount} /><strong>{replyCount}</strong>
            </button>
          {/if}
        </nav>
        {#if manages}
          <nav class="work-surface-tabs">
            <button
              class="work-surface-button"
              aria-pressed={!showTeam}
              on:click={() => {
                showTeam = false
              }}><Label label={s.TodayMyTasks} /></button
            >
            <button
              class="work-surface-button"
              aria-pressed={showTeam}
              on:click={() => {
                showTeam = true
              }}><Label label={s.MyDepartmentTasks} /></button
            >
          </nav>
        {/if}
        {#if manages && showTeam}
          {#each reports as report (report.person._id)}
            <details>
              <summary
                >{formatName(report.person.name)} · <Label
                  label={s.TaskOverdueCount}
                  params={{ count: report.overdue.length }}
                /></summary
              >
              <ul>
                {#each report.overdue as item (item.source._id)}<TaskRow
                    {item}
                    {now}
                    overdue
                    actions={owner}
                    reportProblems={owner}
                    problem={linked.get(problemSourceKey(taskProblemSource(item)))}
                    on:report={(event) => openReport(event.detail)}
                    on:problem={(event) => details(event.detail)}
                  />{/each}
              </ul>
            </details>
          {:else}
            <p><Label label={s.TaskEmpty} /></p>
          {/each}
        {:else}
          <nav class="work-surface-tabs">
            <button
              class="work-surface-button"
              aria-pressed={sectionFilter === undefined}
              on:click={() => {
                sectionFilter = undefined
              }}
            >
              <Label label={s.DashboardAll} /> <span class="work-surface-count">{mine.length}</span>
            </button>
            {#each sectionOrder as section}
              {@const label = sections[section]}
              <button
                class="work-surface-button"
                aria-pressed={sectionFilter === section}
                on:click={() => {
                  sectionFilter = section
                }}
              >
                <Label {label} />
                <span class="work-surface-count">{mine.filter((row) => row.section === section).length}</span>
              </button>
            {/each}
          </nav>
          {#if !mine.some((row) => sectionFilter === undefined || row.section === sectionFilter)}
            <p><Label label={s.TaskEmpty} /></p>
          {/if}
          {#each sectionOrder as section}
            {@const label = sections[section]}
            {@const sectionRows = mine.filter((row) => row.section === section)}
            {#if sectionRows.length > 0 && (sectionFilter === undefined || sectionFilter === section)}
              <h3 class="work-section-title" class:overdue={section === 0}><Label {label} /></h3>
              <ul>
                {#each sectionRows as { item } (item.source._id)}
                  <TaskRow
                    {item}
                    {now}
                    overdue={section === 0}
                    actions
                    reportProblems
                    problem={linked.get(problemSourceKey(taskProblemSource(item)))}
                    on:report={(event) => openReport(event.detail)}
                    on:problem={(event) => details(event.detail)}
                  />
                {/each}
              </ul>
            {/if}
          {/each}
        {/if}
      </TaskFeed>
      <section
        id="today-reply-queue"
        bind:this={replies}
        class="queue-section"
        hidden={!replyVisible || (replyCount === 0 && !showEmptyReplies)}
      >
        {#if replyVisible && (replyCount > 0 || showEmptyReplies)}
          <button
            class="work-surface-button queue-toggle"
            on:click={() => {
              replyExpanded = !replyExpanded
            }}
            aria-expanded={replyExpanded}
            aria-controls="today-reply-items"
          >
            <span aria-hidden="true">{replyExpanded ? '▾' : '▸'}</span>
            <Label label={s.CustomerReplies} params={{ count: replyCount }} />
          </button>
        {/if}
        <div id="today-reply-items">
          <CustomerReplyQueue
            compact
            showEmpty={showEmptyReplies}
            expanded={replyExpanded}
            bind:count={replyCount}
            bind:available={replyVisible}
          />
        </div>
      </section>
    </ProblemDesk>
  </section>
</WorkSurface>

<style>
  .today {
    overflow: auto;
    flex: 1;
    padding: clamp(var(--theme-work-gap-md), 3vw, var(--theme-work-gap-xl));
    color: var(--theme-text);
  }
  nav {
    display: flex;
    gap: var(--theme-work-gap);
    flex-wrap: wrap;
  }
  nav button {
    padding: var(--theme-work-gap);
    color: var(--theme-text);
    white-space: normal;
    text-align: start;
  }
  nav button[aria-pressed='true'] {
    color: var(--theme-link-color);
  }
  .overview {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 7rem), 1fr));
    margin: var(--theme-work-gap-md) 0;
  }
  .overview button {
    display: grid;
    gap: var(--theme-work-gap-xs);
    padding: var(--theme-card-padding);
    font-size: var(--theme-section-size);
  }
  .overview strong {
    font-size: var(--theme-metric-size);
    line-height: 1;
  }
  .late-count strong {
    color: var(--theme-overdue);
  }
  .review-count strong {
    color: var(--theme-warn);
  }
  .overview button[aria-pressed='true'] {
    border-color: var(--theme-accent);
    background: var(--theme-active-surface);
  }
  ul {
    padding: 0;
    margin: 0 0 var(--theme-work-gap-lg);
  }
  details {
    border-bottom: 1px solid var(--theme-line);
    padding: var(--theme-work-gap) 0;
  }
  summary {
    cursor: pointer;
  }
  .queue-section {
    margin-block-start: var(--theme-work-gap-lg);
  }
  .queue-toggle {
    white-space: normal;
    text-align: start;
  }
  @media (orientation: portrait) {
    :global(.mobile-theme) .overview {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
