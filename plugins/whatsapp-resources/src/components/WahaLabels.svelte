<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { languageStore } from '@hcengineering/ui'
  import { onMount } from 'svelte'
  import { request } from '../api'
  import { confirmAction } from '../confirm'
  export let channel: string | undefined = undefined
  interface Label {
    id: string
    name: string
  }
  const detail = (
    action: string,
    args: object = {}
  ): Promise<{ labels: { available?: boolean, enabled?: boolean, labels?: Label[] } }> =>
    request('workspace-feature', 'POST', { op: 'labels', action, channel, ...args })
  let available = false
  let enabled = false
  let loaded = false
  let labels: Label[] = []
  let selected: string[] = []
  let labelId = ''
  let name = ''
  let busy = false
  let error = false
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  async function load (): Promise<void> {
    const result = await detail('status').catch(() => undefined)
    available = result?.labels.available === true
    enabled = result?.labels.enabled === true
    labels = result?.labels.labels ?? []
    if (channel !== undefined && enabled) {
      selected = (await detail('chat').catch(() => undefined))?.labels.labels?.map((row) => row.id) ?? []
    }
    loaded = true
  }
  onMount(() => {
    void load()
  })
  async function run (action: string): Promise<void> {
    if (busy) return
    busy = true
    error = false
    try {
      await detail(action, { enabled: !enabled, labelId, text: name, ids: selected })
      labelId = ''
      name = ''
      await load()
    } catch {
      error = true
    } finally {
      busy = false
    }
  }
</script>

{#if channel === undefined || enabled}
  <section class="work-surface-card labels">
    <h3>{L('WhatsApp 标签', 'WhatsApp labels')}</h3>
    {#if channel === undefined}
      <label>
        <input type="checkbox" checked={enabled} disabled={!available || busy} on:change={() => run('toggle')} />
        {L('标签同步到手机', 'Sync labels with phone')}
      </label>
      {#if loaded && !available}<p>
          {L('此账号未提供 WhatsApp Business 标签。', 'This account does not provide WhatsApp Business labels.')}
        </p>{/if}
      {#if enabled}
        <div class="controls">
          <select class="waha-field" bind:value={labelId} aria-label={L('选择标签', 'Select label')}>
            <option value="">{L('新标签', 'New label')}</option>
            {#each labels as label (label.id)}<option value={label.id}>{label.name}</option>{/each}
          </select>
          <input class="waha-field" bind:value={name} maxlength="100" aria-label={L('标签名称', 'Label name')} />
          <button
            class="work-surface-button"
            disabled={!name.trim() || busy}
            on:click={() => run(labelId ? 'rename' : 'create')}
          >
            {labelId ? L('改名', 'Rename') : L('创建', 'Create')}
          </button>
          <button
            class="work-surface-button"
            disabled={!labelId || busy}
            on:click={async () => {
              if (
                await confirmAction(
                  L('确定删除手机上的这个标签？', 'Delete this label from the phone?'),
                  'WhatsApp',
                  true
                )
              ) {
                void run('delete')
              }
            }}>{L('删除', 'Delete')}</button
          >
          <button class="work-surface-button" disabled={busy} on:click={load}
            >{L('刷新手机标签', 'Refresh phone labels')}</button
          >
        </div>
      {/if}
    {:else}
      <label
        >{L('对话标签', 'Chat labels')}
        <select class="waha-field" multiple bind:value={selected} size="4">
          {#each labels as label (label.id)}<option value={label.id}>{label.name}</option>{/each}
        </select>
      </label>
      <button class="work-surface-button" disabled={busy} on:click={() => run('assign')}
        >{L('保存标签', 'Save labels')}</button
      >
      <button class="work-surface-button" disabled={busy} on:click={load}>{L('刷新', 'Refresh')}</button>
      <button class="work-surface-button" disabled={busy} on:click={() => run('import')}
        >{L('复制公司标签到手机', 'Copy company labels to phone')}</button
      >
      <button class="work-surface-button" disabled={busy} on:click={() => run('export')}
        >{L('复制手机标签到公司', 'Copy phone labels to company')}</button
      >
    {/if}
    {#if error}<p role="alert">{L('标签操作失败', 'Label action failed')}</p>{/if}
  </section>
{/if}

<style>
  .labels {
    padding: var(--theme-card-padding);
    margin-block: 0.5rem;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  select {
    max-width: 100%;
    background: var(--theme-surface);
    color: var(--theme-text);
  }
</style>
