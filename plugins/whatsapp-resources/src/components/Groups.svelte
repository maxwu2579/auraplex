<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import WahaLinkPreview from './WahaLinkPreview.svelte'
  import { firstLink, type LinkDraft } from '../linkDraft'
  import { ConnectionError as FeatureConnectionError, request, sendWahaAttachment } from '../api'
  import WahaControls from './WahaControls.svelte'
  import whatsapp, { type WhatsappMessageDisplay } from '@hcengineering/whatsapp'
  import { onMount, tick } from 'svelte'
  import { IconAttachment, Label, WorkSurface, languageStore } from '@hcengineering/ui'
  import WahaInvite from './WahaInvite.svelte'
  import WahaGroupManagement from './WahaGroupManagement.svelte'
  import WahaMessageDetails from './WahaMessageDetails.svelte'
  import WahaMessageTrigger from './WahaMessageTrigger.svelte'
  import { newestPin, quotePreview, revokedPlaceholder, type MessageDraft } from '../messageActions'
  import WahaSendMenu from './WahaSendMenu.svelte'
  import WahaAttachment from './WahaAttachment.svelte'
  import VoiceInput from './VoiceInput.svelte'

  export let supervisor = false
  export let standalone = false
  // Auraplex: opened from a settings card, so the list shows at once without the toggle button.
  export let expanded = false
  let employees: Array<{ id: string, name: string }> = []
  let groups: Array<{ id: string, name: string }> = []
  let messages: Array<
  WhatsappMessageDisplay & {
    id: string
    timestamp: number
    fromMe: boolean
    sender: string
    body: string
    hasMedia: boolean
  }
  > = []
  let group = ''
  let employee = ''
  let open = standalone || expanded
  let engine = ''
  let now = Date.now()
  onMount(() => {
    const timer = setInterval(() => {
      now = Date.now()
    }, 30_000)
    if (open) void loadGroups()
    void request<{ engine: string }>('workspace-feature', 'POST', { op: 'capabilities' })
      .then((value) => {
        engine = value.engine
      })
      .catch(() => {})
    return () => {
      clearInterval(timer)
    }
  })
  let busy = false
  let error = false
  let messageVersion = 0
  let text = ''
  let linkEnabled = false
  let linkUnsupported = false
  let lastLinkUrl = ''
  let linkPreview: LinkDraft | undefined
  $: linkUrl = firstLink(text)
  $: if (lastLinkUrl !== linkUrl) {
    lastLinkUrl = linkUrl
    linkPreview = undefined
    linkEnabled = false
  }
  $: linkReady = !linkEnabled || (linkPreview?.url === linkUrl && linkPreview.title.trim() !== '')

  let editingPrevious = ''
  let activeMessage: MessageDraft | undefined
  let composerInput: HTMLTextAreaElement
  let fileInput: HTMLInputElement

  async function compose (value: MessageDraft): Promise<void> {
    cancelCompose()
    linkEnabled = false
    linkPreview = undefined
    if (value.action === 'edit') {
      editingPrevious = text
      text = value.text
    }
    activeMessage = value
    await tick()
    composerInput?.focus()
  }

  function cancelCompose (): void {
    if (activeMessage?.action === 'edit') text = editingPrevious
    activeMessage = undefined
    editingPrevious = ''
  }
  const s = whatsapp.string
  const scope = (): { employee?: string } => (employee === '' ? {} : { employee })
  let groupVersion = 0
  async function loadGroups (reset = true): Promise<void> {
    const version = ++groupVersion
    if (reset) {
      cancelCompose()
      messageVersion++
      groups = []
      messages = []
      group = ''
    }
    error = false
    try {
      if (supervisor && employees.length === 0) employees = await request<typeof employees>('supervision/employees')
      const result = await request<{ groups: typeof groups }>('groups', 'POST', scope())
      if (version !== groupVersion) return
      groups = result.groups
      if (group !== '' && !groups.some((item) => item.id === group)) {
        cancelCompose()
        messageVersion++
        messages = []
        group = ''
      }
    } catch {
      if (version === groupVersion) error = true
    }
  }
  async function loadMessages (): Promise<void> {
    const target = group
    const version = ++messageVersion
    if (group === '') return
    if (employee === '' && standalone) void request('workspace-feature', 'POST', { op: 'seen', group }).catch(() => {})
    try {
      const result = await request<{ messages: typeof messages }>('groups', 'POST', { group: target, ...scope() })
      if (version === messageVersion && group === target) messages = result.messages
    } catch {
      error = true
    }
  }
  async function send (file?: File): Promise<void> {
    if (busy || group === '' || employee !== '') return
    busy = true
    error = false
    const target = group
    try {
      if (linkEnabled && activeMessage === undefined) {
        if (!linkReady || linkPreview === undefined || file !== undefined) return
        try {
          await request('workspace-feature', 'POST', {
            ...{ group: target },
            op: 'customPreview',
            text,
            ...linkPreview
          })
          text = ''
          linkEnabled = false
          linkPreview = undefined
          await loadMessages()
        } catch (err) {
          if (!(err instanceof FeatureConnectionError) || err.code !== 'Unsupported') throw err
          linkUnsupported = true
          linkEnabled = false
        }
        return
      }
      if (activeMessage !== undefined) {
        if (file !== undefined || !text.trim()) return
        const { id, action } = activeMessage
        await request('workspace-feature', 'POST', { op: action, group: target, id, text })
        if (group === target) {
          if (action === 'reply') text = ''
          cancelCompose()
          await loadMessages()
        }
        return
      }
      if (file !== undefined) await sendWahaAttachment(target, file, text)
      else {
        if (text.trim() === '') return
        await request('groups', 'POST', { group: target, text })
      }
      if (group === target) {
        text = ''
        await loadMessages()
      }
    } catch {
      error = true
    } finally {
      busy = false
    }
  }
  $: pinned = newestPin(messages, now)
