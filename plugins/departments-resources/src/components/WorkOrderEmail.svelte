<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { formatName, type Employee } from '@hcengineering/contact'
  import type { AccountUuid } from '@hcengineering/core'
  import type { WorkOrder } from '@hcengineering/departments'
  import { languageStore } from '@hcengineering/ui'
  import { createEventDispatcher, onMount } from 'svelte'
  import { mailService, newRequestId } from '../workOrders'

  export let item: WorkOrder
  export let staff: Employee[]

  const dispatch = createEventDispatcher<{ close: undefined }>()
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  let people: AccountUuid[] = []
  let find = ''
  let typed = ''
  let message = ''
  let checking = false
  let sending = false
  let configured: boolean | undefined
  let error = ''
  let results: Array<{ name: string, state: string }> = []
  // One id for one sending: pressing again after a lost connection never sends twice.
  let requestId = newRequestId()

  onMount(async () => {
    configured = (await mailService('status').catch(() => ({}))).configured === true
  })
  $: emails = typed.split(/[\s,;，；]+/).filter((it) => it !== '')
  $: wrong = emails.find((it) => !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(it))
  $: listed = staff.filter(
    (it) =>
      people.includes(it.personUuid as AccountUuid) ||
      formatName(it.name).toLocaleLowerCase().includes(find.trim().toLocaleLowerCase())
  )
  $: names = [
    ...staff.filter((it) => people.includes(it.personUuid as AccountUuid)).map((it) => formatName(it.name)),
    ...emails
  ]
  function toggle (id: AccountUuid | undefined): void {
    if (id === undefined) return
    people = people.includes(id) ? people.filter((it) => it !== id) : [...people, id]
  }
  async function send (): Promise<void> {
    if (sending) return
    sending = true
    error = ''
    try {
      const answer = await mailService('work-order', {
        id: item._id,
        requestId,
        people,
        emails,
        message,
        zh: $languageStore === 'zh'
      })
      if (answer.failed === true) {
        error =
          answer.error ??
          L(
            '发送没有完成。请先看下面的发送记录，再决定要不要重发。',
            'Sending did not finish. Check the log below before sending again.'
          )
      } else {
        results = answer.to ?? []
        requestId = newRequestId()
      }
    } catch {
      error = L(
        '连接断了，不确定有没有发出去。请先看下面的发送记录。',
        'The connection was lost, so it may or may not have been sent. Check the log below first.'
      )
    } finally {
      sending = false
    }
  }
  const stateText = (state: string): string =>
    state === 'sent'
      ? L('已发送', 'Sent')
      : state === 'failed'
        ? L('没有发出去', 'Not sent')
        : L('不确定，请看邮箱的已发送', 'Uncertain, check the sent mail')
</script>

