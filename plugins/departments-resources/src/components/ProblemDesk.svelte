<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { AccountRole, getCurrentAccount, hasAccountRole, type Ref } from '@hcengineering/core'
  import contact, { type Employee } from '@hcengineering/contact'
  import departments, { type Problem, type ProblemView } from '@hcengineering/departments'
  import { createQuery } from '@hcengineering/presentation'
  import type { IntlString } from '@hcengineering/platform'
  import { Label, getCurrentLocation, location, navigate } from '@hcengineering/ui'
  import { getProblem, problemError, problemPerson, problemRequest, problemSourceKey,
    type ProblemForm as Form, type ProblemOverview } from '../problems'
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

  createQuery().query(contact.mixin.Employee, {}, (docs) => { people = docs })
  $: linked = new Map(overview.linked.slice().reverse().map((problem) => [problemSourceKey(problem.source), problem]))

  async function refresh (): Promise<void> {
    const request = ++listRequest
    try {
      const result = await problemRequest<ProblemOverview>('overview')
      if (request !== listRequest) return
      if (result.error !== undefined) listError = problemError(result.error)
      else { overview = result; listError = undefined }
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
    const timer = setInterval(() => { void refresh() }, 15_000)
    return () => { clearInterval(timer); ++listRequest; ++detailRequest }
  })
</script>

{#if allowed}
  <button class="work-surface-button" on:click={() => report()} disabled={overview.teams.length === 0}><Label label={s.ProblemReport} /></button>
  {#if listError !== undefined}<p role="alert"><Label label={listError} /></p>{/if}

  {#if overview.manages}
    <section class="problem-list" aria-labelledby="problems-pending">
      <h3 id="problems-pending"><Label label={s.ProblemPendingCount} params={{ count: overview.pending.length }} /></h3>
      {#each overview.pending as problem (problem._id)}
        <details>
          <summary>{problem.number} · {problemPerson(people, problem.reporter)} · {problem.departmentName} · {problem.source?.title ?? problem.description}</summary>
          <ProblemDetails {problem} {people} />
          <button class="work-surface-button" on:click={() => handle('resolve', problem)}><Label label={s.ProblemResolve} /></button>
          <button class="work-surface-button" on:click={() => handle('transfer', problem)}><Label label={s.ProblemTransfer} /></button>
        </details>
      {:else}
        <p><Label label={s.ProblemEmpty} /></p>
      {/each}
    </section>
  {/if}
  <section class="problem-list" aria-labelledby="problems-mine">
    <h3 id="problems-mine"><Label label={s.ProblemMine} /></h3>
    <ul>
      {#each overview.mine as problem (problem._id)}
        <li>
          <button class="work-surface-button" on:click={() => details(problem._id)}>{problem.number} · {problem.source?.title ?? problem.description}</button>
          <Label label={problem.status === 'resolved' ? s.ProblemResolved : s.ProblemReportedTo} params={{ department: problem.departmentName }} />
        </li>
      {:else}
        <li><Label label={s.ProblemEmpty} /></li>
      {/each}
    </ul>
  </section>
{/if}

<slot {linked} {report} {details} />

{#if form !== undefined}
  <ProblemForm {form} teams={overview.teams} {people} on:close={() => { form = undefined }} on:saved={(event) => saved(event.detail)} />
{/if}
{#if detailId !== undefined}
  <dialog bind:this={dialog} on:cancel|preventDefault={closeDetails} aria-labelledby="problem-detail-title">
    <h3 id="problem-detail-title">{#if detail !== undefined}{detail.number} · {/if}<Label label={s.ProblemDetail} /></h3>
    {#if detail !== undefined}
      <ProblemDetails problem={detail} {people} />
      {#if detail.canHandle && detail.status === 'open'}
        <button class="work-surface-button" on:click={() => detail !== undefined && handle('resolve', detail)}><Label label={s.ProblemResolve} /></button>
        <button class="work-surface-button" on:click={() => detail !== undefined && handle('transfer', detail)}><Label label={s.ProblemTransfer} /></button>
      {/if}
    {:else if detailError !== undefined}
      <p role="alert"><Label label={detailError} /></p>
    {:else}
      <p role="status"><Label label={s.ProblemLoading} /></p>
    {/if}
    <footer><button class="work-surface-button" on:click={closeDetails}><Label label={s.ProblemClose} /></button></footer>
  </dialog>
{/if}

<style>
  .problem-list { padding: 0.45rem 0; }
  h3 { margin: 0.35rem 0; }
  ul { list-style: none; margin: 0.35rem 0; padding: 0; }
  li, details { padding: 0.3rem 0; overflow-wrap: anywhere; }
  summary { cursor: pointer; }
  li button { max-width: min(26rem, 70vw); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  dialog { width: min(36rem, 92vw); max-height: 90vh; border: 1px solid var(--theme-divider-color); border-radius: 0.7rem; background: var(--theme-bg-color); color: var(--theme-caption-color); padding: 1.15rem; }
  dialog::backdrop { background: #0008; }
  footer { display: flex; justify-content: flex-end; }
  [role="alert"] { color: var(--theme-error-color); }
</style>
