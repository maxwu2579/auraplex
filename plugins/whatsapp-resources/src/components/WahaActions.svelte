<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import WahaSticker from './WahaSticker.svelte'
  import WahaControls from './WahaControls.svelte'
  import { languageStore } from '@hcengineering/ui'
  import contact, { type Channel, type Contact, formatName } from '@hcengineering/contact'
  import { createQuery } from '@hcengineering/presentation'
  import { createEventDispatcher, onMount } from 'svelte'
  import { request } from '../api'
  import { coordinatesFromMapLink, validCoordinates } from '../location'

  export let scope: { channel: string } | { group: string }
  export let id: string | undefined = undefined
  export let engine = ''
  export let initialAction = ''
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type
  const dispatch = createEventDispatcher<{ applied: void, close: true }>()
  let action = ''
  let text = ''
  let address = ''
  let latitude = ''
  let longitude = ''
  let mapLink = ''
  let locationError = ''
  let locating = false
  let locationVersion = 0
  let hasGeolocation = false

  function useMapLink (value: string): void {
    mapLink = value
    const coordinates = coordinatesFromMapLink(value)
    if (coordinates !== undefined) {
      latitude = coordinates.latitude
      longitude = coordinates.longitude
    }
    locationError =
      value.trim() !== '' && coordinates === undefined
        ? L(
          '地图链接中没有可用坐标。可直接发送地址。',
          'This link has no usable coordinates. You can send the address directly.'
        )
        : ''
  }

  function locate (): void {
    if (!hasGeolocation || locating) return
    locationError = ''
    locating = true
    const version = locationVersion
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (version !== locationVersion) return
        latitude = String(coords.latitude)
        longitude = String(coords.longitude)
        locating = false
      },
      () => {
        if (version !== locationVersion) return
        locating = false
        locationError = L(
          '取不到当前位置。你仍可填地址或贴地图链接。',
          'Could not get your location. You can still enter an address or paste a map link.'
        )
      },
      { timeout: 10_000, maximumAge: 0 }
    )
  }
  let at = ''
  let destination = ''
  let message = ''
  let busy = false
  let channels: Channel[] = []
  let people: Contact[] = []
  let groups: Array<{ id: string, name: string }> = []
  const channelQuery = createQuery()
  const peopleQuery = createQuery()

  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: if (action === 'contact' || action === 'forward') {
    channelQuery.query(contact.class.Channel, {}, (rows) => {
      channels = rows
    })
  }
  $: if ((action === 'contact' || action === 'forward') && channels.length > 0) {
    peopleQuery.query(
      contact.class.Contact,
      {
        _id: { $in: channels.map((row) => row.attachedTo as Contact['_id']) }
      },
      (rows) => {
        people = rows
      }
    )
  }
  $: choices = Object.fromEntries(people.map((person) => [person._id, formatName(person.name)]))

  onMount(() => {
    hasGeolocation = window.isSecureContext && navigator.geolocation !== undefined
    if (initialAction !== '') void choose(initialAction)
    return () => {
      locationVersion++
    }
  })

  function allowed (op: string, service: string): boolean {
    if (!service) return false
    if (op === 'forward' || op === 'star') return service !== 'GOWS'
    if (op === 'pin') return ['WEBJS', 'NOWEB', 'MOCK'].includes(service)
    if (op === 'event') return ['GOWS', 'MOCK'].includes(service)
    return true
  }

  async function choose (op: string): Promise<void> {
    action = op
    locationVersion++
    locating = false
    locationError = ''
    mapLink = ''
    latitude = ''
    longitude = ''
    address = ''
    at = ''
    text = ''
    destination = ''
    message = ''
    if (op === 'forward') {
      groups = (await request<{ groups: typeof groups }>('groups', 'POST', {}).catch(() => ({ groups: [] }))).groups
    }
  }

  async function submit (): Promise<void> {
    if (busy || !allowed(action, engine) || (action === 'location' && !locationReady)) return
    busy = true
    message = ''
    try {
      const row = channels.find((item) => item._id === destination)
      await request('workspace-feature', 'POST', {
        ...scope,
        id,
        op: action,
        text: action === 'contact' ? (choices[row?.attachedTo ?? ''] ?? row?.value) : text,
        destination: destination.startsWith('group:') ? undefined : destination,
        destinationGroup: destination.startsWith('group:') ? destination.slice(6) : undefined,
        phone: row?.value,
        latitude,
        longitude,
        address,
        at: at !== '' ? new Date(at).valueOf() : 0,
        options: address
          .split('\n')
          .map((item) => item.trim())
          .filter(Boolean)
      })
      dispatch('applied')
      dispatch('close', true)
    } catch {
      message = L(
        '暂时无法完成，请检查账号、消息或发送间隔。',
        'Could not complete the action. Check the account, message, or sending interval.'
      )
    } finally {
      busy = false
    }
  }

  $: actions = [
    ['location', L('位置', 'Location')],
    ['contact', L('联系人名片', 'Contact card')],
    ['poll', L('投票', 'Poll')],
    ['sticker', L('贴纸', 'Sticker')],
    ['event', L('活动邀请', 'Event')]
  ]
  $: locationReady =
    validCoordinates(latitude, longitude) || (latitude.trim() === '' && longitude.trim() === '' && text.trim() !== '')
  $: unsupportedText = L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')
