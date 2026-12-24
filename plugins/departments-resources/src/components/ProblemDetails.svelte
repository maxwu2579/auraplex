<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { Employee } from '@hcengineering/contact'
  import departments, { singaporeZone, type ProblemAttachment, type ProblemView } from '@hcengineering/departments'
  import { Label, getCurrentLocation, languageStore } from '@hcengineering/ui'
  import { problemPerson, downloadProblemAttachment } from '../problems'

  export let problem: ProblemView
  export let people: Employee[]

  const s = departments.string
  const base = '/workbench/' + encodeURIComponent(getCurrentLocation().path[1])
  let downloading = false
  let downloadFailed = false

  async function download (file: ProblemAttachment): Promise<void> {
    downloading = true
    downloadFailed = false
    try {
      await downloadProblemAttachment(file)
    } catch {
      downloadFailed = true
    } finally {
      downloading = false
    }
  }

  const labels = { report: s.ProblemReport, resolve: s.ProblemResolved, transfer: s.ProblemTransferred }
  $: date = new Intl.DateTimeFormat($languageStore, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: singaporeZone
  })
</script>

<dl>
  <div>
    <dt><Label label={s.ProblemReporter} /></dt>
    <dd>{problemPerson(people, problem.reporter)}</dd>
  </div>
  <div>
    <dt><Label label={s.ProblemDepartment} /></dt>
    <dd>{problem.departmentName}</dd>
  </div>
  {#if problem.resolvedBy !== undefined}
    <div>
      <dt><Label label={s.ProblemHandler} /></dt>
      <dd>{problemPerson(people, problem.resolvedBy)}</dd>
    </div>
  {:else if problem.assignee != null}
    <div>
      <dt><Label label={s.ProblemHandler} /></dt>
      <dd>{problemPerson(people, problem.assignee)}</dd>
    </div>
  {/if}
  {#if problem.source !== undefined}
    <div>
      <dt><Label label={s.ProblemTask} /></dt>
      <dd><a href={base + problem.source.href}>{problem.source.title}</a></dd>
    </div>
  {/if}
</dl>
<p class="description">{problem.description}</p>
{#if problem.attachments.length > 0}
  <h4><Label label={s.ProblemAttachments} /></h4>
  <ul>
    {#each problem.attachments as file (file.file)}
      <li>
        <button class="work-surface-button" disabled={downloading} on:click={() => download(file)}>{file.name}</button>
      </li>
    {/each}
  </ul>
  {#if downloadFailed}<p role="alert"><Label label={s.ProblemAttachmentFailed} /></p>{/if}
{/if}
<h4><Label label={s.ProblemHistory} /></h4>
<ol>
  {#each problem.history as event}
    <li>
      <time datetime={new Date(event.time).toISOString()}>{date.format(event.time)}</time>
      · {problemPerson(people, event.actor)} · <Label label={labels[event.kind]} /> → {event.departmentName}
      {#if event.assignee !== undefined}
        · {problemPerson(people, event.assignee)}{/if}
      <div class="description">{event.note}</div>
    </li>
  {/each}
</ol>

<style>
  dl {
    display: grid;
    gap: 0.3rem;
    margin: 0.4rem 0;
  }
  dl div {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }
  dt {
    font-weight: 600;
  }
  dd {
    margin: 0;
  }
  a {
    color: var(--theme-link-color);
    overflow-wrap: anywhere;
  }
  h4,
  p,
  ul,
  ol {
    margin: 0.5rem 0;
  }
  .description {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
