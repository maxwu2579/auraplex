<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { createEventDispatcher, onDestroy } from 'svelte'
  import whatsapp from '@hcengineering/whatsapp'
  import MicIcon from './WahaMicIcon.svelte'
  import { IconStop, Label } from '@hcengineering/ui'

  export let disabled = false
  const dispatch = createEventDispatcher<{ file: File }>()
  let recorder: MediaRecorder | undefined
  let stream: MediaStream | undefined
  let preview: string | undefined
  let file: File | undefined
  let recording = false
  let error = false
  let gone = false
  let timer: ReturnType<typeof setTimeout> | undefined

  function clear (): void {
    if (preview !== undefined) URL.revokeObjectURL(preview)
    preview = undefined
    file = undefined
  }
  function release (): void {
    stream?.getTracks().forEach((track) => {
      track.stop()
    })
    stream = undefined
    if (timer !== undefined) clearTimeout(timer)
  }
  function stop (): void {
    if (recorder?.state === 'recording') recorder.stop()
  }
  async function start (): Promise<void> {
    error = false
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (gone) {
        release()
        return
      }
      recorder = new MediaRecorder(stream)
      const chunks: BlobPart[] = []
      recorder.ondataavailable = ({ data }) => {
        if (data.size > 0) chunks.push(data)
      }
      recorder.onstop = () => {
        release()
        recording = false
        if (gone || chunks.length === 0) return
        const mime = recorder?.mimeType.split(';')[0] || 'audio/webm'
        const extension = mime.split('/')[1]?.split('+')[0] || 'webm'
        file = new File(chunks, 'voice.' + extension, { type: mime })
        preview = URL.createObjectURL(file)
      }
      recorder.start(500)
      recording = true
      timer = setTimeout(stop, 60_000)
    } catch {
      release()
      error = true
    }
  }
  onDestroy(() => {
    gone = true
    stop()
    release()
    clear()
  })
</script>

<div class="voice">
  {#if recording}
    <button class="work-surface-button waha-icon" type="button" on:click={stop}
      ><IconStop size="small" /><span class="waha-sr-only"><Label label={whatsapp.string.AuraplexStopRecording} /></span
      ></button
    >
  {:else if preview}
    <audio controls src={preview} />
    <button
      class="work-surface-button"
      type="button"
      {disabled}
      on:click={() => {
        if (file) dispatch('file', file)
        clear()
      }}><Label label={whatsapp.string.AuraplexSendRecording} /></button
    >
    <button class="work-surface-button" type="button" on:click={clear}
      ><Label label={whatsapp.string.AuraplexDiscardRecording} /></button
    >
  {:else}
    <button class="work-surface-button waha-icon" type="button" {disabled} on:click={start}
      ><MicIcon /><span class="waha-sr-only"><Label label={whatsapp.string.AuraplexRecord} /></span></button
    >
  {/if}
  {#if error}<span role="alert"><Label label={whatsapp.string.AuraplexMicError} /></span>{/if}
</div>

<style>
  .voice {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
  }

  audio {
    max-width: 100%;
  }
  [role='alert'] {
    color: var(--theme-error-color);
  }
</style>
