<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount, createEventDispatcher } from 'svelte'
  import type { AccountUuid, Ref } from '@hcengineering/core'
  import type { Employee } from '@hcengineering/contact'
  import type { Department } from '@hcengineering/hr'
  import type { IntlString } from '@hcengineering/platform'
  import departments, {
    problemFileLimit,
    problemNoteLimit,
    type Problem,
    type ProblemAttachment,
    type ProblemDepartment
  } from '@hcengineering/departments'
  import { Label } from '@hcengineering/ui'
  import {
    problemError,
    problemPerson,
    problemRequest,
    uploadProblemAttachment,
    type DefaultProblemResponse,
    type ProblemForm
  } from '../problems'

  export let form: ProblemForm
  export let teams: ProblemDepartment[]
  export let people: Employee[]

  const dispatch = createEventDispatcher<{ close: undefined, saved: Ref<Problem> }>()
  const s = departments.string
  const savedFiles = new Map<File, ProblemAttachment>()
  let dialog: HTMLDialogElement
  let department: Ref<Department> | '' = ''
  let assignee: AccountUuid | '' = ''
  let note = ''
  let files: File[] = []
  let error: IntlString | undefined
  let saving = false
  let loadingDefault = form.kind === 'report'

  $: choices = form.kind === 'transfer' ? teams.filter((team) => team.id !== form.problem.department) : teams
  $: selected = choices.find((team) => team.id === department)
  $: eligible = (selected?.people ?? []).filter((id) => people.some((person) => person.personUuid === id))
  $: heading = form.kind === 'report' ? s.ProblemReport : form.kind === 'resolve' ? s.ProblemResolve : s.ProblemTransfer

  onMount(() => {
    dialog.showModal()
    if (form.kind !== 'report') return
    void problemRequest<DefaultProblemResponse>('default', { source: form.source })
      .then((result) => {
        if (result.error !== undefined) error = problemError(result.error)
        else department = result.department ?? ''
      })
      .catch(() => {
        error = s.ProblemFailed
      })
      .finally(() => {
        loadingDefault = false
      })
  })

  function changedFiles (input: HTMLInputElement): void {
    const incoming = Array.from(input.files ?? [])
    input.value = ''
    if (files.length + incoming.length > problemFileLimit) {
      error = s.ProblemFilesLimit
      return
    }
    files = [...files, ...incoming]
    error = undefined
  }

  async function save (): Promise<void> {
    if (saving || note.trim() === '' || (form.kind !== 'resolve' && selected === undefined)) return
    saving = true
    error = undefined
    try {
      if (form.kind === 'report') {
        const attachments: ProblemAttachment[] = []
        for (const file of files) {
          let attached = savedFiles.get(file)
          if (attached === undefined) {
            attached = await uploadProblemAttachment(file)
            savedFiles.set(file, attached)
          }
          attachments.push(attached)
        }
        const result = await problemRequest<{ id?: Ref<Problem> }>('create', {
          department,
          description: note,
          source: form.source,
          attachments
        })
        if (result.id === undefined) error = problemError(result.error)
        else dispatch('saved', result.id)
      } else {
        const { problem, kind } = form
        const result = await problemRequest(kind, {
          id: problem._id,
          revision: problem.revision,
          note,
          department,
          assignee: assignee === '' ? undefined : assignee
        })
        if (result.error !== undefined) error = problemError(result.error)
        else dispatch('saved', problem._id)
      }
    } catch {
      error = s.ProblemFailed
    } finally {
      saving = false
    }
  }
</script>

<dialog
  bind:this={dialog}
  on:cancel|preventDefault={() => {
    if (!saving) dispatch('close')
  }}
  aria-labelledby="problem-form-title"
>
  <form on:submit|preventDefault={save}>
    <h3 id="problem-form-title"><Label label={heading} /></h3>
    {#if form.kind !== 'resolve'}
      <label>
        <Label label={s.ProblemDepartment} />
        <select
          bind:value={department}
          required
          disabled={saving || loadingDefault}
          on:change={() => {
            assignee = ''
          }}
        >
          <option value="" disabled><Label label={s.ProblemSelectDepartment} /></option>
          {#each choices as team (team.id)}<option value={team.id}>{team.name}</option>{/each}
        </select>
      </label>
    {/if}
    {#if form.kind === 'transfer'}
      <label>
        <Label label={s.ProblemAssignee} />
        <select bind:value={assignee} disabled={saving || selected === undefined}>
          <option value=""><Label label={s.ProblemDepartmentLeads} /></option>
          {#each eligible as id (id)}<option value={id}>{problemPerson(people, id)}</option>{/each}
        </select>
      </label>
    {/if}
    <label>
      <Label label={form.kind === 'report' ? s.ProblemDescription : s.ProblemNote} />
      <textarea bind:value={note} rows="4" maxlength={problemNoteLimit} disabled={saving} required></textarea>
    </label>
    {#if form.kind === 'report'}
      <label>
        <Label label={s.ProblemAttachments} />
        <input
          type="file"
          multiple
          disabled={saving || files.length >= problemFileLimit}
          on:change={(event) => {
            changedFiles(event.currentTarget)
          }}
        />
      </label>
      {#if files.length > 0}
        <ul>
          {#each files as file, index}
            <li>
              {file.name}
              <button
                type="button"
                disabled={saving}
                on:click={() => {
                  files = files.filter((_, i) => i !== index)
                }}><Label label={s.ProblemRemoveFile} /></button
              >
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
    {#if error !== undefined}<p role="alert"><Label label={error} /></p>{/if}
    <footer>
      <button class="work-surface-button" type="button" disabled={saving} on:click={() => dispatch('close')}
        ><Label label={s.ProblemClose} /></button
      >
      <button
        class="work-surface-button"
        type="submit"
        disabled={saving || loadingDefault || note.trim() === '' || (form.kind !== 'resolve' && selected === undefined)}
      >
        <Label label={saving ? s.ProblemSaving : s.ProblemSubmit} />
      </button>
    </footer>
  </form>
</dialog>

<style>
  dialog {
    width: min(30rem, 92vw);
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
  form,
  label {
    display: grid;
    gap: 0.45rem;
  }
  form {
    gap: 0.8rem;
  }
  h3,
  p,
  ul {
    margin: 0;
  }
  select,
  textarea,
  input {
    font: inherit;
    color: inherit;
    min-width: 0;
    padding: 0.4rem;
    background: var(--theme-button-default);
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.35rem;
  }
  textarea {
    resize: vertical;
  }
  li {
    overflow-wrap: anywhere;
  }
  footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  [role='alert'] {
    color: var(--theme-error-color);
  }
</style>
