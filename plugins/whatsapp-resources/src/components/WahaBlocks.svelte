<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { languageStore } from '@hcengineering/ui'
  import { createEventDispatcher, onMount } from 'svelte'
  import { ConnectionError, request } from '../api'
  import { confirmAction } from '../confirm'

  export let channel: string | undefined = undefined
  export let phone = ''
  interface BlockState {
    blocked: string[]
    canBlock: boolean
    available: boolean
  }
  const dispatch = createEventDispatcher<{ changed: string[] }>()
  let state: BlockState | undefined
  let busy = false
  let error = false
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: number = phone.replace(/[^0-9]/g, '')
  $: blocked = state?.blocked.includes(number) === true

  async function load (): Promise<void> {
    state = await request<BlockState>('workspace-feature', 'POST', { op: 'blockState' }).catch(() => undefined)
  }
  onMount(() => {
    void load()
  })

  async function change (enabled: boolean, phone?: string): Promise<void> {
    if (busy || state?.canBlock !== true || !state.available) return
    if (
      !(await confirmAction(
        enabled ? L('确定拉黑这个号码？', 'Block this number?') : L('确定取消拉黑？', 'Unblock this number?'),
        'WhatsApp',
        enabled
      ))
    ) {
      return
    }
    busy = true
    error = false
    try {
      await request('workspace-feature', 'POST', { op: 'block', enabled, channel, phone })
      await load()
      if (state !== undefined) dispatch('changed', state.blocked)
    } catch (err) {
      if (err instanceof ConnectionError && err.code === 'Unsupported') state = { ...state, available: false }
      else error = true
    } finally {
      busy = false
    }
  }
</script>

{#if state}
  {#if !channel}
    <section class="work-surface-card list">
      <h3>{L('已拉黑的号码', 'Blocked numbers')}</h3>
      {#each state.blocked as phone (phone)}
        <div>
          +{phone}
          <button
            class="work-surface-button"
            type="button"
            disabled={busy || !state.available || !state.canBlock}
            on:click={() => change(false, phone)}>{L('取消拉黑', 'Unblock')}</button
          >
        </div>
      {:else}<p>{L('没有通过此应用拉黑的号码', 'No numbers blocked through this app')}</p>{/each}
      {#if !state.available}<p>{L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')}</p>{/if}
    </section>
  {:else if state.canBlock}
    <button
      class="work-surface-button"
      type="button"
      disabled={busy || !state.available}
      title={!state.available ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service') : undefined}
      on:click={() => change(!blocked)}>{blocked ? L('取消拉黑', 'Unblock') : L('拉黑', 'Block')}</button
    >
  {/if}
  {#if error}<p role="alert">
      {L('暂时无法完成，请稍后再试。', 'Could not complete this action. Try again later.')}
    </p>{/if}
{/if}

<style>
  .list {
    max-width: 40rem;
    padding: var(--theme-card-padding);
    margin-block: 0.5rem;
  }
  .list > div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.25rem 0;
  }
  [role='alert'] {
    color: var(--theme-danger);
  }
</style>
