<!--
//
// Copyright © 2026 Auraplex
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
//
// See the License for the specific language governing permissions and
// limitations under the License.
//

-->
<script lang="ts">
  import WahaLinkPreview from './WahaLinkPreview.svelte'
  import { firstLink, type LinkDraft } from '../linkDraft'
  import { ConnectionError as FeatureConnectionError, request } from '../api'
  import WahaQuota from './WahaQuota.svelte'
  import WahaControls from './WahaControls.svelte'
  import { WorkSurface, Button, Dialog, IconAttachment, Label, Scroller, languageStore } from '@hcengineering/ui'
  import contact, { type Channel } from '@hcengineering/contact'
  import { SortingOrder, generateId, getCurrentAccount } from '@hcengineering/core'
  import { createQuery, getClient } from '@hcengineering/presentation'
  import { InboxNotificationsClientImpl } from '@hcengineering/notification-resources'
  import { createEventDispatcher, onMount, tick } from 'svelte'
  import whatsapp, {
    REPLY_WINDOW_MS,
    isReplyWindowOpen,
    isValidTemplateParameter,
    lastIncomingAt,
    renderTemplate,
    type WhatsappMessage,
    type WhatsappTemplate
  } from '@hcengineering/whatsapp'

  import WahaMessageDetails from './WahaMessageDetails.svelte'
  import WahaMessageTrigger from './WahaMessageTrigger.svelte'
  import { newestPin, quotePreview, revokedPlaceholder, type MessageDraft } from '../messageActions'
  import WahaSendMenu from './WahaSendMenu.svelte'
  import EmbeddedThread from './EmbeddedThread.svelte'
  import VoiceInput from './VoiceInput.svelte'
  import WahaAttachment from './WahaAttachment.svelte'
  import { sendWahaAttachment, getConnection, getTemplates, ConnectionError, type ConnectionState } from '../api'
  import type { IntlString } from '@hcengineering/platform'

  export let channel: Channel
  export let embedded = false
  let messages: WhatsappMessage[] = []
  let loaded = false
  let engine = ''
  let presence = ''
  let knownPolls: string[] = []
  onMount(() => {
    if (!embedded) return
    let active = true
    const invoke = async (op: string, subscribe = false): Promise<void> => {
      const result = await request<{ engine?: string, presence?: string, polls?: string[] }>(
        'workspace-feature',
        'POST',
        { op, channel: channel._id, subscribe }
      ).catch(() => undefined)
      if (active && op === 'capabilities') {
        engine = result?.engine ?? ''
        knownPolls = result?.polls ?? []
      }
      if (active && op === 'presence') presence = result?.presence ?? ''
    }
    void invoke('capabilities')
    void invoke('seen')
    void invoke('presence', true)
    const timer = setInterval(() => {
      void invoke('presence')
    }, 7000)
    return () => {
      active = false
      clearInterval(timer)
    }
  })
  let now = Date.now()
  let templates: WhatsappTemplate[] | undefined
  let templatesError: IntlString | undefined
  let loadingTemplates = false
  let templateKey = ''
  let parameters: string[] = []
  let draft = ''
  let linkEnabled = false
  let linkUnsupported = false
  let lastLinkUrl = ''
  let linkPreview: LinkDraft | undefined
  $: linkUrl = firstLink(draft)
  $: if (lastLinkUrl !== linkUrl) {
    lastLinkUrl = linkUrl
    linkPreview = undefined
    linkEnabled = false
  }
  $: linkReady = !linkEnabled || (linkPreview?.url === linkUrl && linkPreview.title.trim() !== '')

  let quotaBlocked = false
  let editingPrevious = ''
  let activeMessage: MessageDraft | undefined
  let composerInput: HTMLTextAreaElement

  async function compose (value: MessageDraft): Promise<void> {
    cancelCompose()
    linkEnabled = false
    linkPreview = undefined
    if (value.action === 'edit') {
      editingPrevious = draft
      draft = value.text
    }
    activeMessage = value
    await tick()
    composerInput?.focus()
  }

  function cancelCompose (): void {
    if (activeMessage?.action === 'edit') draft = editingPrevious
    activeMessage = undefined
    editingPrevious = ''
  }
  let busy = false
  let attachmentError = false
  let attachmentTooLarge = false
  let fileInput: HTMLInputElement
  let connection: ConnectionState | undefined
  let error: IntlString | undefined
  const client = getClient()
  const owner = getCurrentAccount().uuid
  const statusLabels = {
    pending: whatsapp.string.Pending,
    sending: whatsapp.string.Sending,
    sent: whatsapp.string.Sent,
    delivered: whatsapp.string.Delivered,
    read: whatsapp.string.Read,
    failed: whatsapp.string.SendFailed,
    received: whatsapp.string.Incoming
  }
  onMount(() => {
    // Re-check the 24 hour window while the chat stays open.
    const timer = setInterval(() => {
      now = Date.now()
    }, 30000)
    void getConnection()
      .then((value) => {
        connection = value
      })
      .catch((err) => {
        error = err instanceof ConnectionError ? err.label : whatsapp.string.Unavailable
      })
    return () => {
      clearInterval(timer)
    }
  })

  const keyOf = (t: WhatsappTemplate): string => t.name + '|' + t.language

  $: lastIncoming = lastIncomingAt(messages)
  $: windowOpen =
    connection?.provider === 'waha' ||
    isReplyWindowOpen(lastIncoming, now, connection?.replyWindowMs ?? REPLY_WINDOW_MS)
  $: selected = templates?.find((t) => keyOf(t) === templateKey)
  $: if (selected !== undefined && parameters.length !== selected.parameterCount) {
    parameters = Array.from({ length: selected.parameterCount }, (_, i) => parameters[i] ?? '')
  }
  $: preview = selected !== undefined ? renderTemplate(selected.body, parameters) : ''
  $: templateReady = selected !== undefined && parameters.every((value) => isValidTemplateParameter(value))
  $: if (
    loaded &&
    !windowOpen &&
    connection?.connected === true &&
    templates === undefined &&
    !loadingTemplates &&
    templatesError === undefined
  ) {
    void loadTemplates()
  }

  async function loadTemplates (): Promise<void> {
    loadingTemplates = true
    try {
      templates = await getTemplates()
      if (templates.length > 0 && templateKey === '') templateKey = keyOf(templates[0])
    } catch (err) {
      templatesError = err instanceof ConnectionError ? err.label : whatsapp.string.TemplatesFailed
    } finally {
      loadingTemplates = false
    }
  }

  function retryTemplates (): void {
    templatesError = undefined
    templates = undefined
  }

  // Auraplex: both the picker and drag/drop use the authenticated binary attachment endpoint.
  async function upload (file?: File): Promise<void> {
    if (
      file === undefined ||
      busy ||
      quotaBlocked ||
      linkEnabled ||
      activeMessage !== undefined ||
      connection?.provider !== 'waha' ||
      !connection.connected
    ) {
      return
    }
    attachmentError = false
    attachmentTooLarge = file.size > (connection.mediaLimitMb ?? 20) * 1024 * 1024
    if (attachmentTooLarge) return
    busy = true
    try {
      await sendWahaAttachment(channel._id, file, draft)
      draft = ''
    } catch {
      attachmentError = true
    } finally {
      busy = false
      if (fileInput !== undefined) fileInput.value = ''
    }
  }

  async function send (): Promise<void> {
    if (busy || (quotaBlocked && activeMessage?.action !== 'edit')) return
    // Outside the 24 hour window Meta only accepts approved templates.
    const template = windowOpen ? undefined : selected
    if (template === undefined) {
      if (!windowOpen || draft.trim() === '' || draft.length > 4096) return
    } else if (!templateReady) {
      error = whatsapp.string.InvalidTemplateParameter
      return
    }
    busy = true
    error = undefined
    const values = parameters.map((value) => value.trim())
    const text = template !== undefined ? renderTemplate(template.body, values) : draft
    const target = channel
    try {
      if (linkEnabled && activeMessage === undefined) {
        if (!linkReady || linkPreview === undefined) return
        try {
          await request('workspace-feature', 'POST', {
            ...{ channel: target._id },
            op: 'customPreview',
            text,
            ...linkPreview
          })
          draft = ''
          linkEnabled = false
          linkPreview = undefined
        } catch (err) {
          if (!(err instanceof FeatureConnectionError) || err.code !== 'Unsupported') throw err
          linkUnsupported = true
          linkEnabled = false
        }
        return
      }
      if (activeMessage !== undefined && connection?.provider === 'waha') {
        const { id, action } = activeMessage
        await request('workspace-feature', 'POST', { op: action, channel: target._id, id, text })
        if (channel._id === target._id) {
          if (action === 'reply') draft = ''
          cancelCompose()
        }
        return
      }
      connection = await getConnection()
      if (!connection.connected || connection.phoneNumberId === undefined) {
        error = whatsapp.string.ConnectionRequired
        return
      }
      const employee = await client.findOne(contact.mixin.Employee, { personUuid: owner, active: true })
      const space =
        employee === undefined ? undefined : await client.findOne(contact.class.PersonSpace, { person: employee._id })
      if (space === undefined || !space.private || !space.members.includes(owner)) {
        throw new Error('Missing private space')
      }
      const id = generateId<WhatsappMessage>()
      const ops = client.apply('whatsapp-outgoing')
      ops.notMatch(whatsapp.class.Message, { _id: id })
      await ops.addCollection(
        whatsapp.class.Message,
        space._id,
        target._id,
        target._class,
        'items',
        {
          owner,
          content: text,
          direction: 'outgoing',
          status: 'pending',
          phone: target.value.replace(/[^0-9]/g, ''),
          phoneNumberId: connection.phoneNumberId,
          sendOn: Date.now(),
          ...(template !== undefined
            ? { templateName: template.name, templateLanguage: template.language, templateParameters: values }
            : {})
        },
        id
      )
      if (!(await ops.commit()).result) throw new Error('Message was not saved')
      if (template !== undefined) {
        parameters = parameters.map(() => '')
      } else if (channel._id === target._id && draft === text) draft = ''
    } catch {
      error = whatsapp.string.SaveMessageFailed
    } finally {
      busy = false
    }
  }

  const query = createQuery()
  const dispatch = createEventDispatcher()
  const inbox = InboxNotificationsClientImpl.getClient()

  $: query.query(
    whatsapp.class.Message,
    { attachedTo: channel._id, owner },
    (result) => {
      messages = result.slice().reverse()
      loaded = true
      void inbox.forceReadDoc(channel)
    },
    { sort: { sendOn: SortingOrder.Descending }, limit: 500 }
  )
  $: pinned = newestPin(messages, now)
