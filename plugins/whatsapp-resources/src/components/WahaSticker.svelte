<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { languageStore } from '@hcengineering/ui'
  import { createEventDispatcher, onMount } from 'svelte'
  import { ConnectionError, request } from '../api'
  import type { MessageScope } from '../messageActions'

  export let scope: MessageScope
  const dispatch = createEventDispatcher<{ close: true }>()
  let recent: string[] = []
  let id = ''
  let upload = ''
  let image = ''
  let failed = false
  let unsupported = false
  let busy = false
  let generation = 0
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  onMount(() => {
    void request<{ stickers: string[] }>('workspace-feature', 'POST', { op: 'stickers' })
      .then((value) => {
        recent = value.stickers
      })
      .catch((err) => {
        unsupported = err instanceof ConnectionError && err.code === 'Unsupported'
      })
    return () => {
      generation++
    }
  })

  function selectFile (file?: File): void {
    if (!file) return
    const version = ++generation
    id = ''
    upload = ''
    image = ''
    failed = file.type !== 'image/webp' || file.size > 500 * 1024
    if (failed) return
    const reader = new FileReader()
    reader.onload = () => {
      if (version === generation && typeof reader.result === 'string') {
        image = reader.result
        upload = image.split(',')[1]
      }
    }
    reader.onerror = () => {
      if (version === generation) failed = true
    }
    reader.readAsDataURL(file)
  }

  async function pick (value: string): Promise<void> {
    const version = ++generation
    id = value
    upload = ''
    image = ''
    failed = false
    if (!value) return
    try {
      const result = await request<{ image: string }>('workspace-feature', 'POST', {
        op: 'stickerImage',
        stickerId: value
      })
      if (version === generation) image = result.image
    } catch {
      if (version === generation) failed = true
    }
  }

  async function send (): Promise<void> {
    if (busy || unsupported || !image) return
    busy = true
    failed = false
    try {
      await request('workspace-feature', 'POST', {
        ...scope,
        op: 'stickerSend',
        ...(id ? { stickerId: id } : { data: upload })
      })
      dispatch('close', true)
    } catch (err) {
      if (err instanceof ConnectionError && err.code === 'Unsupported') unsupported = true
      else failed = true
    } finally {
      busy = false
    }
  }
</script>

<div class="sticker">
  <label
    >{L('上传 WebP 贴纸（最多 500 KB）', 'Upload a WebP sticker (up to 500 KB)')}
    <input
      type="file"
      accept="image/webp"
      disabled={busy || unsupported}
      on:change={(event) => {
        selectFile(event.currentTarget.files?.[0])
      }}
    />
  </label>
  {#if recent.length}
    <label
      >{L('最近用过的贴纸', 'Recently used stickers')}
      <select
        class="waha-field"
        value={id}
        disabled={busy || unsupported}
        on:change={(event) => pick(event.currentTarget.value)}
      >
        <option value="">—</option>
        {#each recent as sticker, index (sticker)}
          <option value={sticker}>{L('贴纸', 'Sticker')} {index + 1}</option>
        {/each}
      </select>
    </label>
  {/if}
  {#if image}<img src={image} alt={L('贴纸预览', 'Sticker preview')} />{/if}
  <button
    type="button"
    class="work-surface-button work-surface-primary"
    disabled={!image || unsupported || busy}
    on:click={send}>{L('发送贴纸', 'Send sticker')}</button
  >
  {#if unsupported}<p role="status">{L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')}</p>{/if}
  {#if failed}<p role="alert">
      {L(
        '无法发送或读取贴纸。请选择 500 KB 以内的 WebP。',
        'Could not read or send the sticker. Choose a WebP file up to 500 KB.'
      )}
    </p>{/if}
</div>

<style>
  .sticker,
  label {
    display: grid;
    gap: 0.35rem;
  }
  .sticker {
    margin-block: 0.45rem;
  }
  img {
    width: 4.5rem;
    height: 4.5rem;
    object-fit: contain;
  }
  [role='alert'] {
    color: var(--theme-danger);
  }
</style>
