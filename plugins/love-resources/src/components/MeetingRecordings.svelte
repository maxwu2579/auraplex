<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import love, { type MeetingMinutes, type MeetingRecording } from '@hcengineering/love'
  import { Button, Label } from '@hcengineering/ui'
  import { onDestroy } from 'svelte'
  import { loveClient } from '../utils'

  export let meeting: MeetingMinutes

  let recordings: MeetingRecording[] = []
  let busy = false
  let error = false
  let loadingVersion = 0

  async function load (id: MeetingMinutes['_id']): Promise<void> {
    const version = ++loadingVersion
    const result = await loveClient.listRecordings(id).catch(() => [])
    if (version === loadingVersion) recordings = result
  }

  async function download (recording: MeetingRecording): Promise<void> {
    if (busy) return
    busy = true
    error = false
    try {
      const blob = await loveClient.downloadRecording(meeting._id, recording.id)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = recording.name
      link.click()
      setTimeout(() => {
        URL.revokeObjectURL(url)
      }, 1000)
    } catch {
      error = true
    } finally {
      busy = false
    }
  }

  $: void load(meeting._id)
  onDestroy(() => {
    loadingVersion++
  })
</script>

<svelte:window on:focus={() => load(meeting._id)} />

{#if recordings.length > 0}
  <section>
    <h3><Label label={love.string.MeetingRecordings} /></h3>
    {#each recordings as recording (recording.id)}
      <div class="recording">
        <time>{new Date(recording.startedOn).toLocaleString()}</time>
        <Button
          label={love.string.DownloadRecording}
          size="small"
          disabled={busy}
          on:click={() => download(recording)}
        />
      </div>
    {/each}
    {#if error}<p role="alert"><Label label={love.string.RecordingUnavailable} /></p>{/if}
  </section>
{/if}

<style>
  section {
    padding: var(--theme-card-padding);
    background: var(--theme-surface);
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
  }
  h3 {
    color: var(--theme-heading);
    margin: 0 0 0.45rem;
  }
  .recording {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem;
    padding-block: 0.35rem;
  }
  [role='alert'] {
    color: var(--theme-danger);
  }
</style>
