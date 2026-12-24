<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { WorkSurface, languageStore } from '@hcengineering/ui'
  import { createEventDispatcher, onMount } from 'svelte'
  import { ConnectionError, request } from '../api'
  import { confirmAction } from '../confirm'

  interface Job {
    done: boolean
    total: number
    results: Array<{ phone?: string, outcome: 'ok' | 'failed' | 'unsupported' }>
  }
  interface State {
    count: number
    available: boolean
    job?: Job
  }
  let state: State | undefined
  let pending = false
  let error = ''
  let alive = false
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type
  const dispatch = createEventDispatcher<{ changed: void }>()
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  async function load (): Promise<void> {
    try {
      const value = await request<State>('waha-sessions-bulk')
      if (!alive) return
      if (state?.job?.done === false && value.job?.done === true) dispatch('changed')
      state = value
    } catch {
      if (alive) error = L('查不到会话状态', 'Could not check session status')
    }
  }

  onMount(() => {
    alive = true
    void load()
    const timer = setInterval(() => {
      if (state?.job?.done === false) void load()
    }, 2000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  })

  async function run (action: 'start' | 'stop'): Promise<void> {
    if (pending || state?.available !== true || state.job?.done === false) return
    pending = true
    error = ''
    try {
      const current = await request<State>('waha-sessions-bulk')
      state = current
      if (!current.available || current.count === 0 || current.job?.done === false) return
      const warning =
        action === 'stop'
          ? L(
            '将下线本工作区的 ' + current.count + ' 个号码。下线期间收不到 WhatsApp 消息。继续吗？',
            'Take ' +
                current.count +
                ' numbers in this workspace offline? WhatsApp messages cannot be received while offline.'
          )
          : L(
            '上线本工作区的 ' + current.count + ' 个号码？',
            'Bring ' + current.count + ' numbers in this workspace online?'
          )
      if (!(await confirmAction(warning, 'WhatsApp', action === 'stop'))) return
      state = {
        ...current,
        job: (await request<{ job: Job }>('waha-sessions-bulk', 'POST', { action, count: current.count })).job
      }
    } catch (err) {
      if (err instanceof ConnectionError && err.code === 'Unsupported' && state !== undefined) {
        state = { ...state, available: false }
      } else if (err instanceof ConnectionError && err.code === 'BindingsChanged') {
        error = L('绑定数量已变，请重新确认。', 'The number of bindings changed. Confirm again.')
      } else error = L('无法启动批量操作，请稍后再试。', 'Could not start the bulk operation. Try again later.')
    } finally {
      pending = false
    }
  }
</script>

<WorkSurface>
  <section class="work-surface-card bulk">
    <h3>{L('批量开关会话', 'Manage all workspace sessions')}</h3>
    <div
      class="actions"
      title={state?.available === false
        ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')
        : undefined}
    >
      <button
        type="button"
        class="work-surface-button"
        disabled={pending || !state?.available || !state.count || state.job?.done === false}
        on:click={() => run('start')}>{L('全部上线', 'Bring all online')}</button
      >
      <button
        type="button"
        class="work-surface-button"
        disabled={pending || !state?.available || !state.count || state.job?.done === false}
        on:click={() => run('stop')}>{L('全部下线', 'Take all offline')}</button
      >
    </div>
    {#if state?.available === false}<p role="status">
        {L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')}
      </p>{/if}
    {#if state?.job}
      <p role="status">{state.job.results.length} / {state.job.total}</p>
      <ul>
        {#each state.job.results as row}<li>
            {row.phone ?? '—'} · {row.outcome === 'ok'
              ? L('成功', 'Success')
              : row.outcome === 'unsupported'
                ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')
                : L('失败', 'Failed')}
          </li>{/each}
      </ul>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
  </section>
</WorkSurface>

<style>
  .bulk {
    padding: var(--theme-card-padding);
    margin-block: 0.6rem;
  }
  h3 {
    margin: 0 0 0.5rem;
  }
  .actions {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  [role='alert'] {
    color: var(--theme-danger);
  }
</style>
