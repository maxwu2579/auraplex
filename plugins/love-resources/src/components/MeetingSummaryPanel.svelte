<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import contact, { formatName, getCurrentEmployee, type Employee } from '@hcengineering/contact'
  import { SortingOrder, type Ref } from '@hcengineering/core'
  import love, { type MeetingActionItem, type MeetingMinutes } from '@hcengineering/love'
  import { createQuery, getClient } from '@hcengineering/presentation'
  import { makeRank } from '@hcengineering/task'
  import time, { ToDoPriority, type ToDo } from '@hcengineering/time'
  import { Button, Label } from '@hcengineering/ui'

  export let meeting: MeetingMinutes
  export let readonly = false

  const client = getClient()
  const peopleQuery = createQuery()
  const todoQuery = createQuery()
  const normalize = (name: string): string => name.normalize('NFKC').trim().toLocaleLowerCase()
  const taskId = (meetingId: Ref<MeetingMinutes>, key: string): Ref<ToDo> =>
    ('love:todo:' + meetingId + ':' + key) as Ref<ToDo>
  let people: Employee[] = []
  let existing = new Set<Ref<ToDo>>()
  let busy = new Set<string>()
  let error = false

  $: if (meeting.meetingSummary?.state === 'ready' && !readonly) {
    peopleQuery.query(contact.mixin.Employee, { active: true }, (employees) => {
      people = employees
    })
    todoQuery.query(time.class.ToDo, { attachedTo: meeting._id }, (todos) => {
      existing = new Set(todos.map((todo) => todo._id))
    })
  }

  function ownerFor (item: MeetingActionItem, employees: Employee[]): Ref<Employee> | undefined {
    const matches = employees.filter((person) =>
      [person.name, formatName(person.name), formatName(person.name, 'false')].some(
        (name) => normalize(name) === normalize(item.owner)
      )
    )
    return matches.length === 1 ? matches[0]._id : undefined
  }

  async function createTodo (item: MeetingActionItem, user: Ref<Employee>): Promise<void> {
    const id = taskId(meeting._id, item.key)
    if (busy.has(item.key) || existing.has(id)) return
    busy = new Set([...busy, item.key])
    error = false
    try {
      const ops = client.apply(undefined, 'create-meeting-todo')
      const first = await ops.findOne(
        time.class.ToDo,
        { user, doneOn: null },
        { sort: { rank: SortingOrder.Ascending } }
      )
      await ops.addCollection(
        time.class.ToDo,
        time.space.ToDos,
        meeting._id,
        meeting._class,
        'todos',
        {
          title: item.title,
          description: '',
          workslots: 0,
          doneOn: null,
          user,
          dueDate: item.dueDate === undefined ? null : Date.parse(item.dueDate + 'T09:00:00+08:00'),
          visibility: 'private',
          priority: ToDoPriority.NoPriority,
          rank: makeRank(undefined, first?.rank),
          attachedSpace: meeting.space
        },
        id
      )
      await ops.commit()
      existing = new Set([...existing, id])
    } catch {
      error = true
    } finally {
      busy.delete(item.key)
      busy = new Set(busy)
    }
  }
</script>

{#if meeting.summaryRequestedOn !== undefined}
  <section aria-label="AI">
    <h3><Label label={love.string.AIMeetingSummary} /></h3>
    {#if meeting.meetingSummary?.content}
      {@const content = meeting.meetingSummary.content}
      <h4><Label label={love.string.MeetingPoints} /></h4>
      <ul>
        {#each content.points as point}<li>{point}</li>{:else}<li>—</li>{/each}
      </ul>
      <h4><Label label={love.string.MeetingDecisions} /></h4>
      <ul>
        {#each content.decisions as decision}<li>{decision}</li>{:else}<li>—</li>{/each}
      </ul>
      <h4><Label label={love.string.MeetingActions} /></h4>
      <ul>
        {#each content.actions as item (item.key)}
          {@const owner = ownerFor(item, people)}
          <li>
            <div>
              <strong>{item.title}</strong>{#if item.owner || item.dueDate}<div class="details">
                  {item.owner}{#if item.owner && item.dueDate}
                    ·
                  {/if}{item.dueDate ?? ''}
                </div>{/if}
            </div>
            {#if existing.has(taskId(meeting._id, item.key))}
              <small><Label label={love.string.MeetingTodoCreated} /></small>
            {:else if !readonly}
              <Button
                label={owner === undefined ? love.string.MeetingTodoForMe : love.string.MeetingCreateTodo}
                size="small"
                disabled={busy.has(item.key)}
                on:click={() => createTodo(item, owner ?? getCurrentEmployee())}
              />
            {/if}
          </li>
        {:else}<li>—</li>{/each}
      </ul>
      {#if error}<p class="error" role="alert"><Label label={love.string.MeetingTodoError} /></p>{/if}
    {:else if meeting.meetingSummary?.state === 'unavailable'}
      <p role="status"><Label label={love.string.MeetingSummaryUnavailable} /></p>
    {:else if meeting.meetingSummary?.state === 'empty'}
      <p><Label label={love.string.MeetingSummaryEmpty} /></p>
    {:else}
      <p><Label label={love.string.MeetingSummaryPending} /></p>
    {/if}
  </section>
{/if}

<style>
  section {
    padding: var(--theme-card-padding);
    background: var(--theme-surface);
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
  }
  h3,
  h4 {
    color: var(--theme-heading);
    margin-block: 0.5rem;
  }
  ul {
    padding-inline-start: 1.2rem;
    color: var(--theme-text);
  }
  li {
    overflow-wrap: anywhere;
    margin-block: 0.35rem;
  }
  li :global(button) {
    margin-block: 0.25rem;
  }
  .details,
  small {
    color: var(--theme-muted);
  }
  .error {
    color: var(--theme-danger);
  }
</style>
