<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { Order } from '@hcengineering/departments'
  import { getCurrentWorkspaceUuid } from '@hcengineering/presentation'
  import { languageStore } from '@hcengineering/ui'
  import QRCode from 'qrcode'
  import { orderShareRequest, workOrderError } from '../workOrders'

  /** The visitor QR code: whoever scans it sees the progress of this one order, without signing in. */
  export let order: Order

  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  let key = ''
  let canEdit = false
  let ready = false
  let busy = false
  let error = ''
  let image = ''
  let copied = false

  $: link = key === '' ? '' : `${window.location.origin}/visit#${getCurrentWorkspaceUuid()}.${key}`
  $: onlyHere = ['localhost', '127.0.0.1'].includes(window.location.hostname)
  $: void draw(link)
  async function draw (value: string): Promise<void> {
    image = value === '' ? '' : await QRCode.toDataURL(value, { margin: 1, width: 320 })
  }
  async function ask (op: 'read' | 'on' | 'off'): Promise<void> {
    if (busy) return
    busy = true
    error = ''
    copied = false
    try {
      const result = await orderShareRequest(order._id, op)
      if (result.error !== undefined) {
        error =
          result.error === 'forbidden'
            ? L('只有这张订单的销售和管理员可以改。', 'Only the salesperson of this order and admins can change this.')
            : workOrderError(result.error, L)
      } else {
        key = result.key ?? ''
        canEdit = result.canEdit === true
        ready = true
      }
    } catch {
      error = L('连不上，请再试一次。', 'Cannot connect, please try again.')
    } finally {
      busy = false
    }
  }
  void ask('read')

  async function turnOff (): Promise<void> {
    if (
      window.confirm(
        L(
          '关闭访客页面？已经给出去的二维码会马上失效。',
          'Close the visitor page? QR codes already given out stop working at once.'
        )
      )
    ) {
      await ask('off')
    }
  }
  async function renew (): Promise<void> {
    if (window.confirm(L('换新的二维码？旧的会马上失效。', 'Make a new QR code? The old one stops working at once.'))) {
      await ask('on')
    }
  }
  async function copy (): Promise<void> {
    try {
      await navigator.clipboard.writeText(link)
    } catch {
      // Plain http pages have no clipboard access.
      const area = document.createElement('textarea')
      area.value = link
      document.body.append(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }
    copied = true
  }
  function print (): void {
    const page = window.open('', '_blank', 'width=420,height=560')
    if (page === null) return
    const box = page.document.createElement('div')
    box.style.cssText = 'font-family:sans-serif;text-align:center;padding:16px'
    const picture = page.document.createElement('img')
    picture.src = image
    picture.style.width = '260px'
    const number = page.document.createElement('h2')
    number.textContent = order.number
    const text = page.document.createElement('p')
    text.textContent = L('扫码看进度', 'Scan to see the progress')
    box.append(picture, number, text)
    page.document.title = order.number
    page.document.body.append(box)
    setTimeout(() => {
      page.print()
    }, 300)
  }
</script>

{#if ready || error !== ''}
  <div class="share">
    {#if image !== ''}<img src={image} alt={L('访客二维码', 'Visitor QR code')} />{/if}
    <div class="text">
      <b>{L('给客户的访客二维码', 'QR code for visitors')}</b>
      <p>
        {L(
          '不用登录，只看得到这张订单的进度、照片和预计完成日期。看不到价钱、备注、客户和员工名字。',
          'No sign-in. Shows only the progress, photos and expected finish of this order. No price, notes, customer or staff names.'
        )}
      </p>
      {#if key !== '' && onlyHere}<p class="warn">
          {L(
            '现在是用 localhost 打开的，手机扫不开。请用电脑 IP 或公司网址打开这个网站，再打印。',
            'This site is open as localhost, so phones cannot open the code. Open it by its real address before printing.'
          )}
        </p>{/if}
      {#if error !== ''}<p class="warn" role="alert">{error}</p>{/if}
      <div class="buttons">
        {#if key !== ''}
          <button type="button" on:click={print}>{L('打印', 'Print')}</button>
          <button type="button" on:click={copy}>{copied ? L('已复制', 'Copied') : L('复制链接', 'Copy link')}</button>
          <a href={link} target="_blank" rel="noopener">{L('打开看看', 'Open')}</a>
          {#if canEdit}
            <button type="button" disabled={busy} on:click={renew}>{L('换新的', 'New code')}</button>
            <button type="button" class="warn" disabled={busy} on:click={turnOff}>{L('关闭', 'Close')}</button>
          {/if}
        {:else if canEdit}
          <button type="button" disabled={busy || order.state === 'cancelled'} on:click={() => ask('on')}
            >{L('打开访客页面', 'Open the visitor page')}</button
          >
        {:else if ready}
          <span
            >{L(
              '还没有打开。这张订单的销售或管理员可以打开。',
              'Not open yet. The salesperson of this order or an admin can open it.'
            )}</span
          >
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .share {
    display: flex;
    gap: 1rem;
    align-items: center;
    margin: 0.5rem 0;
    padding-top: 0.75rem;
    border-top: 1px solid var(--theme-line);
  }
  img {
    width: 9rem;
    height: 9rem;
    padding: 0.25rem;
    box-sizing: border-box;
    background: #fff;
    border-radius: 0.25rem;
    flex: none;
  }
  .text {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
  }
  p {
    margin: 0;
    color: var(--theme-muted);
  }
  .warn {
    color: var(--theme-overdue);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  button,
  a {
    display: inline-flex;
    align-items: center;
    min-height: 2.25rem;
    padding: 0.3rem 0.8rem;
    box-sizing: border-box;
    border: 1px solid var(--theme-line);
    border-radius: 0.4rem;
    background: var(--theme-surface);
    color: var(--theme-heading);
    text-decoration: none;
    cursor: pointer;
  }
  button.warn {
    color: var(--theme-overdue);
  }
  button:disabled {
    opacity: 0.6;
    cursor: default;
  }
  @media (max-width: 720px) {
    .share {
      flex-direction: column;
      align-items: flex-start;
    }
  }
</style>