</script>

<WahaControls>
  <div class="actions">
    {#if !initialAction}
      <div class="buttons">
        {#each actions as [key, label] (key)}
          <span title={!allowed(key, engine) ? unsupportedText : undefined}>
            <button
              class="work-surface-button"
              type="button"
              disabled={!allowed(key, engine) || busy}
              aria-pressed={action === key}
              on:click={() => choose(key)}>{label}</button
            >
          </span>
        {/each}
      </div>
    {/if}
    {#if action === 'sticker'}
      <WahaSticker
        {scope}
        on:close={() => {
          dispatch('applied')
          dispatch('close', true)
        }}
      />
    {:else if action !== '' && action !== 'pollResults'}
      <div class="fields">
        {#if ['poll', 'event'].includes(action)}
          <label
            >{L('内容 / 标题', 'Text / title')} <input class="waha-field" bind:value={text} maxlength="4096" /></label
          >
        {/if}
        {#if action === 'forward' || action === 'contact'}
          <label
            >{action === 'forward' ? L('转发到', 'Forward to') : L('选择联系人', 'Choose a contact')}
            <select class="waha-field" bind:value={destination}
              ><option value="">—</option>
              {#each channels.filter((row) => (action === 'contact' ? [contact.channelProvider.Whatsapp, contact.channelProvider.Phone].includes(row.provider) : row.provider === contact.channelProvider.Whatsapp)) as row (row._id)}
                <option value={row._id}>{choices[row.attachedTo] ?? ''} · {row.value}</option>
              {/each}
              {#if action === 'forward'}
                {#each groups as group (group.id)}<option value={'group:' + group.id}>{group.name}</option>{/each}
              {/if}
            </select>
          </label>
        {/if}
        {#if action === 'poll'}
          <label
            >{L('选项（每行一个，2–12 个）', 'Options (one per line, 2–12)')}<textarea
              class="waha-field"
              bind:value={address}
            /></label
          >
        {/if}
        {#if action === 'event'}
          <label>{L('时间', 'Time')} <input class="waha-field" type="datetime-local" bind:value={at} /></label>
          <label>{L('地点', 'Place')} <input class="waha-field" bind:value={address} /></label>
        {/if}
        {#if action === 'location'}
          <label>{L('地址', 'Address')} <input class="waha-field" bind:value={text} maxlength="200" /></label>
          <button
            type="button"
            class="work-surface-button"
            disabled={!hasGeolocation || locating}
            on:click={locate}
            title={!hasGeolocation
              ? L('浏览器定位需要 HTTPS 或 localhost', 'Browser location requires HTTPS or localhost')
              : undefined}
          >
            {locating ? L('正在定位…', 'Finding location…') : L('用我现在的位置', 'Use my current location')}
          </button>
          <label
            >{L('地图链接（可选）', 'Map link (optional)')}
            <input
              class="waha-field"
              type="url"
              value={mapLink}
              on:change={(event) => {
                useMapLink(event.currentTarget.value)
              }}
            />
          </label>
          <div class="coordinates">
            <label>{L('纬度', 'Latitude')} <input class="waha-field" inputmode="decimal" bind:value={latitude} /></label
            >
            <label
              >{L('经度', 'Longitude')} <input class="waha-field" inputmode="decimal" bind:value={longitude} /></label
            >
          </div>
          {#if locationError}<p role="status">{locationError}</p>{/if}
        {/if}
        <button
          class="work-surface-button work-surface-primary"
          type="button"
          disabled={busy || locating || (action === 'location' && !locationReady)}
          on:click={submit}>{L('确认', 'Confirm')}</button
        >
      </div>
    {/if}
    {#if message}<p role="alert">{message}</p>{/if}
  </div>
</WahaControls>

<style>
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin-top: 0.3rem;
  }
  .fields {
    display: grid;
    gap: 0.3rem;
    margin-top: 0.3rem;
  }
  label {
    display: grid;
    gap: 0.25rem;
  }
  .coordinates {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }
  .buttons button[aria-pressed='true'] {
    background: var(--theme-active-surface);
    color: var(--theme-accent);
  }
  [role='alert'] {
    color: var(--theme-danger);
  }
</style>
