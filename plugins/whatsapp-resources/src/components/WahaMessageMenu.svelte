<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { WorkSurface, languageStore } from '@hcengineering/ui'
  import { createEventDispatcher } from 'svelte'
  import WahaControls from './WahaControls.svelte'
  import WahaActions from './WahaActions.svelte'
  import { request } from '../api'
  import type { MessageDraft, MessageScope } from '../messageActions'

  export let scope: MessageScope
  export let id: string
  export let content: string
  export let editable: boolean
  export let outgoing: boolean
  export let poll: boolean
  export let engine: string
  const dispatch = createEventDispatcher<{ close: MessageDraft | { changed: true } | undefined }>()
  let action = ''
  let error = false
  let busy = false
  let results: Array<{ option: string, count: number }> | undefined

  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: actions = [
    ['reply', L('回复', 'Reply')],
    ['reaction', L('表情回应', 'React')],
    ['forward', L('转发', 'Forward')],
    ...(editable ? [['edit', L('编辑', 'Edit')]] : []),
    ...(outgoing ? [['revoke', L('撤回', 'Revoke')]] : []),
    ['star', L('星标', 'Star')],
    ['pin', L('置顶', 'Pin')],
    ...(poll ? [['pollResults', L('投票结果', 'Poll results')]] : [])
  ]

  function supported (key: string, engine: string): boolean {
    if (!engine) return false
    if (['forward', 'star'].includes(key)) return engine !== 'GOWS'
    if (key === 'pin') return ['WEBJS', 'NOWEB', 'MOCK'].includes(engine)
    return true
  }

  async function choose (key: string): Promise<void> {
    if (key === 'reply' || key === 'edit') {
      dispatch('close', { action: key, id, text: content })
    } else {
      action = key
      if (key === 'pollResults') await submit()
    }
  }

  async function submit (text?: string, enabled = true): Promise<void> {
    if (busy) return
    busy = true
    error = false
    try {
      const result = await request<{ results?: typeof results }>('workspace-feature', 'POST', {
        ...scope,
        id,
        op: action,
        text,
        enabled
      })
      if (action === 'pollResults') results = result.results ?? []
      else dispatch('close', { changed: true })
    } catch {
      error = true
    } finally {
      busy = false
    }
  }
</script>

<WorkSurface
  ><WahaControls>
    <div class="work-surface-card menu">
      {#if action === ''}
        {#each actions as [key, title] (key)}
          <button
            class="work-surface-button"
            type="button"
            disabled={!supported(key, engine)}
            title={!supported(key, engine)
              ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')
              : undefined}
            on:click={() => choose(key)}>{title}</button
          >
        {/each}
      {:else if action === 'reaction'}
        <div class="emoji" aria-label={L('选择表情', 'Choose a reaction')}>
          {#each ['👍', '❤️', '😂', '😮', '😢', '🙏'] as emoji (emoji)}
            <button type="button" class="work-surface-button waha-icon" disabled={busy} on:click={() => submit(emoji)}
              >{emoji}</button
            >
          {/each}
        </div>
      {:else if action === 'forward'}
        <WahaActions
          {scope}
          {id}
          {engine}
          initialAction="forward"
          on:applied={() => dispatch('close', { changed: true })}
        />
      {:else if action === 'pollResults'}
        {#if busy}<p role="status">{L('正在读取…', 'Loading…')}</p>{/if}
        {#if results}
          <ul>
            {#each results as result (result.option)}<li>{result.option} · {result.count}</li>{:else}<li>
                {L('暂无投票结果', 'No poll results')}
              </li>{/each}
          </ul>
        {/if}
      {:else}
        {#if action === 'revoke'}<p>{L('为所有人撤回这条消息？', 'Revoke this message for everyone?')}</p>{/if}
        <button
          type="button"
          class="work-surface-button work-surface-primary"
          disabled={busy}
          on:click={() => submit()}
        >
          {action === 'revoke'
            ? L('撤回', 'Revoke')
            : action === 'pin'
              ? L('置顶 24 小时', 'Pin for 24 hours')
              : L('添加星标', 'Star')}
        </button>
        {#if action !== 'revoke'}
          <button type="button" class="work-surface-button" disabled={busy} on:click={() => submit(undefined, false)}>
            {action === 'pin' ? L('取消置顶', 'Unpin') : L('移除星标', 'Unstar')}
          </button>
        {/if}
      {/if}
      {#if action !== ''}
        <button
          type="button"
          class="work-surface-button"
          disabled={busy}
          on:click={() => {
            action = ''
            error = false
          }}
        >
          {L('返回', 'Back')}
        </button>
      {/if}
      {#if error}<p class="error" role="alert">
          {L('操作失败，请检查连接或稍后重试。', 'Action failed. Check the connection or try again.')}
        </p>{/if}
    </div>
  </WahaControls></WorkSurface
>

<style>
  .menu {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.5rem;
    min-width: 10rem;
    max-width: min(24rem, 90vw);
    max-height: 70vh;
    overflow: auto;
  }
  .menu > button {
    text-align: start;
  }
  .emoji {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }
  .emoji button {
    font-size: 1.15rem;
  }
  .error {
    color: var(--theme-danger);
  }
</style>
