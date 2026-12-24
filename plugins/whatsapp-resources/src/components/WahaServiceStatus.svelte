<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { WorkSurface, languageStore } from '@hcengineering/ui'
  import { onMount } from 'svelte'
  import { request } from '../api'

  interface Status {
    healthy: boolean
    version?: string
    engine?: string
    sessions: Array<{ phone?: string, status: string }>
    checkedAt: number
  }
  let state: Status | undefined
  let error = false
  let active = false
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  async function refresh (): Promise<void> {
    try {
      const result = await request<Status>('waha-service-status')
      if (active) {
        state = result
        error = false
      }
    } catch {
      if (active) error = true
    }
  }
  onMount(() => {
    active = true
    void refresh()
    const timer = setInterval(() => {
      void refresh()
    }, 60_000)
    return () => {
      active = false
      clearInterval(timer)
    }
  })
</script>

<WorkSurface>
  <section class="work-surface-card status">
    <h3>{L('WhatsApp 服务状态', 'WhatsApp service status')}</h3>
    {#if error}<p class="danger" role="status">{L('查不到服务状态', 'Service status could not be checked')}</p>{/if}
    {#if state}
      <dl>
        <dt>{L('服务', 'Service')}</dt>
        <dd class:danger={!state.healthy}>{state.healthy ? L('正常', 'Healthy') : L('异常', 'Unhealthy')}</dd>
        <dt>{L('版本', 'Version')}</dt>
        <dd>{state.version ?? '—'}</dd>
        <dt>{L('引擎', 'Engine')}</dt>
        <dd>{state.engine ?? '—'}</dd>
        <dt>{L('最后检查时间', 'Last checked')}</dt>
        <dd>{new Date(state.checkedAt).toLocaleString()}</dd>
      </dl>
      <h4>{L('本工作区号码', 'Numbers in this workspace')}</h4>
      <ul>
        {#each state.sessions as row}
          <li>
            <span>{row.phone ?? L('未配对号码', 'Unpaired number')}</span>
            <span class:danger={['STOPPED', 'FAILED', 'UNKNOWN'].includes(row.status)}>
              {row.status === 'WORKING'
                ? L('在线', 'Online')
                : ['STARTING', 'SCAN_QR_CODE', 'PASSKEY_CONFIRMATION_REQUIRED'].includes(row.status)
                    ? L('等待配对或启动', 'Waiting to pair or start')
                    : row.status === 'UNKNOWN'
                      ? L('状态未知', 'Status unknown')
                      : L('断线', 'Disconnected')}
            </span>
          </li>
        {:else}<li>{L('暂无号码', 'No numbers')}</li>{/each}
      </ul>
    {/if}
  </section>
</WorkSurface>

<style>
  .status {
    padding: var(--theme-card-padding);
    margin-block: 0.6rem;
  }
  h3,
  h4 {
    margin: 0 0 0.5rem;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.35rem 0.75rem;
  }
  dt {
    color: var(--theme-muted);
  }
  dd {
    margin: 0;
  }
  ul {
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.25rem 0;
  }
  .danger {
    color: var(--theme-danger);
  }
</style>