<div class="mail">
  {#if configured === false}
    <p class="error">
      {L('公司邮箱还没有设置，暂时不能发送。', 'The company mailbox is not set up, so nothing can be sent yet.')}
    </p>
  {/if}
  {#if results.length > 0}
    <ul>
      {#each results as row}<li><span>{row.name}</span><b>{stateText(row.state)}</b></li>{/each}
    </ul>
    <div class="buttons"><button type="button" on:click={() => dispatch('close')}>{L('关闭', 'Close')}</button></div>
  {:else if checking}
    <p>{L('请看一次，按确认才会发送：', 'Please check. It is sent only after you confirm:')}</p>
    <dl>
      <dt>{L('发给', 'To')}</dt>
      <dd>{names.join('、')}</dd>
      <dt>{L('附件', 'Attached')}</dt>
      <dd>
        {item.number}.pdf · {item.title} · {item.customer}{item.signature === null
          ? L('（还没有签名）', ' (not signed yet)')
          : ''}
      </dd>
      {#if message.trim() !== ''}<dt>{L('留言', 'Message')}</dt>
        <dd class="message">{message.trim()}</dd>{/if}
    </dl>
    {#if error !== ''}<p class="error" role="alert">{error}</p>{/if}
    <div class="buttons">
      <button type="button" class="main" disabled={sending} on:click={send}
        >{sending ? L('正在发送', 'Sending') : L(`确认发给 ${names.length} 个人`, `Send to ${names.length}`)}</button
      >
      <button
        type="button"
        disabled={sending}
        on:click={() => {
          checking = false
        }}>{L('返回改', 'Back')}</button
      >
    </div>
  {:else}
    <b>{L('工作区的人', 'People in the workspace')}</b>
    <input bind:value={find} placeholder={L('搜索名字', 'Find a name')} aria-label={L('搜索名字', 'Find a name')} />
    <div class="people">
      {#each listed as person (person._id)}
        <label
          ><input
            type="checkbox"
            checked={person.personUuid !== undefined && people.includes(person.personUuid)}
            on:change={() => {
              toggle(person.personUuid)
            }}
          />{formatName(person.name)}</label
        >
      {/each}
    </div>
    <label class="field"
      ><b>{L('外面的 Email（可以放几个，用逗号分开）', 'Other email addresses (separate with commas)')}</b>
      <input bind:value={typed} inputmode="email" autocomplete="off" placeholder="customer@example.com" /></label
    >
    {#if wrong !== undefined}<p class="error">
        {L(`“${wrong}”不是完整的 Email。`, `"${wrong}" is not a complete email address.`)}
      </p>{/if}
    <label class="field"
      ><b>{L('留言（可以不写）', 'Message (optional)')}</b><textarea rows="3" maxlength="3000" bind:value={message}
      ></textarea></label
    >
    {#if names.length > 10}<p class="error">{L('一次最多发给 10 个人。', 'At most 10 people at a time.')}</p>{/if}
    <div class="buttons">
      <button
        type="button"
        class="main"
        disabled={configured !== true || names.length === 0 || names.length > 10 || wrong !== undefined}
        on:click={() => {
          checking = true
        }}>{L('下一步', 'Next')}</button
      >
      <button type="button" on:click={() => dispatch('close')}>{L('不发了', 'Cancel')}</button>
    </div>
  {/if}
</div>

<style>
  .mail {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
  }
  p,
  ul,
  dl {
    margin: 0;
    padding: 0;
  }
  .error {
    color: var(--theme-overdue);
  }
  .field {
    display: grid;
    gap: 0.3rem;
  }
  input:not([type='checkbox']),
  textarea {
    width: 100%;
    min-height: 2.5rem;
    box-sizing: border-box;
    padding: 0.4rem 0.7rem;
    font: inherit;
    color: var(--theme-heading);
    background: var(--theme-surface);
    border: 1px solid var(--theme-control-border);
    border-radius: 0.4rem;
  }
  textarea {
    resize: vertical;
  }
  .people {
    max-height: 12rem;
    overflow: auto;
    border: 1px solid var(--theme-line);
    border-radius: 0.4rem;
    padding: 0.25rem 0.6rem;
  }
  .people label {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 2.5rem;
    cursor: pointer;
  }
  .people input {
    width: 18px;
    height: 18px;
    accent-color: var(--theme-accent);
  }
  ul {
    list-style: none;
  }
  li {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.4rem 0;
    border-bottom: 1px solid var(--theme-line);
    overflow-wrap: anywhere;
  }
  dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.35rem 0.9rem;
  }
  dt {
    color: var(--theme-muted);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .message {
    white-space: pre-wrap;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  button {
    min-height: 2.5rem;
    padding: 0.4rem 0.9rem;
    border: 1px solid var(--theme-control-border);
    border-radius: 0.4rem;
    background: var(--theme-surface);
    color: var(--theme-heading);
    cursor: pointer;
  }
  .main {
    background: var(--theme-accent);
    border-color: var(--theme-accent);
    color: var(--theme-on-accent);
  }
  button:disabled {
    opacity: 0.55;
    cursor: default;
  }
</style>
