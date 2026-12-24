<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { languageStore } from '@hcengineering/ui'
  import { onMount } from 'svelte'
  import { request } from '../api'
  import WahaAvatar from './WahaAvatar.svelte'

  export let channel: string
  export let name: string
  export let engine: string
  let about = ''
  let status = ''
  let busy = false
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: if (engine && !['NOWEB', 'GOWS'].includes(engine)) void load()
  onMount(() => {})
  async function load (): Promise<void> {
    about =
      (await request<{ about?: string }>('workspace-feature', 'POST', { op: 'about', channel }).catch(() => undefined))
        ?.about ?? ''
  }
  async function run (op: string): Promise<void> {
    busy = true
    try {
      const result = await request<{ exists?: boolean }>('workspace-feature', 'POST', { op, channel })
      status =
        op === 'saveContact'
          ? L('已保存', 'Saved')
          : result.exists
            ? L('此号码有 WhatsApp', 'Number has WhatsApp')
            : L('此号码没有 WhatsApp', 'Number has no WhatsApp')
    } catch {
      status = L('暂时无法完成', 'Could not complete this action')
    } finally {
      busy = false
    }
  }
</script>

<WahaAvatar {channel} {name} large />
{#if about}<p>{about}</p>{/if}
<div class="buttons">
  <button class="work-surface-button" disabled={busy || !engine} on:click={() => run('checkContact')}
    >{L('查 WhatsApp 号码', 'Check WhatsApp number')}</button
  >
  <span title={engine === 'WPP' ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service') : undefined}>
    <button
      class="work-surface-button"
      disabled={busy || !engine || engine === 'WPP'}
      on:click={() => run('saveContact')}>{L('存入手机通讯录', 'Save to phone contacts')}</button
    >
  </span>
</div>
{#if status}<p role="status">{status}</p>{/if}

<style>
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
</style>
