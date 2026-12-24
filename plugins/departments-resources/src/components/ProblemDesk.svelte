<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { AccountRole, getCurrentAccount, hasAccountRole, type Ref } from '@hcengineering/core'
  import contact, { type Employee } from '@hcengineering/contact'
  import departments, { singaporeZone, type Problem, type ProblemView } from '@hcengineering/departments'
  import { createQuery } from '@hcengineering/presentation'
  import type { IntlString } from '@hcengineering/platform'
  import { Label, getCurrentLocation, languageStore, location, navigate } from '@hcengineering/ui'
  import {
    getProblem,
    problemError,
    problemPerson,
    problemRequest,
    problemSourceKey,
    type ProblemForm as Form,
    type ProblemOverview
  } from '../problems'
  import ProblemDetails from './ProblemDetails.svelte'
  import ProblemForm from './ProblemForm.svelte'

  const s = departments.string
  const allowed = hasAccountRole(getCurrentAccount(), AccountRole.User)
  let overview: ProblemOverview = { teams: [], manages: false, mine: [], linked: [], pending: [] }
  let people: Employee[] = []
  let form: Form | undefined
  let detailId: Ref<Problem> | undefined
  let detail: ProblemView | undefined
  let dialog: HTMLDialogElement | undefined
  let detailError: IntlString | undefined
  let listError: IntlString | undefined
  let listRequest = 0
  let detailRequest = 0
  let lastLink: string | undefined

  createQuery().query(contact.mixin.Employee, {}, (docs) => {
    people = docs
  })
  $: date = new Intl.DateTimeFormat($languageStore || undefined, {
    weekday: 'short',
    year: 'numeric',
    day: 'numeric',
    month: 'long',
    timeZone: singaporeZone
  }).format(new Date())
  $: linked = new Map(
    overview.linked
      .slice()
      .reverse()
      .map((problem) => [problemSourceKey(problem.source), problem])
  )

  async function refresh (): Promise<void> {
    const request = ++listRequest
    try {
      const result = await problemRequest<ProblemOverview>('overview')
      if (request !== listRequest) return
      if (result.error !== undefined) listError = problemError(result.error)
      else {
        overview = result
        listError = undefined
      }
    } catch {
      if (request === listRequest) listError = s.ProblemFailed
    }
  }

  function report (source?: Extract<Form, { kind: 'report' }>['source']): void {
    form = { kind: 'report', source }
  }

  function closeDetails (): void {
    ++detailRequest
    detailId = undefined
    detail = undefined
    detailError = undefined
    const current = getCurrentLocation()
    if (current.query?.problem !== undefined) {
      const { problem, ...query } = current.query
      navigate({ ...current, query })
    }
  }

  async function details (id: Ref<Problem>): Promise<void> {
    const request = ++detailRequest
    detail = undefined
    detailError = undefined
    detailId = id
    await tick()
    if (dialog !== undefined && !dialog.open) dialog.showModal()
    try {
      const result = await getProblem(id)
      if (request !== detailRequest) return
      detail = result.problem
      if (detail === undefined) detailError = problemError(result.error)
    } catch {
      if (request === detailRequest) detailError = s.ProblemFailed
    }
  }

  function handle (kind: 'resolve' | 'transfer', problem: ProblemView): void {
    closeDetails()
    form = { kind, problem }
  }

  function saved (id: Ref<Problem>): void {
    const reporting = form?.kind === 'report'
    form = undefined
    void refresh()
    if (reporting) void details(id)
  }

  function followLink (value: unknown): void {
    const id = typeof value === 'string' ? value : undefined
    if (id === lastLink) return
    lastLink = id
    if (id !== undefined) void details(id as Ref<Problem>)
  }

  $: if (allowed) followLink($location.query?.problem)

  onMount(() => {
    if (!allowed) return
    void refresh()
    const timer = setInterval(() => {
      void refresh()
    }, 15_000)
    return () => {
      clearInterval(timer)
      ++listRequest
      ++detailRequest
    }
  })
</script>

