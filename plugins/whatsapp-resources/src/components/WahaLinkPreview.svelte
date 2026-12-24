<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { languageStore } from '@hcengineering/ui'
  import { ConnectionError, request } from '../api'

  export let url: string
  export let engine: string
  export let preview: { url: string, title: string, description: string } | undefined = undefined
  export let enabled = false
  export let unsupported = false
  let loading = false
  let invalid = false
  let image: string | undefined
  let revision = 0
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: available = !unsupported && ['MOCK', 'NOWEB', 'GOWS'].includes(engine)
  $: if (!available && enabled) {
    enabled = false
    preview = undefined
  }

  async function toggle (checked: boolean): Promise<void> {
    enabled = checked
    const current = ++revision
    preview = undefined
    image = undefined
    loading = checked
    invalid = false
    if (!checked) return
    try {
      const result = await request<{ preview: { title: string, description: string, image?: string } }>(
        'workspace-feature',
        'POST',
        { op: 'inspectLink', url }
      )
      if (current !== revision) return
      const details = result.preview
      preview = { url, title: details.title, description: details.description }
      image = details.image
    } catch (err) {
      if (current !== revision) return
      if (err instanceof ConnectionError && err.code === 'Unsupported') {
        unsupported = true
        enabled = false
      } else if (err instanceof ConnectionError && err.code === 'InvalidParameters') invalid = true
      else preview = { url, title: '', description: '' }
    } finally {
      if (current === revision) loading = false
    }
  }
</script>

<label
  class="toggle"
  title={!available ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service') : undefined}
>
  <input
    type="checkbox"
    checked={enabled}
    disabled={!available}
    on:change={(event) => toggle(event.currentTarget.checked)}
  />
  {L('带预览卡片', 'Include a link preview')}
</label>
{#if enabled && available}
  <div class="work-surface-card preview">
    {#if loading}<p role="status">{L('正在获取链接信息…', 'Getting link details…')}</p>{/if}
    {#if invalid}<p role="alert">
        {L('此地址不允许用于链接预览。', 'This address is not allowed in link previews.')}
      </p>{/if}
    {#if preview}
      {#if image}<img src={image} alt="" />{/if}
      <label>{L('标题', 'Title')}<input class="waha-field" bind:value={preview.title} maxlength="200" required /></label
      >
      <label
        >{L('说明', 'Description')}<input class="waha-field" bind:value={preview.description} maxlength="500" /></label
      >
    {/if}
  </div>
{/if}

<style>
  .toggle {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    margin-block: 0.3rem;
  }
  .preview {
    display: grid;
    gap: 0.35rem;
    padding: 0.5rem;
  }
  .preview label {
    display: grid;
    gap: 0.2rem;
  }
  .preview img {
    display: block;
    width: min(12rem, 100%);
    max-height: 4rem;
    object-fit: cover;
  }
  [role='alert'] {
    color: var(--theme-danger);
  }
</style>
