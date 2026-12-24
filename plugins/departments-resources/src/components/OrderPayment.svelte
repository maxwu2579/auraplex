<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { AccountUuid, OperationDomain } from '@hcengineering/core'
  import type { Order, OrderAction, OrderActionKind } from '@hcengineering/departments'
  import { getClient } from '@hcengineering/presentation'
  import { languageStore } from '@hcengineering/ui'
  import PaymentTag from './PaymentTag.svelte'

  export let order: Order
  export let canPay: boolean
  export let busy: boolean
  export let person: (id: AccountUuid | undefined) => string
  /** Sends a checked order action; resolves to true when the server took it. */
  export let act: (kind: OrderActionKind, extra: Partial<OrderAction>) => Promise<boolean>

  interface Price {
    allowed: boolean
    canEdit?: boolean
    total?: string
    paid?: string
    currency?: string
    error?: string
  }
  const currencies = ['MYR', 'SGD', 'USD', 'CNY', 'EUR']
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: stage = order.stages[0]?.id ?? ''

  let open: 'pay' | 'undo' | 'note' | 'price' | undefined
  let full = true
  let percent = 50
  let release = false
  let note = ''
  let reason = ''
  let price: Price = { allowed: false }
  let total = ''
  let paid = ''
  let currency = 'MYR'
  let priceError = ''
  let saving = false

  const request = async (args: Record<string, unknown>): Promise<Price> =>
    (await getClient().domainRequest<Price>('order-price' as OperationDomain, { ...args, order: order._id })).value
  async function readPrice (): Promise<void> {
    try {
      price = await request({ op: 'read' })
    } catch {
      price = { allowed: false }
    }
  }
  void readPrice()

  const number = (value: string | undefined): number => Number((value ?? '').replace(/,/g, ''))
  const share = (all: string | undefined, part: string | undefined): number | undefined =>
    number(all) > 0 && number(part) > 0 ? Math.min(100, Math.floor((number(part) * 100) / number(all))) : undefined
  const show = (value: string | undefined, unit: string | undefined): string =>
    value === undefined || value === ''
      ? '—'
      : (unit !== undefined && unit !== '' ? unit + ' ' : '') +
        (Number.isFinite(number(value)) ? number(value).toLocaleString('en', { maximumFractionDigits: 2 }) : value)

  function start (what: typeof open): void {
    open = open === what ? undefined : what
    reason = ''
    note = order.paidNote ?? ''
    const known = order.paidPercent ?? share(price.total, price.paid)
    full = order.paidPercent === undefined && (known === undefined || known === 100)
    percent = known === undefined || known > 99 ? 50 : known
    release = order.paymentReleased === true
    total = price.total ?? ''
    paid = price.paid ?? ''
    currency = price.currency !== undefined && price.currency !== '' ? price.currency : 'MYR'
    priceError = ''
  }
  $: validPercent = Number.isInteger(percent) && percent >= 1 && percent <= 99
  async function savePay (): Promise<void> {
    const done = await act('paid', {
      stage,
      paidPercent: full ? 100 : percent,
      paidNote: note.trim(),
      ...(full ? {} : { release })
    })
    if (done) open = undefined
  }
  async function saveNote (): Promise<void> {
    if (await act('payNote', { stage, paidNote: note.trim() })) open = undefined
  }
  async function undo (): Promise<void> {
    if (await act('unpaid', { stage, reason: reason.trim() })) open = undefined
  }
  async function savePrice (): Promise<void> {
    saving = true
    priceError = ''
    try {
      const clean = (value: string): string => value.replace(/[,\s]/g, '')
      const result = await request({ op: 'save', total: clean(total), paid: clean(paid), currency })
      if (result.error === undefined) {
        price = result
        open = undefined
      } else {
        priceError =
          result.error === 'invalid'
            ? L('请只填数字，最多两位小数。', 'Numbers only, up to 2 decimals.')
            : L('没有保存成功，请关掉再打开重试。', 'Not saved. Close this and try again.')
      }
    } catch {
      priceError = L('没有保存成功，请重试。', 'Not saved. Please try again.')
    } finally {
      saving = false
    }
  }
</script>