<header class="today-heading">
  <div class="today-title">
    <h1><Label label={s.TodayTasks} /></h1>
    <span>{date}</span>
  </div>
  {#if allowed}<button
      class="work-surface-button"
      on:click={() => {
        report()
      }}
      disabled={overview.teams.length === 0}><Label label={s.ProblemReport} /></button
    >{/if}
</header>

<slot {linked} {report} {details} />

{#if allowed}
  {#if listError !== undefined}<p role="alert"><Label label={listError} /></p>{/if}

  {#if overview.manages}
    {#if overview.pending.length === 0}
      <details class="problem-list">
        <summary><Label label={s.ProblemPendingCount} params={{ count: 0 }} /></summary>
        <p><Label label={s.ProblemEmpty} /></p>
      </details>
    {:else}
      <section class="problem-list" aria-labelledby="problems-pending">
        <h3 id="problems-pending">
          <Label label={s.ProblemPendingCount} params={{ count: overview.pending.length }} />
        </h3>
        {#each overview.pending as problem (problem._id)}
          <details>
            <summary
              >{problem.number} · {problemPerson(people, problem.reporter)} · {problem.departmentName} · {problem.source
                ?.title ?? problem.description}</summary
            >
            <ProblemDetails {problem} {people} />
            <button
              class="work-surface-button"
              on:click={() => {
                handle('resolve', problem)
              }}><Label label={s.ProblemResolve} /></button
            >
            <button
              class="work-surface-button"
              on:click={() => {
                handle('transfer', problem)
              }}><Label label={s.ProblemTransfer} /></button
            >
          </details>
        {/each}
      </section>
    {/if}
  {/if}
  <details class="problem-list" open={overview.mine.length > 0}>
    <summary><Label label={s.ProblemMineCount} params={{ count: overview.mine.length }} /></summary>
    <ul>
      {#each overview.mine as problem (problem._id)}
        <li>
          <button class="work-surface-button" on:click={() => details(problem._id)}
            >{problem.number} · {problem.source?.title ?? problem.description}</button
          >
          <Label
            label={problem.status === 'resolved' ? s.ProblemResolved : s.ProblemReportedTo}
            params={{ department: problem.departmentName }}
          />
        </li>
      {:else}
        <li><Label label={s.ProblemEmpty} /></li>
      {/each}
    </ul>
  </details>
{/if}

{#if form !== undefined}
  <ProblemForm
    {form}
    teams={overview.teams}
    {people}
    on:close={() => {
      form = undefined
    }}
    on:saved={(event) => {
      saved(event.detail)
    }}
  />
{/if}
{#if detailId !== undefined}
  <dialog bind:this={dialog} on:cancel|preventDefault={closeDetails} aria-labelledby="problem-detail-title">
    <h3 id="problem-detail-title">
      {#if detail !== undefined}{detail.number} ·
      {/if}<Label label={s.ProblemDetail} />
    </h3>
    {#if detail !== undefined}
      <ProblemDetails problem={detail} {people} />
      {#if detail.canHandle && detail.status === 'open'}
        <button
          class="work-surface-button"
          on:click={() => {
            if (detail !== undefined) handle('resolve', detail)
          }}><Label label={s.ProblemResolve} /></button
        >
        <button
          class="work-surface-button"
          on:click={() => {
            if (detail !== undefined) handle('transfer', detail)
          }}><Label label={s.ProblemTransfer} /></button
        >
      {/if}
    {:else if detailError !== undefined}
      <p role="alert"><Label label={detailError} /></p>
    {:else}
      <p role="status"><Label label={s.ProblemLoading} /></p>
    {/if}
    <footer>
      <button class="work-surface-button" on:click={closeDetails}><Label label={s.ProblemClose} /></button>
    </footer>
  </dialog>
{/if}

<style>
  .today-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--theme-work-gap);
  }
  .today-title {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--theme-work-gap);
  }
  .today-title span {
    color: var(--theme-muted);
    font-size: var(--theme-section-size);
  }
  .today-heading h1 {
    margin: 0;
  }
  .problem-list {
    margin-block-start: var(--theme-work-gap-md);
    padding: var(--theme-work-gap) var(--theme-card-padding);
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
    background: var(--theme-surface);
  }
  h3 {
    margin: 0.35rem 0;
  }
  ul {
    list-style: none;
    margin: 0.35rem 0;
    padding: 0;
  }
  li,
  details {
    padding: 0.3rem 0;
    overflow-wrap: anywhere;
  }
  summary {
    cursor: pointer;
  }
  li button {
    max-width: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: start;
  }
  dialog {
    width: min(36rem, 92vw);
    max-height: 90vh;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.7rem;
    background: var(--theme-bg-color);
    color: var(--theme-caption-color);
    padding: 1.15rem;
  }
  dialog::backdrop {
    background: #0008;
  }
  footer {
    display: flex;
    justify-content: flex-end;
  }
  [role='alert'] {
    color: var(--theme-error-color);
  }
</style>
