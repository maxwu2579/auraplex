<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { languageStore } from '@hcengineering/ui'
  import { onMount } from 'svelte'
  import { request } from '../api'

  export let channel: string | undefined = undefined
  export let blocked = false
  let quota:
  | {
    total?: number
    remaining?: number
    resetsAt?: number
    locked?: boolean
    unlocksAt?: number
    capped?: boolean
    newChat?: boolean
  }
  | undefined
  let failed = false
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: limited = quota?.locked === true || quota?.capped === true || quota?.remaining === 0
  $: blocked = quota?.newChat === true && limited
  $: low =
    quota?.remaining !== undefined &&
    quota.total !== undefined &&
    quota.total > 0 &&
    quota.remaining / quota.total <= 0.2
  $: expiry = quota?.locked ? quota.unlocksAt : quota?.resetsAt

  onMount(() => {
    let active = true
    const load = async (): Promise<void> => {
      try {
        const result = await request<{ quota: typeof quota }>('workspace-feature', 'POST', { op: 'quota', channel })
        if (active) {
          quota = result.quota
          failed = false
        }
      } catch {
        if (active) failed = true
      }
    }
    void load()
    const timer = setInterval(() => {
      void load()
    }, 60_000)
    return () => {
      active = false
      clearInterval(timer)
    }
  })
</script>

{#if channel === undefined || (quota?.newChat === true && (low || limited))}
  <p class:warning={low} class:danger={limited} role="status">
    {#if quota?.locked}
      {L('主动联系新客户已锁定', 'New conversations are locked')}
    {:else if quota?.capped || quota?.remaining === 0}
      {L('主动联系新客户的额度已用完', 'New conversation quota exhausted')}
    {:else if quota?.remaining !== undefined}
      {L('本周期可联系的新客户数', 'New contacts remaining this cycle')} · {quota.remaining}
    {:else if failed}
      {L('暂时无法查询发送额度', 'Could not check the send quota')}
    {:else if quota !== undefined}
      {L('当前 WhatsApp 服务未提供发送额度', 'This WhatsApp service did not report a send quota')}
    {/if}
    {#if expiry !== undefined}
      · {L('恢复时间', 'Resets')} {new Date(expiry).toLocaleString()}{/if}
  </p>
{/if}

<style>
  p:empty {
    display: none;
  }
  p {
    margin: 0.35rem 0;
    color: var(--theme-text);
  }
  .warning {
    color: var(--theme-warning-color, var(--theme-accent));
  }
  .danger {
    color: var(--theme-danger);
  }
</style>
