<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import contact, { type Channel, type Contact, formatName } from '@hcengineering/contact'
  import { createQuery } from '@hcengineering/presentation'
  import { languageStore } from '@hcengineering/ui'
  import { createEventDispatcher, tick } from 'svelte'
  import { request } from '../api'
  import { confirmAction } from '../confirm'

  export let group = ''
  interface Info {
    admin?: boolean
    subject?: string
    description?: string
    members?: Array<{ id: string, role: string }>
    applicants?: string[]
    messageAdmin?: boolean
    infoAdmin?: boolean
    approval?: boolean
    link?: string
  }
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type
  const dispatch = createEventDispatcher<{ listChanged: void, renamed: { id: string, name: string } }>()
  const channelQuery = createQuery()
  const contactsQuery = createQuery()
  let channels: Channel[] = []
  let contacts: Contact[] = []
  let info: Info = {}
  let name = ''
  let description = ''
  let members: string[] = []
  let invite = ''
  let inviteInput: HTMLInputElement | undefined
  let copyStatus: 'copied' | 'manual' | undefined
  let error = false
  let busy = false
  let create = false
  let version = 0
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: if (create || info.admin) {
    channelQuery.query(
      contact.class.Channel,
      { provider: { $in: [contact.channelProvider.Phone, contact.channelProvider.Whatsapp] } },
      (rows) => {
        channels = rows
      }
    )
  }
  $: if (channels.length > 0) {
    contactsQuery.query(
      contact.class.Contact,
      { _id: { $in: channels.map((row) => row.attachedTo as Contact['_id']) } },
      (rows) => {
        contacts = rows
      }
    )
  }
  $: names = Object.fromEntries(contacts.map((row) => [row._id, formatName(row.name)]))
  $: void inspect(group)

  async function invoke (action: string, args: object = {}, target = group): Promise<Info> {
    return (
      await request<{ group: Info }>('workspace-feature', 'POST', { op: 'manageGroup', action, group: target, ...args })
    ).group
  }
  async function inspect (target: string, reset = true): Promise<void> {
    const current = ++version
    if (reset) {
      info = {}
      invite = ''
      copyStatus = undefined
      error = false
      members = []
    }
    if (!target) return
    try {
      const value = await invoke('inspect', {}, target)
      if (current !== version) return
      info = value
      name = value.subject ?? ''
      description = value.description ?? ''
    } catch {
      if (current === version) error = true
    }
  }
  async function copyInvite (): Promise<void> {
    try {
      if (navigator.clipboard === undefined) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(invite)
      copyStatus = 'copied'
    } catch {
      await tick()
      inviteInput?.focus()
      inviteInput?.select()
      copyStatus = document.execCommand('copy') ? 'copied' : 'manual'
    }
  }

  async function apply (action: string, args: object = {}): Promise<void> {
    if (busy) return
    busy = true
    error = false
    copyStatus = undefined
    const target = group
    try {
      const result = await invoke(action, args, target)
      if (group !== target) return
      if (result.link) {
        invite = result.link
        await copyInvite()
      } else if (action === 'create' || action === 'leave') {
        create = false
        members = []
        dispatch('listChanged')
        if (action === 'create') await inspect(target, false)
      } else {
        members = []
        await inspect(target, false)
        if (action === 'subject' && group === target && info.subject) {
          dispatch('renamed', { id: target, name: info.subject })
        }
      }
    } catch {
      if (group === target) {
        if (['messageAdmin', 'infoAdmin', 'approval'].includes(action)) await inspect(target, false)
        error = true
      }
    } finally {
      busy = false
    }
  }
  function checked (key: string): boolean {
    return key === 'messageAdmin'
      ? info.messageAdmin === true
      : key === 'infoAdmin'
        ? info.infoAdmin === true
        : info.approval === true
  }
  async function photo (file: File | undefined): Promise<void> {
    if (file === undefined) return
    if (file.size > 600000 || !['image/png', 'image/jpeg'].includes(file.type)) {
      error = true
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void apply('picture', { image: reader.result.split(',')[1], mime: file.type })
      }
    }
    reader.readAsDataURL(file)
  }
</script>