<section class="payment">
  <div class="line">
    <strong>{L('付款', 'Payment')}</strong>
    <PaymentTag {order} />
    {#if order.paidOn !== undefined || order.paidPercent !== undefined}
      <span class="hint"
        >{person(order.paidBy)}{order.paidOn !== undefined
          ? ' · ' + new Date(order.paidOn).toLocaleDateString()
          : ''}</span
      >
    {/if}
    {#if canPay}
      {#if order.paidOn === undefined}
        <button
          type="button"
          aria-expanded={open === 'pay'}
          on:click={() => {
            start('pay')
          }}>{L('更新付款', 'Update payment')}</button
        >
      {/if}
      {#if order.paidOn !== undefined || order.paidPercent !== undefined}
        <button
          type="button"
          aria-expanded={open === 'undo'}
          on:click={() => {
            start('undo')
          }}>{L('撤销付款', 'Undo payment')}</button
        >
      {/if}
    {/if}
  </div>
  {#if order.paidOn === undefined && order.paymentReleased === true}
    <p class="hint">{L('这笔付款已确认可以继续做下一段。', 'This part payment is enough to go on.')}</p>
  {/if}

  {#if open === 'pay'}
    <div class="box">
      <label class="pick"><input type="radio" bind:group={full} value={true} /> {L('全部付清', 'Paid in full')}</label>
      <label class="pick"
        ><input type="radio" bind:group={full} value={false} /> {L('只付了一部分', 'Part payment')}</label
      >
      {#if !full}
        <div class="line">
          {#each [30, 50, 70] as value}<button
              type="button"
              aria-pressed={percent === value}
              on:click={() => {
                percent = value
              }}>{value}%</button
            >{/each}
          <label class="pick"
            ><input
              class="small"
              type="number"
              min="1"
              max="99"
              bind:value={percent}
              aria-label={L('付款百分比', 'Share paid')}
            /> %</label
          >
        </div>
        <label class="pick"
          ><input type="checkbox" bind:checked={release} />
          {L('收到这笔就可以开始下一段', 'Enough to start the next stage')}</label
        >
      {/if}
      <label
        >{L(
          '备注（看得到订单的人都能看到，请不要写价钱）',
          'Note (everyone who sees the order can read it, so no prices)'
        )}<textarea rows="2" maxlength="1000" bind:value={note}></textarea></label
      >
      <div class="line">
        <button type="button" class="main" disabled={busy || (!full && !validPercent)} on:click={savePay}
          >{L('保存', 'Save')}</button
        ><button
          type="button"
          on:click={() => {
            open = undefined
          }}>{L('取消', 'Cancel')}</button
        >
      </div>
    </div>
  {:else if open === 'undo'}
    <div class="box">
      <label>{L('为什么撤销', 'Reason')}<input bind:value={reason} maxlength="1000" /></label>
      <div class="line">
        <button type="button" class="main" disabled={busy || reason.trim() === ''} on:click={undo}
          >{L('确认撤销', 'Undo payment')}</button
        ><button
          type="button"
          on:click={() => {
            open = undefined
          }}>{L('取消', 'Cancel')}</button
        >
      </div>
    </div>
  {/if}

  <div class="line">
    <span class="hint">{L('付款备注', 'Payment note')}</span>
    <span class="text">{order.paidNote ? order.paidNote : L('没有', 'None')}</span>
    {#if canPay}<button
        type="button"
        aria-expanded={open === 'note'}
        on:click={() => {
          start('note')
        }}>{L('改备注', 'Edit note')}</button
      >{/if}
  </div>
  {#if open === 'note'}
    <div class="box">
      <label
        >{L(
          '备注（看得到订单的人都能看到，请不要写价钱）',
          'Note (everyone who sees the order can read it, so no prices)'
        )}<textarea rows="2" maxlength="1000" bind:value={note}></textarea></label
      >
      <div class="line">
        <button type="button" class="main" disabled={busy} on:click={saveNote}>{L('保存', 'Save')}</button><button
          type="button"
          on:click={() => {
            open = undefined
          }}>{L('取消', 'Cancel')}</button
        >
      </div>
    </div>
  {/if}

  {#if price.allowed}
    <div class="price">
      <div class="line">
        <strong>{L('价钱', 'Price')}</strong>
        <span>{L('总价', 'Total')} {show(price.total, price.currency)}</span>
        <span
          >{L('已收', 'Received')}
          {show(price.paid, price.currency)}{share(price.total, price.paid) !== undefined
            ? ` (${share(price.total, price.paid)}%)`
            : ''}</span
        >
        {#if price.canEdit}<button
            type="button"
            aria-expanded={open === 'price'}
            on:click={() => {
              start('price')
            }}>{L('改价钱', 'Edit price')}</button
          >{/if}
      </div>
      <p class="hint">
        {L('只有管理员和有权限的部门看得到这一格。', 'Only admins and departments with permission see this box.')}
      </p>
      {#if open === 'price'}
        <div class="fields">
          <label
            >{L('货币', 'Currency')}<select bind:value={currency}
              >{#each currencies as item}<option value={item}>{item}</option>{/each}</select
            ></label
          >
          <label>{L('总价', 'Total')}<input inputmode="decimal" bind:value={total} maxlength="20" /></label>
          <label>{L('已收', 'Received')}<input inputmode="decimal" bind:value={paid} maxlength="20" /></label>
        </div>
        {#if priceError !== ''}<p class="error" role="alert">{priceError}</p>{/if}
        <div class="line">
          <button type="button" class="main" disabled={saving} on:click={savePrice}>{L('保存', 'Save')}</button><button
            type="button"
            on:click={() => {
              open = undefined
            }}>{L('取消', 'Cancel')}</button
          >
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .payment {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }
  .line {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    flex-wrap: wrap;
  }
  p {
    margin: 0;
  }
  .hint {
    color: var(--theme-muted);
  }
  .error {
    color: var(--theme-overdue);
  }
  .text {
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .box,
  .price {
    display: grid;
    gap: 0.55rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--theme-line);
    border-radius: 0.5rem;
  }
  .box {
    background: var(--theme-active-surface);
  }
  label {
    display: grid;
    gap: 0.3rem;
  }
  .pick {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2rem;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
    gap: 0.6rem;
  }
  input:not([type='radio']):not([type='checkbox']),
  textarea,
  select {
    width: 100%;
    box-sizing: border-box;
    min-height: 2.25rem;
    padding: 0.35rem 0.6rem;
    border: 1px solid var(--theme-line);
    border-radius: 0.4rem;
    background: var(--theme-surface);
    color: var(--theme-heading);
    font: inherit;
  }
  input.small {
    width: 5rem;
  }
  button {
    min-height: 2.1rem;
    padding: 0.25rem 0.7rem;
    border: 1px solid var(--theme-line);
    border-radius: 0.4rem;
    background: var(--theme-surface);
    color: var(--theme-heading);
    cursor: pointer;
  }
  button[aria-pressed='true'] {
    border-color: var(--theme-accent);
    color: var(--theme-accent);
  }
  button.main {
    background: var(--theme-accent);
    border-color: var(--theme-accent);
    color: #fff;
  }
  button:disabled {
    opacity: 0.6;
    cursor: default;
  }
  button:focus-visible,
  input:focus-visible,
  textarea:focus-visible,
  select:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 1px;
  }
</style>
