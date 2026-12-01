<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import WahaControls from './WahaControls.svelte'
  import { WorkSurface } from '@hcengineering/ui'
  import whatsapp from '@hcengineering/whatsapp'
  import { onMount } from 'svelte'
  import { Label } from '@hcengineering/ui'
  import WahaGroupManagement from './WahaGroupManagement.svelte'
  import WahaActions from './WahaActions.svelte'
  import WahaAttachment from './WahaAttachment.svelte'
  import { request, sendWahaAttachment } from '../api'

  export let supervisor = false
  export let standalone = false
  let employees: Array<{ id: string, name: string }> = []
  let groups: Array<{ id: string, name: string }> = []
  let messages: Array<{ id: string, timestamp: number, fromMe: boolean, sender: string, body: string, hasMedia: boolean }> = []
  let group = ''
  let employee = ''
  let open = standalone
  let engine = ''
  onMount(() => {
    if (standalone) void loadGroups()
    void request<{ engine: string }>('workspace-feature', 'POST', { op: 'capabilities' }).then((value) => { engine = value.engine }).catch(() => {})
  })
  let busy = false
  let error = false
  let text = ''
  const s = whatsapp.string
  const scope = (): { employee?: string } => employee === '' ? {} : { employee }
  async function loadGroups (): Promise<void> {
    groups = []
    messages = []
    group = ''
    error = false
    try {
      if (supervisor && employees.length === 0) employees = await request<typeof employees>('supervision/employees')
      groups = (await request<{ groups: typeof groups }>('groups', 'POST', scope())).groups
    } catch { error = true }
  }
  async function loadMessages (): Promise<void> {
    messages = []
    if (group === '') return
    if (employee === '' && standalone) void request('workspace-feature', 'POST', { op: 'seen', group }).catch(() => {})
    try {
      messages = (await request<{ messages: typeof messages }>('groups', 'POST', { group, ...scope() })).messages
    } catch { error = true }
  }
  async function send (file?: File): Promise<void> {
    if (busy || group === '' || employee !== '') return
    busy = true
    error = false
    try {
      if (file !== undefined) await sendWahaAttachment(group, file, text)
      else {
        if (text.trim() === '') return
        await request('groups', 'POST', { group, text })
      }
      text = ''
      await loadMessages()
    } catch { error = true } finally { busy = false }
  }
</script>

<WorkSurface>
<WahaControls>
<section class="groups">
  {#if !standalone}<button class="work-surface-button" aria-expanded={open} on:click={() => { open = !open; if (open) void loadGroups() }}><Label label={s.AuraplexGroups} /></button>{/if}
  {#if open}
    {#if employees.length > 0}
      <select class="waha-field" bind:value={employee} on:change={loadGroups}>
        <option value=""><Label label={s.AuraplexMyGroups} /></option>
        {#each employees as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
      </select>
    {/if}
    <select class="waha-field" bind:value={group} on:change={loadMessages}>
      <option value=""><Label label={s.AuraplexChooseGroup} /></option>
      {#each groups as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
    </select>
    {#if standalone && employee === ''}<WahaGroupManagement {group} on:change={loadGroups} />{/if}
    <button class="work-surface-button" on:click={loadMessages}><Label label={s.AuraplexRefreshGroup} /></button>
    {#if error}<p role="alert"><Label label={s.Failed} /></p>{/if}
    <ol>{#each messages as message (message.id)}
      <li><strong>{message.sender || '—'}</strong> · {new Date(message.timestamp * 1000).toLocaleString()}<p>{message.body}</p>
        {#if message.hasMedia}<WahaAttachment mediaId={message.id} scope={{ group, ...scope() }} deferred />{/if}
        {#if standalone && employee === ''}<WahaActions scope={{ group }} id={message.id} outgoing={message.fromMe} sentOn={message.timestamp * 1000} {engine} />{/if}
      </li>
    {/each}</ol>
    {#if group && employee === ''}
      <form on:submit|preventDefault={() => send()}>
        <label><Label label={s.Reply} /><textarea class="waha-field" bind:value={text} maxlength="4096" /></label>
        <label><Label label={s.AddWahaAttachment} /><input type="file" on:change={(event) => {
          const file = event.currentTarget.files?.[0]
          if (file) void send(file)
        }} /></label>
        <button class="work-surface-button" disabled={busy}><Label label={s.Send} /></button>
      </form>
      {#if standalone}<WahaActions scope={{ group }} {engine} />{/if}
    {/if}
  {/if}
</section>
</WahaControls>
</WorkSurface>
<style>
  .groups { padding: .6rem 1.4rem; color: var(--theme-caption-color); }
  ol { max-height: 24rem; overflow: auto; }
  form, label { display: grid; gap: .4rem; }
  button, select, textarea { color: var(--theme-caption-color); background: var(--theme-button-default);
    border: 1px solid var(--theme-divider-color); border-radius: .35rem; padding: .4rem; }
</style>