<div class="management">
  <button
    class="work-surface-button"
    type="button"
    on:click={() => {
      create = !create
      name = create ? '' : (info.subject ?? '')
      members = []
    }}>{L('建群', 'Create group')}</button
  >
  {#if error}<p role="alert">
      {L('无法完成群操作，请检查权限或当前连接。', 'Group action failed. Check permissions and the connection.')}
    </p>{/if}
  {#if create || info.admin}
    <div class="controls">
      {#if create}<label>{L('群名', 'Group name')} <input class="waha-field" bind:value={name} maxlength="160" /></label
        >{/if}
      <label
        >{L('选择客户或同事（最多 20 人）', 'Select customers or colleagues (up to 20)')}
        <select class="waha-field" multiple bind:value={members} size="5">
          {#each channels as channel (channel._id)}<option value={channel._id}
              >{names[channel.attachedTo] ?? ''} · {channel.value}</option
            >{/each}
        </select>
      </label>
      <button
        class="work-surface-button"
        type="button"
        disabled={busy || members.length === 0 || members.length > 20 || (create && !name.trim())}
        on:click={() => apply(create ? 'create' : 'add', { people: members, text: name })}
        >{create ? L('确认建群', 'Create') : L('加人', 'Add members')}</button
      >
    </div>
  {/if}
  {#if group && !create && info.admin}
    <div class="controls">
      <label>{L('群名', 'Group name')} <input class="waha-field" bind:value={name} maxlength="160" /></label>
      <button
        class="work-surface-button"
        type="button"
        disabled={busy}
        on:click={() => apply('subject', { text: name })}>{L('保存群名', 'Save name')}</button
      >
      <label
        >{L('群简介', 'Description')} <textarea class="waha-field" bind:value={description} maxlength="1024" /></label
      >
      <button
        class="work-surface-button"
        type="button"
        disabled={busy}
        on:click={() => apply('description', { text: description })}>{L('保存简介', 'Save description')}</button
      >
      <label
        >{L('换群头像（PNG / JPEG）', 'Change group picture (PNG / JPEG)')}<input
          type="file"
          accept="image/png,image/jpeg"
          on:change={(e) => photo(e.currentTarget.files?.[0])}
        /></label
      >
      <button class="work-surface-button" type="button" disabled={busy} on:click={() => apply('invite')}
        >{L('复制邀请链接', 'Copy invitation link')}</button
      >
      <button class="work-surface-button" type="button" disabled={busy} on:click={() => apply('resetInvite')}
        >{L('重置邀请链接', 'Reset invitation link')}</button
      >
      {#if invite}<input
          class="waha-field"
          bind:this={inviteInput}
          value={invite}
          readonly
          aria-label={L('邀请链接', 'Invitation link')}
        />{/if}
      {#if copyStatus}<span role="status"
          >{copyStatus === 'copied'
            ? L('已复制', 'Copied')
            : L('链接已选中，请手动复制。', 'Link selected. Copy it manually.')}</span
        >{/if}
      {#each [['messageAdmin', L('只有管理员能发消息', 'Only admins can send messages')], ['infoAdmin', L('只有管理员能改资料', 'Only admins can edit group info')], ['approval', L('需要入群审批', 'Require join approval')]] as [key, label] (key)}
        <label class="group-setting"
          ><input
            type="checkbox"
            checked={checked(key)}
            disabled={busy}
            on:change={(e) => apply(key, { enabled: e.currentTarget.checked })}
          />
          {label}</label
        >
      {/each}
    </div>
    <ul class="people">
      {#each info.members ?? [] as member (member.id)}
        <li>
          <span>{member.id} · {member.role === 'participant' ? L('成员', 'Member') : L('管理员', 'Admin')}</span>
          {#if member.role !== 'superadmin'}
            <div class="row-actions">
              <button
                class="work-surface-button"
                type="button"
                disabled={busy}
                on:click={() => apply(member.role === 'admin' ? 'demote' : 'promote', { member: member.id })}
                >{member.role === 'admin' ? L('撤管理员', 'Demote') : L('设管理员', 'Promote')}</button
              >
              <button
                class="work-surface-button"
                type="button"
                disabled={busy}
                on:click={() => apply('remove', { member: member.id })}>{L('踢人', 'Remove')}</button
              >
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    <h4>{L('待审批', 'Join requests')}</h4>
    <ul class="people">
      {#each info.applicants ?? [] as member (member)}
        <li>
          <span>{member}</span>
          <div class="row-actions">
            <button
              class="work-surface-button"
              type="button"
              disabled={busy}
              on:click={() => apply('approve', { member })}>{L('同意', 'Approve')}</button
            >
            <button
              class="work-surface-button"
              type="button"
              disabled={busy}
              on:click={() => apply('reject', { member })}>{L('拒绝', 'Reject')}</button
            >
          </div>
        </li>
      {:else}<li>—</li>{/each}
    </ul>
  {/if}
  {#if group && !create}
    <button
      class="work-surface-button"
      type="button"
      disabled={busy}
      on:click={async () => {
        if (await confirmAction(L('确定退群？', 'Leave this group?'), 'WhatsApp', true)) void apply('leave')
      }}>{L('退群', 'Leave group')}</button
    >
  {/if}
</div>

<style>
  .management {
    margin-block: 0.5rem;
    padding: var(--theme-card-padding);
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
    background: var(--theme-surface);
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-block: 0.5rem;
  }
  label {
    max-width: 100%;
  }
  .people {
    list-style: none;
    padding: 0;
  }
  .people li,
  .row-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .people li {
    justify-content: space-between;
    padding: 0.4rem 0;
    border-bottom: 1px solid var(--theme-line);
  }
  .people li span {
    overflow-wrap: anywhere;
  }
  .row-actions {
    margin-inline-start: auto;
  }
  .group-setting {
    display: flex;
    gap: 0.45rem;
    align-items: center;
  }
  label:has(.waha-field) {
    display: grid;
    gap: 0.25rem;
  }
  [role='alert'] {
    color: var(--theme-danger);
  }
</style>
