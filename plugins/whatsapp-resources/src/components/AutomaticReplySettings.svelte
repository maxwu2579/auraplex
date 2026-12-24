<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { languageStore, WorkSurface } from '@hcengineering/ui'
  import type { WhatsappHours, WhatsappReply } from '@hcengineering/core'
  import { request } from '../api'

  export let company = false
  let hours: WhatsappHours | undefined
  let reply: WhatsappReply | undefined
  let busy = false
  let error = false
  let saved = false
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  onMount(async () => {
    try {
      if (company) hours = await request<WhatsappHours>('automation-hours')
      else reply = await request<WhatsappReply>('automatic-reply')
    } catch {
      error = true
    }
  })
  async function save (): Promise<void> {
    error = false
    saved = false
    busy = true
    try {
      if (company && hours !== undefined) hours = await request<WhatsappHours>('automation-hours', 'POST', hours)
      if (!company && reply !== undefined) reply = await request<WhatsappReply>('automatic-reply', 'POST', reply)
      saved = true
    } catch {
      error = true
    } finally {
      busy = false
    }
  }
</script>

<WorkSurface>
  <form class="work-surface-card" on:submit|preventDefault={save}>
    {#if company}
      <h3>{L('WhatsApp 上班时间', 'WhatsApp working hours')}</h3>
      <p>{L('周一到周五，新加坡时间。', 'Monday to Friday, Singapore time.')}</p>
      {#if hours}
        <label>{L('开始', 'Start')} <input type="time" bind:value={hours.start} required /></label>
        <label>{L('结束', 'End')} <input type="time" bind:value={hours.end} required /></label>
      {/if}
    {:else}
      <h3>{L('下班自动回复', 'After-hours automatic reply')}</h3>
      {#if reply}
        <label><input type="checkbox" bind:checked={reply.enabled} /> {L('启用', 'Enabled')}</label>
        <label
          >{L('回复内容', 'Reply text')}
          <textarea bind:value={reply.text} maxlength="500" required={reply.enabled} />
        </label>
        <p>{L('可用 {客户名}、{员工名}', 'Use {customer} and {employee}')}</p>
      {/if}
    {/if}
    <button class="work-surface-button work-surface-primary" disabled={busy || (!hours && !reply)}
      >{L('保存', 'Save')}</button
    >
    {#if error}<p role="alert">
        {L('无法读取或保存设置，请检查设置。', 'Could not load or save the settings. Check the values.')}
      </p>{/if}
    {#if saved}<p role="status">{L('已保存', 'Saved')}</p>{/if}
  </form>
</WorkSurface>

<style>
  /* Sits directly in the settings page column: never shrink (it overlapped the service settings) and keep a side gap. */
  form {
    flex-shrink: 0;
    max-width: 38rem;
    padding: 0.75rem;
    margin: 0.75rem var(--spacing-3, 0.75rem);
  }
  label {
    display: block;
    margin: 0.4rem 0;
  }
  input,
  textarea {
    color: var(--theme-caption-color);
    background: var(--theme-button-default);
  }
  textarea {
    display: block;
    width: 100%;
    min-height: 3rem;
  }
  [role='alert'] {
    color: var(--theme-error-color);
  }
</style>
