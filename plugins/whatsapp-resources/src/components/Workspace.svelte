<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import WahaProfile from './WahaProfile.svelte'
  import WahaBlocks from './WahaBlocks.svelte'
  import WahaQuota from './WahaQuota.svelte'
  import WahaControls from './WahaControls.svelte'
  import { onMount } from 'svelte'
  import contact, { formatName, type Channel, type Contact, type Organization } from '@hcengineering/contact'
  import { AccountRole, SortingOrder, getCurrentAccount, type OperationDomain, type Ref } from '@hcengineering/core'
  import { createQuery, getClient } from '@hcengineering/presentation'
  import { InboxNotificationsClientImpl } from '@hcengineering/notification-resources'
  import { Component, Label, WorkSurface, type AnyComponent, languageStore, location } from '@hcengineering/ui'
  import whatsapp, { type WhatsappMessage } from '@hcengineering/whatsapp'
  import { disconnect, getConnection, request, type ConnectionState } from '../api'
  import AutomaticReplySettings from './AutomaticReplySettings.svelte'
  import Chat from './Chat.svelte'
  import Connect from './Connect.svelte'
  import Groups from './Groups.svelte'
  import Connections from './Connections.svelte'
  import WahaLabels from './WahaLabels.svelte'
  import WahaContact from './WahaContact.svelte'
  import WahaCardBatch from './WahaCardBatch.svelte'
  import WahaAvatar from './WahaAvatar.svelte'
  import WahaAttachment from './WahaAttachment.svelte'

  type Tab = 'chats' | 'groups' | 'unassigned' | 'calls' | 'number' | 'connections' | 'cards'
  interface Conversation {
    channel: string
    name: string
    phone: string
    sendOn: number
  }
  interface SupervisedMessage {
    id: string
    content: string
    sendOn: number
    direction: string
    mediaId?: string
    mediaDeferred?: boolean
  }

  const s = whatsapp.string
  const client = getClient()
  const me = getCurrentAccount()
  const inbox = InboxNotificationsClientImpl.getClient().inboxNotifications
  const channelsQuery = createQuery()
  const messagesQuery = createQuery()
  const customersQuery = createQuery()
  let tab: Tab = 'chats'
  let connection: ConnectionState | undefined
  let connecting = true
  let connectionError = false
  let queueAllowed = me.role === AccountRole.Owner
  let allSources = false
  let supervisors: Array<{ id: string, name: string }> = []
  let employee = ''
  let selected = ''
  let archivedOnly = false
  let archived = new Set<string>()
  let blockedPhones = new Set<string>()
  let manuallyUnread = new Set<string>()
  let menu = ''
  let engine = ''
  let phoneLabels: Array<{ id: string, name: string }> = []
  let phoneLabel = ''
  let labelPhones = new Set<string>()
  let labelRequest = 0
  async function filterPhoneLabel (id: string): Promise<void> {
    const generation = ++labelRequest
    const match = id
      ? await request<{ labels: { phones: string[] } }>('workspace-feature', 'POST', {
        op: 'labels',
        action: 'match',
        labelId: id
      }).catch(() => undefined)
      : undefined
    if (generation === labelRequest) labelPhones = new Set(match?.labels.phones ?? [])
  }
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  async function loadChatState (): Promise<void> {
    const state = await request<{ archived: string[], unread: string[] }>('workspace-feature', 'POST', {
      op: 'chatState'
    }).catch(() => undefined)
    if (state !== undefined) {
      archived = new Set(state.archived)
      manuallyUnread = new Set(state.unread)
    }
    const blocks = await request<{ blocked: string[] }>('workspace-feature', 'POST', { op: 'blockState' }).catch(
      () => undefined
    )
    blockedPhones = new Set(blocks?.blocked ?? [])
    const list = await request<{ labels: { enabled: boolean, labels: typeof phoneLabels } }>(
      'workspace-feature',
      'POST',
      { op: 'labels', action: 'status' }
    ).catch(() => undefined)
    phoneLabels = list?.labels.enabled === true ? list.labels.labels : []
    if (!phoneLabels.some((label) => label.id === phoneLabel)) phoneLabel = ''
    engine =
      (await request<{ engine: string }>('workspace-feature', 'POST', { op: 'capabilities' }).catch(() => undefined))
        ?.engine ?? ''
  }

  async function organize (op: string, channel: string): Promise<void> {
    error = false
    try {
      await request('workspace-feature', 'POST', { op, channel, enabled: !archived.has(channel) })
      const doc = channels.find((row) => row._id === channel)
      if (op === 'seen' && doc !== undefined) await InboxNotificationsClientImpl.getClient().forceReadDoc(doc)
      if (op === 'archive' && selected === channel) selected = ''
      await loadChatState()
      menu = ''
    } catch {
      error = true
    }
  }
  let showProfile = false
  let search = ''
  let error = false
  let unlinking = false
  let confirmUnlink = false
  let connectionVersion = 0
  let readVersion = 0
  let listVersion = 0
  let messages: WhatsappMessage[] = []
  let channels: Channel[] = []
  let customers: Contact[] = []
  let companies: Organization[] = []
  let otherConversations: Conversation[] = []
  let otherMessages: SupervisedMessage[] = []

  onMount(() => {
    void refreshConnection()
    void request<{ allowed: boolean }>('supervision')
      .then(async ({ allowed }) => {
        if (allowed) supervisors = await request<typeof supervisors>('supervision/employees')
      })
      .catch(() => {})
    void client
      .domainRequest<boolean>('customer-work' as OperationDomain, { op: 'queueAccess' })
      .then(({ value }) => {
        queueAllowed = value
      })
      .catch(() => {})
    messagesQuery.query(
      whatsapp.class.Message,
      { owner: me.uuid },
      (items) => {
        messages = items
      },
      { sort: { sendOn: SortingOrder.Descending }, projection: { _id: 1, attachedTo: 1, phone: 1, sendOn: 1 } }
    )
    return () => {
      listVersion++
      readVersion++
    }
  })

  async function refreshConnection (): Promise<void> {
    try {
      connection = await getConnection()
      connectionError = false
      if (connection.connected && connection.provider === 'waha') void loadChatState()
    } catch {
      connectionError = true
    } finally {
      connecting = false
    }
  }

  async function unlink (): Promise<void> {
    unlinking = true
    try {
      await disconnect()
      connectionVersion++
      await refreshConnection()
    } catch {
      connectionError = true
    } finally {
      unlinking = false
    }
  }

  function openTab (next: Tab): void {
    tab = next
    if (next === 'chats' || next === 'groups' || next === 'number') void refreshConnection()
  }

  $: latest = new Map(
    messages
      .slice()
      .reverse()
      .map((message) => [message.attachedTo as Ref<Channel>, message])
  )
  $: if (latest.size > 0 || typeof launchChannel === 'string') {
    const ids = [...latest.keys(), ...(typeof launchChannel === 'string' ? [launchChannel as Ref<Channel>] : [])]
    channelsQuery.query(
      contact.class.Channel,
      { provider: contact.channelProvider.Whatsapp, _id: { $in: ids } },
      (items) => {
        channels = items
      }
    )
  }
  $: if (channels.length > 0) {
    customersQuery.query(
      contact.class.Contact,
      { _id: { $in: channels.map((channel) => channel.attachedTo as Ref<Contact>) } },
      (items) => {
        customers = items
      }
    )
  }
  $: names = new Map(customers.map((customer) => [customer._id, formatName(customer.name)]))
  $: ownConversations = channels.flatMap((channel) => {
    const recent = latest.get(channel._id)
    return recent === undefined
      ? []
      : [
          {
            channel: channel._id,
            name: names.get(channel.attachedTo as Ref<Contact>) ?? channel.value,
            phone: channel.value,
            sendOn: recent.sendOn
          }
        ]
  })
  $: unread = $inbox.reduce((counts, item) => {
    if (
      !item.isViewed &&
      !item.archived &&
      'types' in item &&
      Array.isArray(item.types) &&
      item.types.includes(whatsapp.ids.NewMessageNotification)
    ) {
      counts.set(item.objectId, (counts.get(item.objectId) ?? 0) + 1)
    }
    return counts
  }, new Map<string, number>())
  $: visible = (employee ? otherConversations : ownConversations)
    .filter(
      (row) =>
        (employee ||
          (archived.has(row.channel) === archivedOnly &&
            (!phoneLabel || labelPhones.has(row.phone.replace(/[^0-9]/g, ''))))) &&
        (row.name + ' ' + row.phone).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
    )
    .sort((a, b) => (employee ? 0 : (unread.get(b.channel) ?? 0) - (unread.get(a.channel) ?? 0)) || b.sendOn - a.sendOn)
  $: launchChannel = $location.path[2] === 'whatsapp-inbox' ? $location.query?.channel : undefined
  $: if (typeof launchChannel === 'string' && launchChannel !== '') {
    selected = launchChannel
    tab = 'chats'
  }
  $: if ($location.path[2] === 'whatsapp-inbox' && $location.query?.cards === '1') tab = 'cards'
  $: channel = employee ? undefined : channels.find(({ _id }) => _id === selected)
  $: customer = customers.find(({ _id }) => _id === channel?.attachedTo)
  $: void loadCompanies(customer?._id)

  async function loadCompanies (customer: Ref<Contact> | undefined): Promise<void> {
    companies = []
    if (customer === undefined) return
    try {
      const members = await client.findAll(contact.class.Member, { contact: customer })
      if (members.length === 0) return
      const result = await client.findAll(contact.class.Organization, {
        _id: { $in: members.map(({ attachedTo }) => attachedTo as Ref<Organization>) }
      })
      if (selected && channels.find(({ _id }) => _id === selected)?.attachedTo === customer) companies = result
    } catch {}
  }

  async function selectEmployee (): Promise<void> {
    const version = ++listVersion
    readVersion++
    selected = ''
    showProfile = false
    otherMessages = []
    otherConversations = []
    error = false
    if (!employee) return
    try {
      const result = await request<Conversation[]>(
        'supervision/messages?' + new URLSearchParams({ employee }).toString()
      )
      if (version === listVersion) otherConversations = result
    } catch {
      if (version === listVersion) error = true
    }
  }

  async function read (channel: string): Promise<void> {
    const version = ++readVersion
    selected = channel
    showProfile = false
    otherMessages = []
    error = false
    if (!employee) {
      manuallyUnread.delete(channel)
      manuallyUnread = new Set(manuallyUnread)
      return
    }
    try {
      const result = await request<SupervisedMessage[]>(
        'supervision/messages?' + new URLSearchParams({ employee, channel }).toString()
      )
      if (version === readVersion) otherMessages = result
    } catch {
      if (version === readVersion) error = true
    }
  }

  const queue = 'departments:component:CustomerReplyQueue' as AnyComponent
  const actions = 'departments:component:CustomerActions' as AnyComponent
  const calls = 'departments:component:WhatsAppCalls' as AnyComponent
