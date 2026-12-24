<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import chunter, { type ChatMessage } from '@hcengineering/chunter'
  import { formatName } from '@hcengineering/contact'
  import { getPersonsByPersonIds } from '@hcengineering/contact-resources'
  import { SortingOrder, type Ref } from '@hcengineering/core'
  import love, { MeetingStatus, type MeetingMinutes, type Room } from '@hcengineering/love'
  import { createQuery } from '@hcengineering/presentation'
  import { markupToText } from '@hcengineering/text-core'
  import { Label } from '@hcengineering/ui'
  import { onDestroy } from 'svelte'
  import { fade } from 'svelte/transition'

  export let room: Ref<Room>
  const meetings = createQuery()
  const transcripts = createQuery()
  let rows: Array<{ id: Ref<ChatMessage>, speaker?: string, text: string }> = []
  let activeMeeting: Ref<MeetingMinutes> | undefined
  let latest = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  let version = 0

  function clear (): void {
    clearTimeout(timer)
    version++
    latest = ''
    rows = []
  }

  $: meetings.query(
    love.class.MeetingMinutes,
    { attachedTo: room, status: MeetingStatus.Active },
    (items) => {
      const meeting = items[0]
      if (meeting?._id === activeMeeting) return
      activeMeeting = meeting?._id
      transcripts.unsubscribe()
      clear()
      if (meeting === undefined) return
      let first = true
      transcripts.query(
        chunter.class.ChatMessage,
        { attachedTo: meeting._id, collection: 'transcription' },
        (messages) => {
          if (first) {
            first = false
            latest = messages.map((message) => message._id).join(',')
            return
          }
          void show(messages)
        },
        { limit: 2, sort: { createdOn: SortingOrder.Descending, _id: SortingOrder.Descending } }
      )
    },
    { limit: 1, sort: { createdOn: SortingOrder.Descending } }
  )

  async function show (messages: ChatMessage[]): Promise<void> {
    const ids = messages.map((message) => message._id).join(',')
    if (ids === '' || ids === latest) return
    latest = ids
    const snapshot = ++version
    const speakers = await getPersonsByPersonIds(
      messages.map((message) => message.createdBy ?? message.modifiedBy)
    ).catch(() => undefined)
    if (snapshot !== version) return
    rows = messages
      .slice()
      .reverse()
      .map((message) => {
        const speaker = speakers?.get(message.createdBy ?? message.modifiedBy)
        return {
          id: message._id,
          speaker: speaker === undefined ? undefined : formatName(speaker.name),
          text: markupToText(message.message)
        }
      })
      .filter((message) => message.text.trim() !== '')
    clearTimeout(timer)
    timer = setTimeout(() => {
      rows = []
    }, 7500)
  }

  onDestroy(clear)
</script>

<div class="caption-overlay" aria-live="polite">
  {#if rows.length > 0}
    <div class="caption-lines" transition:fade={{ duration: 200 }}>
      {#each rows as row (row.id)}
        <p>
          <strong
            >{#if row.speaker}{row.speaker}{:else}<Label label={love.string.CaptionSpeaker} />{/if}:</strong
          >
          {row.text}
        </p>
      {/each}
    </div>
  {/if}
</div>

<style>
  .caption-overlay {
    position: absolute;
    inset-inline: 1rem;
    inset-block-end: 1rem;
    display: grid;
    justify-items: center;
    pointer-events: none;
    z-index: 2;
  }
  .caption-lines {
    width: fit-content;
    max-width: min(100%, 55rem);
    padding: 0.4rem 0.75rem;
    border-radius: var(--theme-card-radius);
    color: var(--theme-heading);
    background: var(--theme-surface);
    box-shadow: var(--theme-card-shadow);
  }
  p {
    margin: 0.15rem 0;
    overflow-wrap: anywhere;
    max-block-size: 3em;
    overflow: hidden;
  }
</style>