</script>

<WorkSurface>
  <WahaControls>
    <section class="groups">
      {#if !standalone && !expanded}<button
          class="work-surface-button"
          aria-expanded={open}
          on:click={() => {
            open = !open
            if (open) void loadGroups()
          }}><Label label={s.AuraplexGroups} /></button
        >{/if}
      {#if open}
        {#if employees.length > 0}
          <select class="waha-field" bind:value={employee} on:change={() => loadGroups()}>
            <option value=""><Label label={s.AuraplexMyGroups} /></option>
            {#each employees as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
          </select>
        {/if}
        <select
          class="waha-field"
          bind:value={group}
          on:change={() => {
            cancelCompose()
            messages = []
            void loadMessages()
          }}
        >
          <option value=""><Label label={s.AuraplexChooseGroup} /></option>
          {#each groups as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
        </select>
        {#if standalone && employee === ''}
          <WahaInvite
            {engine}
            on:joined={async (event) => {
              await loadGroups(false)
              if (event.detail !== undefined && employee === '' && groups.some((item) => item.id === event.detail)) {
                cancelCompose()
                group = event.detail
                messages = []
                await loadMessages()
              }
            }}
          />
        {/if}
        {#if standalone && employee === ''}<WahaGroupManagement
            {group}
            on:listChanged={() => loadGroups(false)}
            on:renamed={(event) => {
              const { id, name } = event.detail
              groups = groups.map((item) => (item.id === id ? { id, name } : item))
            }}
          />{/if}
        <button class="work-surface-button" on:click={loadMessages}><Label label={s.AuraplexRefreshGroup} /></button>
        {#if error}<p role="alert"><Label label={s.Failed} /></p>{/if}
        {#if pinned}
          <div class="pinned">
            <strong>{$languageStore === 'zh' ? '置顶消息' : 'Pinned message'}</strong>
            <span>{quotePreview(pinned.body) || '📎'}</span>
          </div>
        {/if}
        <ol>
          {#each messages as message (message.id)}
            <li>
              <strong>{message.sender || '—'}</strong> · {new Date(
                message.timestamp * 1000
              ).toLocaleString()}<WahaMessageDetails {message} show="quote" />
              <p>
                {message.revoked || message.body === revokedPlaceholder
                  ? $languageStore === 'zh'
                    ? '消息已撤回'
                    : 'Message revoked'
                  : message.body}
              </p>
              {#if message.hasMedia && !message.revoked}<WahaAttachment
                  sticker={message.sticker ?? false}
                  mediaId={message.id}
                  scope={{ group, ...scope() }}
                  deferred
                />{/if}
              {#if standalone && employee === ''}<WahaMessageTrigger
                  scope={{ group }}
                  id={message.id}
                  content={message.body}
                  outgoing={message.fromMe}
                  sentOn={message.timestamp * 1000}
                  poll={message.poll}
                  revoked={message.revoked}
                  {engine}
                  on:compose={(event) => compose(event.detail)}
                  on:applied={loadMessages}
                />{/if}
              <WahaMessageDetails {message} show="badges" />
            </li>
          {/each}
        </ol>
        {#if group && employee === ''}
          <form on:submit|preventDefault={() => send()}>
            {#if activeMessage}
              <div class="compose-context">
                <span
                  >{activeMessage.action === 'edit'
                    ? $languageStore === 'zh'
                      ? '编辑消息'
                      : 'Edit message'
                    : ($languageStore === 'zh' ? '回复' : 'Reply') + ' · ' + quotePreview(activeMessage.text)}</span
                >
                <button
                  class="work-surface-button waha-icon"
                  type="button"
                  disabled={busy}
                  aria-label={$languageStore === 'zh' ? '取消' : 'Cancel'}
                  on:click={cancelCompose}>×</button
                >
              </div>
            {/if}
            <label for="waha-group-composer"><Label label={s.Reply} /></label>
            {#if standalone && linkUrl && activeMessage === undefined}
              {#key linkUrl}
                <WahaLinkPreview
                  url={linkUrl}
                  {engine}
                  bind:preview={linkPreview}
                  bind:enabled={linkEnabled}
                  bind:unsupported={linkUnsupported}
                />
              {/key}
            {/if}
            <div class="compose-row">
              {#if activeMessage === undefined}
                <input
                  type="file"
                  hidden
                  bind:this={fileInput}
                  on:change={(event) => {
                    const file = event.currentTarget.files?.[0]
                    event.currentTarget.value = ''
                    if (file !== undefined) void send(file)
                  }}
                />
                <button
                  type="button"
                  class="work-surface-button waha-icon"
                  disabled={busy}
                  on:click={() => {
                    fileInput?.click()
                  }}
                >
                  <IconAttachment size="small" /><span class="waha-sr-only"><Label label={s.AddWahaAttachment} /></span>
                </button>
                <VoiceInput disabled={busy} on:file={(event) => send(event.detail)} />
              {/if}
              <textarea
                id="waha-group-composer"
                class="waha-field"
                bind:this={composerInput}
                bind:value={text}
                maxlength="4096"
                disabled={busy}
              />
            </div>
            <div class="group-compose-actions">
              {#if standalone && activeMessage === undefined}<WahaSendMenu
                  scope={{ group }}
                  {engine}
                  on:applied={loadMessages}
                />{/if}
              <button class="work-surface-button work-surface-primary" disabled={busy || !linkReady || !text.trim()}
                ><Label label={activeMessage?.action === 'edit' ? s.Save : s.Send} /></button
              >
            </div>
          </form>
        {/if}
      {/if}
    </section>
  </WahaControls>
</WorkSurface>

<style>
  .groups {
    padding: 0.6rem 1.4rem;
    color: var(--theme-caption-color);
  }
  ol {
    max-height: 24rem;
    overflow: auto;
  }
  form,
  label {
    display: grid;
    gap: 0.4rem;
  }
  .compose-row {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }
  .compose-row textarea {
    flex: 1;
    min-width: 0;
    resize: vertical;
  }
  .groups > select {
    margin-inline-end: 0.35rem;
  }
  .group-compose-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: end;
    gap: 0.5rem;
  }
  .compose-context {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.55rem;
    background: var(--theme-active-surface);
    border-radius: var(--theme-card-radius);
    color: var(--theme-text);
  }
  .compose-context span {
    overflow-wrap: anywhere;
  }
  .pinned {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-shrink: 0;
    padding: 0.5rem 0.75rem;
    background: var(--theme-active-surface);
    border-radius: var(--theme-card-radius);
    color: var(--theme-text);
  }
  .pinned strong {
    flex: none;
  }
  .pinned span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
</style>