</script>

<WahaControls>
  <WorkSurface>
    <div class="workspace work-page" class:chat-page={tab === 'chats'}>
      <h1><Label label={s.Whatsapp} /></h1>
      <nav class="work-surface-tabs">
        <button
          class="work-surface-button"
          aria-pressed={tab === 'chats'}
          on:click={() => {
            openTab('chats')
          }}><Label label={s.WorkspaceChats} /></button
        >
        <button
          class="work-surface-button"
          aria-pressed={tab === 'groups'}
          on:click={() => {
            openTab('groups')
          }}><Label label={s.AuraplexGroups} /></button
        >
        {#if queueAllowed}<button
            class="work-surface-button"
            aria-pressed={tab === 'unassigned'}
            on:click={() => {
              openTab('unassigned')
            }}><Label label={s.WorkspaceUnassigned} /></button
          >{/if}
        <button
          class="work-surface-button"
          aria-pressed={tab === 'calls'}
          on:click={() => {
            openTab('calls')
          }}><Label label={s.WorkspaceCalls} /></button
        >
        <button
          class="work-surface-button"
          aria-pressed={tab === 'number'}
          on:click={() => {
            openTab('number')
          }}><Label label={s.WorkspaceMyNumber} /></button
        >
        {#if me.role === AccountRole.Owner}<button
            class="work-surface-button"
            aria-pressed={tab === 'connections'}
            on:click={() => {
              openTab('connections')
            }}><Label label={s.Connections} /></button
          >{/if}
        <button
          class="work-surface-button"
          aria-pressed={tab === 'cards'}
          on:click={() => {
            openTab('cards')
          }}>{L('名片查号码', 'Check cards')}</button
        >
      </nav>

      {#if tab === 'cards'}
        <WahaCardBatch initialCard={String($location.query?.card ?? '')} />
      {:else if tab === 'chats' || tab === 'groups'}
        {#if tab === 'chats' && supervisors.length > 0}
          <select class="waha-field" bind:value={employee} on:change={selectEmployee}>
            <option value=""><Label label={s.WorkspaceMyNumber} /></option>
            {#each supervisors as person (person.id)}
              {#if person.id !== me.uuid}<option value={person.id}>{formatName(person.name)}</option>{/if}
            {/each}
          </select>
        {/if}
        {#if connecting}
          <p role="status"><Label label={s.WorkspaceLoading} /></p>
        {:else if connectionError && !employee}
          <p role="alert"><Label label={s.Unavailable} /></p>
        {:else if !connection?.connected && (tab === 'groups' || !employee)}
          <p><Label label={s.WorkspaceBindHint} /></p>
          <button
            class="work-surface-button work-surface-primary bind-number"
            on:click={() => {
              openTab('number')
            }}><Label label={s.WorkspaceMyNumber} /></button
          >
        {:else if tab === 'groups'}
          <Groups standalone />
        {:else}
          {#if error}<p role="alert"><Label label={s.Failed} /></p>{/if}
          <div
            class="chat-layout"
            class:has-profile={!!(customer && channel)}
            class:has-selection={!!selected}
            class:profile-open={!!(showProfile && customer && channel)}
          >
            <aside class="work-surface-card conversations">
              <label
                ><Label label={s.WorkspaceSearch} /><input
                  class="waha-field"
                  type="search"
                  bind:value={search}
                /></label
              >
              {#if !employee && connection?.provider === 'waha'}
                <button
                  class="work-surface-button"
                  aria-pressed={archivedOnly}
                  on:click={() => {
                    archivedOnly = !archivedOnly
                    selected = ''
                  }}
                >
                  {archivedOnly ? L('返回对话', 'Back to chats') : L('已归档', 'Archived')}
                </button>
              {/if}
              {#if !employee && phoneLabels.length > 0}<label
                  >{L('按手机标签筛选', 'Filter by phone label')}
                  <select class="waha-field" bind:value={phoneLabel} on:change={() => filterPhoneLabel(phoneLabel)}>
                    <option value="">{L('全部', 'All')}</option>
                    {#each phoneLabels as label (label.id)}<option value={label.id}>{label.name}</option>{/each}
                  </select>
                </label>{/if}
              {#each visible as row (row.channel)}
                <div class="conversation-row">
                  <button
                    class="work-surface-button"
                    aria-pressed={selected === row.channel}
                    on:click={() => read(row.channel)}
                  >
                    {#if blockedPhones.has(row.phone.replace(/[^0-9]/g, ''))}<span class="work-surface-tag"
                        >{L('已拉黑', 'Blocked')}</span
                      >{/if}
                    {#if !employee && connection?.provider === 'waha'}<WahaAvatar
                        channel={row.channel}
                        name={row.name}
                      />{/if}
                    <span>{row.name}</span>
                    {#if !employee && (unread.get(row.channel) || manuallyUnread.has(row.channel))}<strong
                        class="unread">{unread.get(row.channel) || '•'}</strong
                      >{/if}
                  </button>
                  {#if !employee && connection?.provider === 'waha'}
                    <button
                      class="work-surface-button"
                      aria-label={L('整理对话', 'Organize chat')}
                      aria-expanded={menu === row.channel}
                      on:click={() => {
                        menu = menu === row.channel ? '' : row.channel
                      }}>⋯</button
                    >
                    {#if menu === row.channel}
                      <div class="organize">
                        <button class="work-surface-button" on:click={() => organize('seen', row.channel)}
                          >{L('标为已读', 'Mark read')}</button
                        >
                        <button class="work-surface-button" on:click={() => organize('unread', row.channel)}
                          >{L('标为未读', 'Mark unread')}</button
                        >
                        <span
                          title={engine === 'GOWS'
                            ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')
                            : undefined}
                        >
                          <button
                            class="work-surface-button"
                            disabled={engine === '' || engine === 'GOWS'}
                            on:click={() => organize('archive', row.channel)}
                          >
                            {archived.has(row.channel) ? L('取消归档', 'Unarchive') : L('归档', 'Archive')}
                          </button>
                        </span>
                      </div>
                    {/if}
                  {/if}
                </div>
              {:else}
                <p><Label label={s.NoMessages} /></p>
              {/each}
            </aside>
            <main class="work-surface-card thread">
              <div class="compact-actions">
                <button
                  class="work-surface-button"
                  on:click={() => {
                    selected = ''
                    showProfile = false
                    readVersion++
                  }}
                >
                  {$languageStore === 'zh' ? '返回会话' : 'Back to chats'}
                </button>
                {#if customer && channel}
                  <button
                    class="work-surface-button"
                    on:click={() => {
                      showProfile = true
                    }}
                  >
                    {$languageStore === 'zh' ? '客户资料' : 'Customer details'}
                  </button>
                {/if}
              </div>
              {#if channel}
                {#key channel._id}<Chat {channel} embedded />{/key}
              {:else if employee && selected}
                {#each otherMessages as message (message.id)}
                  <article>
                    <p>{message.content}</p>
                    {#if message.mediaId}
                      <WahaAttachment
                        mediaId={message.mediaId}
                        scope={{ employee, channel: selected }}
                        deferred={message.mediaDeferred ?? false}
                      />
                    {/if}
                    <time>{new Date(message.sendOn).toLocaleString()}</time>
                  </article>
                {/each}
              {:else}
                <p><Label label={s.WorkspaceChoose} /></p>
              {/if}
            </main>
            {#if customer && channel}
              <aside class="work-surface-card profile">
                <div class="compact-actions">
                  <button
                    class="work-surface-button"
                    on:click={() => {
                      showProfile = false
                    }}
                  >
                    {$languageStore === 'zh' ? '返回对话' : 'Back to conversation'}
                  </button>
                </div>
                <h2>{formatName(customer.name)}</h2>
                {#if connection?.provider === 'waha'}{#key channel._id}
                    <WahaContact channel={channel._id} name={formatName(customer.name)} {engine} />
                    <WahaBlocks
                      channel={channel._id}
                      phone={channel.value}
                      on:changed={(event) => {
                        blockedPhones = new Set(event.detail)
                      }}
                    />
                  {/key}{/if}
                {#if connection?.provider === 'waha'}{#key channel._id}<WahaLabels channel={channel._id} />{/key}{/if}
                <p><Label label={s.WorkspaceCompany} /> · {companies.map(({ name }) => name).join(', ') || '—'}</p>
                {#key customer._id}
                  <Component is={actions} props={{ customer: customer._id, phone: channel.value, summary: true }} />
                {/key}
              </aside>
            {/if}
          </div>
        {/if}
      {:else if tab === 'number'}
        <AutomaticReplySettings />
        {#if connection?.connected && connection.provider === 'waha'}<WahaQuota /><WahaProfile /><WahaBlocks
            on:changed={(event) => {
              blockedPhones = new Set(event.detail)
            }}
          /><WahaLabels />{/if}
        {#key connectionVersion}<Connect standalone on:close={refreshConnection} />{/key}
        {#if connection?.connected || connection?.phoneNumberId || connection?.status === 'SCAN_QR_CODE'}
          {#if confirmUnlink}
            <p><Label label={s.WorkspaceConfirmUnlink} /></p>
            <button
              class="work-surface-button"
              disabled={unlinking}
              on:click={async () => {
                await unlink()
                confirmUnlink = false
              }}><Label label={s.WorkspaceUnlink} /></button
            >
            <button
              class="work-surface-button"
              disabled={unlinking}
              on:click={() => {
                confirmUnlink = false
              }}><Label label={s.Cancel} /></button
            >
          {:else}
            <button
              class="work-surface-button"
              on:click={() => {
                confirmUnlink = true
              }}><Label label={s.WorkspaceUnlink} /></button
            >
          {/if}
        {/if}
        {#if connectionError}<p role="alert"><Label label={s.Unavailable} /></p>{/if}
      {:else if tab === 'connections' && me.role === AccountRole.Owner}
        <Connections />
      {:else if tab === 'unassigned' && queueAllowed}
        <label><input type="checkbox" bind:checked={allSources} /> <Label label={s.WorkspaceAllSources} /></label>
        <Component is={queue} props={{ showEmpty: true, source: allSources ? undefined : 'whatsapp' }} />
      {:else if tab === 'calls'}
        <Component is={calls} />
      {/if}
    </div>
  </WorkSurface>
</WahaControls>

<style>
  .workspace {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 0.55rem;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: var(--theme-card-padding);
    overflow: auto;
  }
  .chat-page:has(.chat-layout) {
    overflow: hidden;
  }
  .workspace > :not(.chat-layout) {
    flex-shrink: 0;
  }
  .workspace > select {
    align-self: flex-start;
    min-height: var(--theme-row-control-height);
    max-width: 100%;
  }
  .bind-number {
    align-self: flex-start;
    max-width: 100%;
    white-space: normal;
  }
  .workspace h1 {
    font-size: var(--theme-title-size);
  }
  nav {
    margin-bottom: 0.75rem;
  }
  .chat-layout {
    display: grid;
    flex: 1;
    min-width: 0;
    min-height: 0;
    width: 100%;
    grid-template: minmax(0, 1fr) / 15rem minmax(0, 1fr);
    gap: 0.65rem;
  }
  .chat-layout.has-profile {
    grid-template-columns: 15rem minmax(0, 1fr) 16rem;
  }
  .conversations,
  .thread,
  .profile {
    min-width: 0;
    min-height: 0;
    padding: var(--theme-card-padding);
    overflow: auto;
  }
  .thread {
    display: flex;
    flex-direction: column;
  }
  .conversations button[aria-pressed='true'] {
    background: var(--theme-active-surface);
    color: var(--theme-accent);
  }
  .compact-actions {
    display: none;
  }
  .conversations {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .conversations button {
    display: flex;
    justify-content: space-between;
    text-align: start;
  }
  .conversation-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.25rem;
  }
  .conversation-row > button:first-child {
    align-items: center;
    justify-content: flex-start;
    gap: 0.4rem;
  }
  .organize {
    display: flex;
    flex-wrap: wrap;
    grid-column: 1 / -1;
    gap: 0.25rem;
  }
  .conversations span {
    overflow-wrap: anywhere;
  }
  /* Blocked tag stays on one line and does not squeeze the name into two lines. */
  .conversation-row .work-surface-tag {
    flex-shrink: 0;
    white-space: nowrap;
  }
  .conversation-row > button:first-child > span:not(.work-surface-tag) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .conversations input {
    width: 100%;
  }
  .unread,
  [role='alert'] {
    color: var(--theme-error-color);
  }
  button[aria-pressed='true'] {
    color: var(--theme-link-color);
  }
  input,
  select {
    color: var(--theme-caption-color);
    background: var(--theme-button-default);
  }
  time {
    color: var(--theme-content-color);
  }
  article {
    border-bottom: 1px solid var(--theme-divider-color);
    padding-bottom: 0.5rem;
  }
  @media (max-width: 1024px) {
    .chat-layout,
    .chat-layout.has-profile {
      grid-template-columns: minmax(0, 1fr);
    }
    .chat-layout:not(.has-selection) .thread,
    .chat-layout.has-selection .conversations,
    .chat-layout:not(.profile-open) .profile,
    .chat-layout.profile-open .thread {
      display: none;
    }
    .compact-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      margin-bottom: 0.55rem;
    }
  }
</style>
