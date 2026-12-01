<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import WahaControls from './WahaControls.svelte'
  import { languageStore } from '@hcengineering/ui'
  import contact, { type Channel, type Contact, formatName } from '@hcengineering/contact'
  import { createQuery } from '@hcengineering/presentation'
  import { onMount } from 'svelte'
  import { request } from '../api'

  export let scope: { channel: string } | { group: string }
  export let id: string | undefined = undefined
  export let outgoing = false
  export let sentOn = 0
  export let engine = ''
  let open = false
  let action = ''
  let text = ''
  let address = ''
  let latitude = ''
  let longitude = ''
  function useMapLink (value: string): void {
    try {
      const url = new URL(value)
      if (url.protocol !== 'https:' || !['openstreetmap.org', 'www.openstreetmap.org'].includes(url.hostname)) return
      const points = url.hash.match(/^#map=\d+\/(-?[\d.]+)\/(-?[\d.]+)/)
      if (points !== null) { latitude = points[1]; longitude = points[2] }
    } catch {}
  }
  let at = ''
  let destination = ''
  let results: Array<{ option: string, count: number }> = []
  let message = ''
  let busy = false
  let channels: Channel[] = []
  let people: Contact[] = []
  let groups: Array<{ id: string, name: string }> = []
  let press: ReturnType<typeof setTimeout>
  const channelQuery = createQuery()
  const peopleQuery = createQuery()

  $: L = (zh: string, en: string): string => $languageStore === 'zh' ? zh : en
  $: if (open) channelQuery.query(contact.class.Channel, {}, (rows) => { channels = rows })
  $: if (open && channels.length > 0) peopleQuery.query(contact.class.Contact, {
    _id: { $in: channels.map((row) => row.attachedTo as Contact['_id']) }
  }, (rows) => { people = rows })
  $: choices = Object.fromEntries(people.map((person) => [person._id, formatName(person.name)]))

  onMount(() => () => clearTimeout(press))

  function allowed (op: string, service: string): boolean {
    if (!service) return false
    if (op === 'forward' || op === 'star') return service !== 'GOWS'
    if (op === 'pin') return ['WEBJS', 'NOWEB', 'MOCK'].includes(service)
    if (op === 'event') return ['GOWS', 'MOCK'].includes(service)
    return true
  }

  async function choose (op: string): Promise<void> {
    action = op
    text = ''
    destination = ''
    message = ''
    if (op === 'forward') groups = (await request<{ groups: typeof groups }>('groups', 'POST', {}).catch(() => ({ groups: [] }))).groups
    if (op === 'pollResults') await submit()
  }

  async function submit (): Promise<void> {
    if (busy || !allowed(action, engine)) return
    busy = true
    message = ''
    try {
      const row = channels.find((item) => item._id === destination)
      const result = await request<{ results?: typeof results }>('workspace-feature', 'POST', {
        ...scope, id, op: action, text: action === 'contact' ? choices[row?.attachedTo ?? ''] ?? row?.value : text,
        destination: destination.startsWith('group:') ? undefined : destination,
        destinationGroup: destination.startsWith('group:') ? destination.slice(6) : undefined,
        phone: row?.value, latitude, longitude, address, at: at !== '' ? new Date(at).valueOf() : 0,
        options: address.split('\n').map((item) => item.trim()).filter(Boolean),
        enabled: !['unstar', 'unpin'].includes(text)
      })
      results = result.results ?? []
      message = L('已完成', 'Done')
      if (action !== 'pollResults') action = ''
    } catch {
      message = L('暂时无法完成，请检查账号、消息或发送间隔。', 'Could not complete the action. Check the account, message, or sending interval.')
    } finally { busy = false }
  }

  $: actions = id === undefined ? [
    ['location', L('位置', 'Location')], ['contact', L('联系人名片', 'Contact card')],
    ['poll', L('投票', 'Poll')], ['event', L('活动邀请', 'Event')]
  ] : [
    ['reply', L('回复', 'Reply')], ['reaction', L('表情回应', 'React')], ['forward', L('转发', 'Forward')],
    ...(outgoing ? [['edit', L('编辑', 'Edit')], ['revoke', L('撤回', 'Revoke')]] : []),
    ['star', L('星标', 'Star')], ['pin', L('置顶', 'Pin')], ['pollResults', L('投票结果', 'Poll results')]
  ]
  $: unsupportedText = L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')
</script>

<WahaControls>
<div class="actions" class:message-actions={id !== undefined} class:open
  on:pointerdown={(event) => { if (event.pointerType === 'touch') press = setTimeout(() => { open = true }, 450) }}
  on:pointerup={() => clearTimeout(press)} on:pointercancel={() => clearTimeout(press)}>
  <button class="work-surface-button" type="button" aria-expanded={open} on:click={() => { open = !open }}>
    {id === undefined ? L('更多发送方式', 'More message types') : L('消息操作', 'Message actions')}
  </button>
  {#if open}
    <div class="buttons">
      {#each actions as [key, label] (key)}
        {@const inWindow = key !== 'edit' || (sentOn > 0 && Date.now() - sentOn <= 15 * 60000)}
        <span title={!allowed(key, engine) ? unsupportedText : undefined}>
          <button class="work-surface-button" type="button" disabled={!allowed(key, engine) || !inWindow} on:click={() => choose(key)}>{label}</button>
        </span>
      {/each}
    </div>
    {#if action !== '' && action !== 'pollResults'}
      <div class="fields">
        {#if ['reply', 'reaction', 'edit', 'poll', 'event', 'location'].includes(action)}
          <label>{L('内容 / 标题', 'Text / title')} <input class="waha-field" bind:value={text} maxlength="4096" /></label>
        {/if}
        {#if action === 'forward' || action === 'contact'}
          <label>{action === 'forward' ? L('转发到', 'Forward to') : L('选择联系人', 'Choose a contact')}
            <select class="waha-field" bind:value={destination}><option value="">—</option>
              {#each channels.filter((row) => action === 'contact'
                ? [contact.channelProvider.Whatsapp, contact.channelProvider.Phone].includes(row.provider)
                : row.provider === contact.channelProvider.Whatsapp) as row (row._id)}
                <option value={row._id}>{choices[row.attachedTo] ?? ''} · {row.value}</option>
              {/each}
              {#if action === 'forward'}
                {#each groups as group (group.id)}<option value={'group:' + group.id}>{group.name}</option>{/each}
              {/if}
            </select>
          </label>
        {/if}
        {#if action === 'poll'}
          <label>{L('选项（每行一个，2–12 个）', 'Options (one per line, 2–12)')}<textarea class="waha-field" bind:value={address} /></label>
        {/if}
        {#if action === 'event'}
          <label>{L('时间', 'Time')} <input class="waha-field" type="datetime-local" bind:value={at} /></label>
          <label>{L('地点', 'Place')} <input class="waha-field" bind:value={address} /></label>
        {/if}
        {#if action === 'location'}
          <a href="https://www.openstreetmap.org/" target="_blank" rel="noreferrer">{L('到地图上找位置', 'Find the point on the map')}</a>
          <label>{L('粘贴地图当前位置链接', 'Paste the map link')} <input class="waha-field" type="url" on:change={(event) => useMapLink(event.currentTarget.value)} /></label>
          <label>{L('纬度', 'Latitude')} <input class="waha-field" inputmode="decimal" bind:value={latitude} /></label>
          <label>{L('经度', 'Longitude')} <input class="waha-field" inputmode="decimal" bind:value={longitude} /></label>
        {/if}
        {#if action === 'pin'}
          <label>{L('置顶状态', 'Pin status')} <select class="waha-field" bind:value={text}><option value="">{L('置顶 24 小时', 'Pin for 24 hours')}</option><option value="unpin">{L('取消置顶', 'Unpin')}</option></select></label>
        {/if}
        {#if action === 'star'}
          <label>{L('星标状态', 'Star status')} <select class="waha-field" bind:value={text}><option value="">{L('添加', 'Star')}</option><option value="unstar">{L('移除', 'Unstar')}</option></select></label>
        {/if}
        <button class="work-surface-button" type="button" disabled={busy} on:click={submit}>{L('确认', 'Confirm')}</button>
      </div>
    {/if}
    {#if action === 'pollResults'}
      <ul>{#each results as result (result.option)}<li>{result.option} · {result.count}</li>{:else}<li>{L('暂无投票结果', 'No poll results')}</li>{/each}</ul>
    {/if}
    {#if message}<p role="status">{message}</p>{/if}
  {/if}
</div>
</WahaControls>

<style>
  .buttons { display: flex; flex-wrap: wrap; gap: .25rem; margin-top: .3rem; }
  .fields { display: grid; gap: .3rem; margin-top: .3rem; }
  label { display: grid; }
  button, input, select, textarea {
    border: 1px solid var(--theme-control-border); color: var(--theme-text);
    background: var(--theme-surface); border-radius: .3rem; padding: .3rem;
  }
  button:disabled { opacity: .55; }
  @media (hover: hover) {
    :global(article:not(:hover):not(:focus-within)) .message-actions:not(.open),
    :global(li:not(:hover):not(:focus-within)) .message-actions:not(.open) { opacity: 0; }
  }
</style>