</script>

<WorkSurface>
  <WahaControls>
    <svelte:component
      this={embedded ? EmbeddedThread : Dialog}
      isFullSize
      on:fullsize
      on:close={() => dispatch('close')}
    >
      <svelte:fragment slot="title"
        ><span
          ><Label label={whatsapp.string.Messages} /> · {channel.value}{#if presence}
            · {['typing', 'composing'].includes(presence)
              ? $languageStore === 'zh'
                ? '正在输入…'
                : 'Typing…'
              : $languageStore === 'zh'
                ? '在线'
                : 'Online'}{/if}</span
        ></svelte:fragment
      >
      {#if pinned}
        <div class="pinned">
          <strong>{$languageStore === 'zh' ? '置顶消息' : 'Pinned message'}</strong>
          <span>{quotePreview(pinned.content) || '📎'}</span>
        </div>
      {/if}
      <div class="thread-scroll" class:embedded>
        <Scroller bottomStart autoscroll>
          <div class="messages" class:embedded>
            {#each messages as message (message._id)}
              <article class:outgoing={message.direction === 'outgoing'} class:failed={message.status === 'failed'}>
                {#if connection?.provider !== 'waha' && message.templateName !== undefined}
                  <div class="tag"><Label label={whatsapp.string.Template} /> · {message.templateName}</div>
                {/if}
                {#if message.automatic}<span class="tag"><Label label={whatsapp.string.Automatic} /></span>{/if}
                <WahaMessageDetails {message} show="quote" />
                <p>
                  {message.revoked || message.content === revokedPlaceholder
                    ? $languageStore === 'zh'
                      ? '消息已撤回'
                      : 'Message revoked'
                    : message.content}
                </p>
                {#if message.mediaAvailable && message.wamid && !message.revoked}
                  <WahaAttachment
                    sticker={message.sticker ?? false}
                    mediaId={message.wamid}
                    deferred={message.mediaDeferred ?? false}
                  />
                {/if}
                {#if message.direction === 'outgoing'}
                  <div class="status" class:read={message.status === 'read'} aria-live="polite">
                    {#if message.status === 'sent'}✓{:else if message.status === 'delivered' || message.status === 'read'}✓✓{/if}
                    <Label label={statusLabels[message.status]} />
                  </div>
                  {#if message.errorMessage}
                    <div class="error">
                      {message.errorMessage}{message.errorCode !== undefined && message.errorCode !== ''
                        ? ' (' + message.errorCode + ')'
                        : ''}
                    </div>
                  {/if}
                {/if}
                <time datetime={new Date(message.sendOn).toISOString()}
                  >{new Date(message.sendOn).toLocaleString()}</time
                >
                {#if embedded && connection?.provider === 'waha' && message.wamid}
                  <WahaMessageTrigger
                    scope={{ channel: channel._id }}
                    id={message.wamid}
                    content={message.content}
                    outgoing={message.direction === 'outgoing'}
                    sentOn={message.sendOn}
                    poll={message.poll || knownPolls.includes(message.wamid)}
                    revoked={message.revoked}
                    {engine}
                    on:compose={(event) => compose(event.detail)}
                  />
                {/if}
                <WahaMessageDetails {message} show="badges" />
              </article>
            {:else}
              <p class="empty"><Label label={whatsapp.string.NoMessages} /></p>
            {/each}
          </div>
        </Scroller>
      </div>
      {#if attachmentError}<p class="error" role="alert"><Label label={whatsapp.string.Failed} /></p>{/if}
      <div
        class="composer"
        class:embedded
        on:dragover|preventDefault
        on:drop|preventDefault={(event) => upload(event.dataTransfer?.files[0])}
      >
        {#if connection?.provider === 'waha' && connection.connected}
          <WahaQuota channel={channel._id} bind:blocked={quotaBlocked} />
        {/if}
        {#if attachmentTooLarge}<p class="error" role="alert">
            <Label label={whatsapp.string.WahaLimitError} params={{ limit: connection?.mediaLimitMb ?? 20 }} />
          </p>{/if}
        {#if !loaded}
          <!-- Wait for the messages so the 24 hour check does not flash the wrong mode. -->
        {:else if connection?.connected !== true}{:else if windowOpen}
          <label for="whatsapp-reply"><Label label={whatsapp.string.Reply} /></label>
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
          {#if embedded && connection?.provider === 'waha' && linkUrl && activeMessage === undefined}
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
            {#if connection?.provider === 'waha' && connection.connected && activeMessage === undefined && !quotaBlocked}
              <input
                type="file"
                hidden
                bind:this={fileInput}
                on:change={(event) => upload(event.currentTarget.files?.[0])}
              />
              <button
                type="button"
                class="work-surface-button waha-icon"
                disabled={busy}
                on:click={() => {
                  fileInput?.click()
                }}
              >
                <IconAttachment size="small" /><span class="waha-sr-only"
                  ><Label label={whatsapp.string.AddWahaAttachment} /></span
                >
              </button>
              <VoiceInput disabled={busy} on:file={(event) => upload(event.detail)} />
            {/if}
            <textarea
              class="waha-field"
              id="whatsapp-reply"
              bind:this={composerInput}
              bind:value={draft}
              maxlength={4096}
              rows={3}
              disabled={busy || connection?.connected !== true}
            />
          </div>
        {:else}
          <p class="notice" role="status">
            <Label label={lastIncoming === undefined ? whatsapp.string.NeverWrote : whatsapp.string.WindowClosed} />
          </p>
          {#if connection?.connected === true}
            {#if templatesError !== undefined}
              <p class="error" role="alert"><Label label={templatesError} /></p>
              <Button label={whatsapp.string.ChooseTemplate} kind="regular" on:click={retryTemplates} />
            {:else if templates === undefined}
              <p><Label label={whatsapp.string.LoadingTemplates} /></p>
            {:else if templates.length === 0}
              <p><Label label={whatsapp.string.NoTemplates} /></p>
            {:else}
              <label for="whatsapp-template"><Label label={whatsapp.string.ChooseTemplate} /></label>
              <select class="waha-field" id="whatsapp-template" bind:value={templateKey} disabled={busy}>
                {#each templates as template (keyOf(template))}
                  <option value={keyOf(template)}>{template.name} ({template.language})</option>
                {/each}
              </select>
              {#each parameters as value, i (i)}
                <label for={'whatsapp-param-' + i}>
                  <Label label={whatsapp.string.TemplateParameter} params={{ n: i + 1 }} />
                </label>
                <input
                  class="waha-field"
                  id={'whatsapp-param-' + i}
                  class:invalid={value !== '' && !isValidTemplateParameter(value)}
                  bind:value={parameters[i]}
                  maxlength={1024}
                  disabled={busy}
                />
              {/each}
              {#if selected !== undefined}
                <div class="preview">
                  <span><Label label={whatsapp.string.TemplatePreview} /></span>
                  <p>{preview}</p>
                </div>
              {/if}
            {/if}
          {/if}
        {/if}
        {#if connection !== undefined && !connection.connected}<p>
            <Label label={whatsapp.string.ConnectionRequired} />
          </p>{/if}
        {#if error !== undefined}<p class="error" role="alert"><Label label={error} /></p>{/if}
        {#if connection?.connected === true}
          <div class="actions">
            {#if embedded && connection?.provider === 'waha' && activeMessage === undefined && !quotaBlocked}
              <WahaSendMenu scope={{ channel: channel._id }} {engine} />
            {/if}
            <Button
              label={activeMessage?.action === 'edit' ? whatsapp.string.Save : whatsapp.string.Send}
              kind="primary"
              loading={busy}
              disabled={busy ||
                !linkReady ||
                (quotaBlocked && activeMessage?.action !== 'edit') ||
                !loaded ||
                !connection?.connected ||
                (windowOpen ? draft.trim() === '' || draft.length > 4096 : !templateReady)}
              on:click={send}
            />
          </div>
        {/if}
      </div>
    </svelte:component>
  </WahaControls>
</WorkSurface>

<style>
  .messages {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1.5rem;
    min-width: 20rem;
  }
  article {
    align-self: flex-start;
    max-width: 85%;
    border: 1px solid var(--theme-button-border);
    border-radius: 0.75rem;
    padding: 0.8rem 1rem;
    background: var(--theme-button-default);
  }
  article.outgoing {
    align-self: flex-end;
  }
  article p {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    margin: 0 0 0.5rem;
  }
  time {
    font-size: 0.75rem;
    color: var(--theme-caption-color);
  }
  .empty {
    padding: 2rem;
    color: var(--theme-caption-color);
  }
  .status.read {
    color: var(--theme-link-color);
  }
  .status {
    font-size: 0.8rem;
    margin-bottom: 0.3rem;
  }
  .error {
    color: var(--theme-error-color);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  input.invalid {
    border-color: var(--theme-error-color);
  }
  .failed {
    border-color: var(--theme-error-color);
  }
  textarea {
    width: 100%;
    resize: vertical;
    min-height: 4.5rem;
    margin-top: 0.5rem;
    padding: 0.65rem;
    border: 1px solid var(--theme-button-border);
    border-radius: 0.4rem;
    background: var(--theme-button-default);
    color: var(--theme-content-color);
    font: inherit;
  }
  .compose-row {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }
  .compose-row textarea {
    flex: 1;
    min-width: 0;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-top: 0.5rem;
  }
  .tag {
    font-size: 0.75rem;
    color: var(--theme-caption-color);
    margin-bottom: 0.3rem;
  }
  .notice {
    margin: 0 0 0.5rem;
    color: var(--theme-content-color);
  }
  select,
  input {
    width: 100%;
    margin: 0.4rem 0 0.6rem;
    padding: 0.55rem;
    border: 1px solid var(--theme-button-border);
    border-radius: 0.4rem;
    background: var(--theme-button-default);
    color: var(--theme-content-color);
    font: inherit;
  }
  .preview {
    padding: 0.6rem 0.8rem;
    border-left: 3px solid var(--theme-button-border);
    background: var(--theme-button-default);
    border-radius: 0.3rem;
  }
  .preview p {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    margin: 0.3rem 0 0;
    color: var(--theme-content-color);
  }
  .composer {
    padding: 1rem 1.5rem;
    border-top: 1px solid var(--theme-divider-color);
    color: var(--theme-caption-color);
  }

  .thread-scroll {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .thread-scroll.embedded {
    flex: 1;
    overflow: hidden;
  }
  .messages.embedded {
    min-width: 0;
    padding: var(--theme-card-padding) 0;
  }
  .messages.embedded .outgoing {
    background: var(--theme-active-surface);
  }
  .composer.embedded {
    padding: 0.65rem 0 0;
    max-height: 55%;
    overflow: auto;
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
