<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { formatName, type Employee } from '@hcengineering/contact'
  import { SortingOrder, getCurrentAccount, type AccountUuid, type Ref } from '@hcengineering/core'
  import departments, {
    workOrderHtml,
    workOrderKindName,
    workOrderKinds,
    type Order,
    type WorkOrder,
    type WorkOrderMail,
    type WorkOrderMedia
  } from '@hcengineering/departments'
  import { FilePreviewPopup, createQuery, getClient, uploadFile } from '@hcengineering/presentation'
  import { WorkDateInput, WorkMenu, languageStore, showPopup } from '@hcengineering/ui'
  import { createEventDispatcher } from 'svelte'
  import { preparePhoto, videoPicture } from '../pictures'
  import {
    dayOf,
    formOf,
    formValues,
    sameForm,
    tidyForm,
    workOrderError,
    workOrderRequest,
    type WorkOrderForm
  } from '../workOrders'
  import SignaturePad from './SignaturePad.svelte'
  import WorkOrderEmail from './WorkOrderEmail.svelte'
  import WorkOrderParts from './WorkOrderParts.svelte'

  /** One work order. Without an id a new one is written. */
  export let id: Ref<WorkOrder> | undefined
  export let staff: Employee[]
  export let admin: boolean
  export let canWrite: boolean

  const dispatch = createEventDispatcher<{ back: undefined, created: Ref<WorkOrder> }>()
  const me = getCurrentAccount().uuid
  const maxVideo = 200 * 1024 * 1024
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  const nameOf = (people: Employee[], uuid: AccountUuid | undefined): string => {
    const person = people.find((it) => it.personUuid === uuid)
    return person === undefined ? '' : formatName(person.name)
  }

  const blank: WorkOrderForm = {
    title: '',
    kind: 'repair',
    customer: '',
    contact: '',
    phone: '',
    address: '',
    order: null,
    date: dayOf(Date.now()),
    assignee: me,
    work: '',
    parts: [],
    showPhotos: true
  }
  let item: WorkOrder | undefined
  let gone = false
  let form: WorkOrderForm = { ...blank }
  /** The form as it is stored; anything else is not saved yet. */
  let saved: WorkOrderForm = { ...blank }
  let version = 0
  let media: WorkOrderMedia[] = []
  let mails: WorkOrderMail[] = []
  let orders: Array<Pick<Order, '_id' | 'number' | 'title' | 'customer'>> = []
  let orderText = ''
  let busy = false
  let progress = ''
  let error = ''
  let done = ''
  let signing = false
  let mailing = false
  let signer = ''
  let agreed = false
  let emptyPad = true
  let pad: SignaturePad

  const itemQuery = createQuery()
  const mediaQuery = createQuery()
  const mailQuery = createQuery()
  $: if (id !== undefined) {
    itemQuery.query(departments.class.WorkOrder, { _id: id }, (found) => {
      gone = found.length === 0
      take(found[0])
    })
    mediaQuery.query(
      departments.class.WorkOrderMedia,
      { workOrder: id },
      (found) => {
        media = found
      },
      { sort: { createdOn: SortingOrder.Ascending } }
    )
    mailQuery.query(
      departments.class.WorkOrderMail,
      { workOrder: id },
      (found) => {
        mails = found
      },
      { sort: { at: SortingOrder.Descending } }
    )
  }
  createQuery().query(
    departments.class.Order,
    {},
    (found) => {
      orders = found
      if (orderText === '') orderText = orderLabel(form.order)
      else if (form.order === null) chooseOrder(orderText)
    },
    { sort: { createdOn: SortingOrder.Descending } }
  )
  const orderLabel = (order: Ref<Order> | null): string => {
    const found = orders.find((it) => it._id === order)
    return found === undefined ? '' : `${found.number} ${found.title}`
  }

  /** New data from the server never overwrites what is being typed. */
  function take (next: WorkOrder | undefined): void {
    const before = item
    item = next
    if (next === undefined) return
    const stored = formOf(next)
    if (before === undefined || sameForm(form, saved)) {
      form = stored
      saved = formOf(next)
      version = next.modifiedOn
      orderText = orderLabel(form.order)
    } else if (sameForm(stored, saved)) {
      version = next.modifiedOn
    }
  }
  $: dirty = !sameForm(form, saved)
  $: mine = canWrite && (item === undefined ? id === undefined : admin || item.actor === me || item.assignee === me)
  $: locked = (item?.signature ?? null) !== null
  $: editable = mine && !locked
  $: if (locked) signing = false

  function chooseOrder (value: string): void {
    orderText = value
    const number = /^ORD-\d+/i.exec(value.trim())?.[0].toUpperCase()
    const found = orders.find((it) => it.number === number)
    form.order = found?._id ?? null
    if (found !== undefined && form.customer.trim() === '') form.customer = found.customer
  }

  async function run (args: Record<string, unknown>): Promise<string | undefined> {
    if (busy) return undefined
    busy = true
    error = ''
    done = ''
    try {
      const result = await workOrderRequest(args as any)
      if (result.error === undefined) return result.id ?? ''
      error = workOrderError(result.error, L)
    } catch {
      error = workOrderError(undefined, L)
    } finally {
      busy = false
    }
    return undefined
  }
  async function save (): Promise<void> {
    if (orderText.trim() !== '' && form.order === null) {
      error = L('订单要从列表里选；没有订单就把这格清空。', 'Choose the order from the list, or leave the field empty.')
      return
    }
    const tidy = tidyForm(form)
    const result = await run(
      id === undefined
        ? { op: 'create', values: formValues(tidy) }
        : { op: 'save', id, modifiedOn: version, values: formValues(tidy) }
    )
    if (result === undefined) return
    form = tidy
    saved = { ...tidy, parts: tidy.parts.map((it) => ({ ...it })) }
    // The live copy may already be here.
    if (item !== undefined) take(item)
    done = L('已保存', 'Saved')
    if (id === undefined) dispatch('created', result as Ref<WorkOrder>)
  }
  function back (): void {
    if (
      (dirty || (signing && !emptyPad)) &&
      !window.confirm(L('还有内容没保存，要离开吗？', 'There are unsaved changes. Leave anyway?'))
    ) {
      return
    }
    dispatch('back')
  }
  async function sign (): Promise<void> {
    if ((await run({ op: 'sign', id, modifiedOn: version, name: signer, image: pad.image() })) !== undefined) {
      signing = false
      signer = ''
      agreed = false
    }
  }
  async function reopen (): Promise<void> {
    if (
      !window.confirm(
        L(
          '解锁后可以改内容，但是顾客的签名会作废，要重新签。要解锁吗？',
          'Unlocking lets you change it, but the signature is no longer valid and the customer has to sign again. Unlock?'
        )
      )
    ) {
      return
    }
    await run({ op: 'reopen', id })
  }
  async function remove (): Promise<void> {
    if (
      !window.confirm(
        L(
          '删除整张工作单？照片、签名和发送记录也会删除，不能恢复。',
          'Delete this work order with its photos, signature and email log? This cannot be undone.'
        )
      )
    ) {
      return
    }
    if ((await run({ op: 'remove', id })) !== undefined) dispatch('back')
  }

  async function addMedia (event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (busy || files.length === 0 || item === undefined) return
    busy = true
    error = ''
    done = ''
    const problems: string[] = []
    for (const [index, file] of files.entries()) {
      progress = ` ${index + 1}/${files.length}`
      try {
        const video = file.type.startsWith('video/')
        if (video && file.size > maxVideo) {
          problems.push(L(`${file.name} 超过 200 MB，请剪短一点。`, `${file.name} is over 200 MB, please shorten it.`))
          continue
        }
        const { thumb, full } = video
          ? { thumb: await videoPicture(file), full: file }
          : await preparePhoto(file, `${item.number}.jpg`)
        const { uuid } = await uploadFile(full)
        const result = await workOrderRequest({
          op: 'addMedia',
          id,
          kind: video ? 'video' : 'photo',
          name: file.name.slice(-200),
          thumb,
          file: uuid
        })
        if (result.error !== undefined) problems.push(workOrderError(result.error, L))
      } catch {
        problems.push(
          L(
            `${file.name} 没有上传成功，请检查网络，或换成 JPG、PNG、MP4。`,
            `${file.name} was not uploaded. Check the connection, or use JPG, PNG or MP4.`
          )
        )
      }
    }
    error = [...new Set(problems)].join(' ')
    busy = false
    progress = ''
  }
  async function removeMedia (it: WorkOrderMedia): Promise<void> {
    if (
      window.confirm(
        it.kind === 'video' ? L('删除这个视频？', 'Delete this video?') : L('删除这张照片？', 'Delete this photo?')
      )
    ) {
      await run({ op: 'removeMedia', id, media: it._id })
    }
  }
  function openMedia (it: WorkOrderMedia): void {
    showPopup(
      FilePreviewPopup,
      {
        file: it.file,
        name: it.name,
        contentType: it.kind === 'photo' ? 'image/jpeg' : 'video/mp4',
        metadata: undefined,
        props: {}
      },
      'centered'
    )
  }

  function print (): void {
    if (item === undefined) return
    const page = window.open('', '_blank')
    if (page === null) {
      error = L('浏览器挡住了打印页，请允许弹出窗口。', 'The browser blocked the print page. Please allow pop-ups.')
      return
    }
    page.document.open()
    page.document.write(
      workOrderHtml(item, media, { zh: $languageStore === 'zh', assignee: nameOf(staff, item.assignee) })
    )
    page.document.close()
    setTimeout(() => {
      page.print()
    }, 400)
  }
  $: time = (value: number): string =>
    new Date(value).toLocaleString($languageStore === 'zh' ? 'zh-CN' : 'en-GB', {
      timeZone: 'Asia/Singapore',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    })
  $: mailState = (state: string): string =>
    ({
      sending: L('发送中断，不确定', 'interrupted, uncertain'),
      sent: L('已发送', 'sent'),
      failed: L('没有发出去', 'not sent')
    })[state] ?? L('不确定', 'uncertain')
</script>

<div class="detail">
  <header>
    <button type="button" class="back" on:click={back}>← {L('返回列表', 'Back to list')}</button>
    {#if item !== undefined}
      <span class="tools">
        <button type="button" disabled={dirty} title={dirty ? L('请先保存', 'Save first') : ''} on:click={print}
          >{L('打印 PDF', 'Print / PDF')}</button
        >
        {#if mine}
          <button
            type="button"
            class:main={locked}
            disabled={dirty}
            title={dirty ? L('请先保存', 'Save first') : ''}
            on:click={() => {
              mailing = !mailing
            }}>{L('发送 Email', 'Send by email')}</button
          >
        {/if}
        {#if mine && (locked || admin)}
          <WorkMenu compact label={L('更多操作', 'More actions')} let:close>
            {#if locked}<button
                on:click={() => {
                  close()
                  void reopen()
                }}>{L('解锁再改', 'Unlock to change')}</button
              >{/if}
            {#if admin}<button
                class="danger"
                on:click={() => {
                  close()
                  void remove()
                }}>{L('删除工作单', 'Delete work order')}</button
              >{/if}
          </WorkMenu>
        {/if}
      </span>
    {/if}
  </header>

  {#if gone && item === undefined}
    <p>{L('找不到这张工作单，可能已经删除。', 'This work order was not found. It may have been deleted.')}</p>
  {:else if id === undefined || item !== undefined}
    <h2>{item === undefined ? L('新建工作单', 'New work order') : `${item.number} ${item.title}`}</h2>
    {#if locked}<p class="lock">
        {L('顾客已经签名，内容锁住了。', 'The customer has signed, so it is locked.')}{mine
          ? L(
            '要改就在“更多操作”里解锁，解锁后要重新签名。',
            ' To change it, unlock it under "More actions"; it must then be signed again.'
          )
          : ''}
      </p>{/if}
    {#if error !== ''}<p class="error" role="alert">{error}</p>{/if}

    {#if mailing && item !== undefined}
      <section>
        <h3>{L('发送 Email', 'Send by email')}</h3>
        <WorkOrderEmail
          {item}
          {staff}
          on:close={() => {
            mailing = false
          }}
        />
      </section>
    {/if}

    <div class="columns">
      <div class="column">
        <section>
          {#if editable}
            <div class="fields">
              <label class="wide"
                ><span>{L('工作', 'Job')} *</span><input
                  bind:value={form.title}
                  maxlength="120"
                  placeholder={L('例如：贴标机卡标维修', 'For example: labeller jam repair')}
                /></label
              >
              <label
                ><span>{L('类型', 'Type')}</span><select bind:value={form.kind}
                  >{#each workOrderKinds as kind}<option value={kind}
                      >{workOrderKindName(kind, $languageStore === 'zh')}</option
                    >{/each}</select
                ></label
              >
              <div class="field">
                <span>{L('日期', 'Date')}</span><WorkDateInput
                  name={L('日期', 'Date')}
                  allowClear={false}
                  bind:value={form.date}
                />
              </div>
              <label><span>{L('客户', 'Customer')} *</span><input bind:value={form.customer} maxlength="120" /></label>
              <label
                ><span>{L('负责人', 'In charge')} *</span><select bind:value={form.assignee}>
                  {#if !staff.some((it) => it.personUuid === form.assignee)}<option value={form.assignee}>-</option
                    >{/if}
                  {#each staff as person (person._id)}<option value={person.personUuid}
                      >{formatName(person.name)}</option
                    >{/each}
                </select></label
              >
              <label><span>{L('联系人', 'Contact')}</span><input bind:value={form.contact} maxlength="80" /></label>
              <label
                ><span>{L('电话', 'Phone')}</span><input
                  bind:value={form.phone}
                  maxlength="40"
                  inputmode="tel"
                /></label
              >
              <label class="wide"
                ><span>{L('地址', 'Address')}</span><input bind:value={form.address} maxlength="300" /></label
              >
              <label class="wide"
                ><span>{L('关联订单（可以不选）', 'Order (optional)')}</span>
                <input
                  list="work-order-orders"
                  value={orderText}
                  autocomplete="off"
                  placeholder={L('打订单号或名称', 'Type an order number or name')}
                  on:input={(event) => {
                    chooseOrder(event.currentTarget.value)
                  }}
                />
                <datalist id="work-order-orders"
                  >{#each orders as order (order._id)}<option value={`${order.number} ${order.title}`}
                    ></option>{/each}</datalist
                ></label
              >
            </div>
          {:else if item !== undefined}
            <dl>
              <dt>{L('类型', 'Type')}</dt>
              <dd>{workOrderKindName(item.kind, $languageStore === 'zh')}</dd>
              <dt>{L('客户', 'Customer')}</dt>
              <dd>{item.customer}</dd>
              {#if item.contact !== '' || item.phone !== ''}<dt>{L('联系人', 'Contact')}</dt>
                <dd>{[item.contact, item.phone].filter((it) => it !== '').join(' · ')}</dd>{/if}
              {#if item.address !== ''}<dt>{L('地址', 'Address')}</dt>
                <dd>{item.address}</dd>{/if}
              {#if item.orderNumber !== ''}<dt>{L('订单', 'Order')}</dt>
                <dd>{item.orderNumber}</dd>{/if}
              <dt>{L('日期', 'Date')}</dt>
              <dd>{dayOf(item.date)}</dd>
              <dt>{L('负责人', 'In charge')}</dt>
              <dd>{nameOf(staff, item.assignee)}</dd>
            </dl>
          {/if}
        </section>
        <section>
          <h3>{L('做了什么', 'Work done')}</h3>
          {#if editable}<textarea
              rows="5"
              maxlength="5000"
              bind:value={form.work}
              aria-label={L('做了什么', 'Work done')}
              placeholder={L(
                '写清楚检查了什么、换了什么、结果怎样',
                'What was checked, what was replaced, and the result'
              )}
            ></textarea>
          {:else}<p class="text">{form.work === '' ? '-' : form.work}</p>{/if}
        </section>
        <section>
          <div class="heading">
            <h3>{L('用到的物料', 'Parts used')}</h3>
            {#if editable}<label class="check"
                ><input type="checkbox" bind:checked={form.showPhotos} />{L('显示物料图片', 'Show pictures')}</label
              >{/if}
          </div>
          <WorkOrderParts bind:parts={form.parts} showPhotos={form.showPhotos} readonly={!editable} />
        </section>
      </div>

      <div class="column">
        <section>
          <div class="heading">
            <h3>{L('照片和视频', 'Photos and videos')}{media.length > 0 ? ` (${media.length})` : ''}</h3>
            {#if editable && item !== undefined}
              <label class="upload" class:disabled={busy}
                >{progress !== '' ? L('正在上传', 'Uploading') + progress : L('＋ 上传', '＋ Add')}
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,video/*"
                  disabled={busy}
                  on:change={addMedia}
                /></label
              >
            {/if}
          </div>
          {#if item === undefined}<p class="hint">
              {L(
                '保存后就可以上传照片、视频，和让顾客签名。',
                'Save first, then add photos and videos and let the customer sign.'
              )}
            </p>
          {:else if media.length === 0}<p class="hint">{L('还没有照片和视频。', 'No photos or videos yet.')}</p>{/if}
          <ul class="media">
            {#each media as it (it._id)}
              <li>
                <button
                  type="button"
                  class="open"
                  aria-label={it.kind === 'video' ? L('播放视频', 'Play video') : L('看大图', 'Open photo')}
                  on:click={() => {
                    openMedia(it)
                  }}
                >
                  <img src={it.thumb} alt="" />{#if it.kind === 'video'}<span class="play">▶</span>{/if}</button
                >
                <span class="by">{nameOf(staff, it.actor)} · {time(it.createdOn ?? it.modifiedOn)}</span>
                {#if editable}<button type="button" class="danger" disabled={busy} on:click={() => removeMedia(it)}
                    >{L('删除', 'Delete')}</button
                  >{/if}
              </li>
            {/each}
          </ul>
        </section>

        {#if item !== undefined}
          <section>
            <h3>{L('顾客签名', 'Customer signature')}</h3>
            {#if item.signature !== null}
              <img class="signature" src={item.signature.image} alt={item.signature.name} />
              <p>{item.signature.name} · {time(item.signature.at)}</p>
            {:else if signing}
              <div class="sign">
                <p class="hint">
                  {L('顾客用手指、笔或鼠标在框里签。', 'Sign in the box with a finger, pen or mouse.')}
                </p>
                <SignaturePad bind:this={pad} bind:empty={emptyPad} label={L('签名框', 'Signature field')} />
                <label class="field"
                  ><span>{L('签名人名字', 'Name of the person signing')} *</span><input
                    bind:value={signer}
                    maxlength="80"
                    autocomplete="off"
                  /></label
                >
                <label class="check"
                  ><input type="checkbox" bind:checked={agreed} />{L(
                    '顾客看过上面的内容，确认没有问题',
                    'The customer has read the above and agrees'
                  )}</label
                >
                <div class="buttons">
                  <button
                    type="button"
                    class="main"
                    disabled={busy || dirty || emptyPad || !agreed || signer.trim() === ''}
                    on:click={sign}>{L('确认签名', 'Confirm signature')}</button
                  >
                  <button
                    type="button"
                    disabled={busy}
                    on:click={() => {
                      pad.clear()
                    }}>{L('重写', 'Clear')}</button
                  >
                  <button
                    type="button"
                    disabled={busy}
                    on:click={() => {
                      signing = false
                    }}>{L('不签了', 'Cancel')}</button
                  >
                </div>
                {#if error !== ''}<p class="error">{error}</p>{/if}
              </div>
            {:else}
              <p class="hint">{L('还没有签名。签名后内容会锁住。', 'Not signed yet. Signing locks the work order.')}</p>
              {#if mine}
                <div>
                  <button
                    type="button"
                    class="main"
                    disabled={busy || dirty || item.work === ''}
                    on:click={() => {
                      signing = true
                      emptyPad = true
                    }}>{L('让顾客签名', 'Let the customer sign')}</button
                  >
                </div>
                {#if dirty}<p class="hint">{L('请先保存再签名。', 'Save first, then sign.')}</p>
                {:else if item.work === ''}<p class="hint">
                    {L('请先写“做了什么”。', 'Fill in "Work done" first.')}
                  </p>{/if}
              {/if}
            {/if}
            {#each item.voided as old}<p class="hint">
                {L(
                  `${old.name} 在 ${time(old.at)} 的签名已作废，${nameOf(staff, old.openedBy)} 在 ${time(old.openedAt)} 解锁。`,
                  `The signature of ${old.name} from ${time(old.at)} is void; ${nameOf(staff, old.openedBy)} unlocked it on ${time(old.openedAt)}.`
                )}
              </p>{/each}
          </section>
        {/if}

        {#if mails.length > 0}
          <section>
            <h3>{L('发送记录', 'Email log')}</h3>
            <ul class="log">
              {#each mails as mail (mail._id)}<li>
                  <span class="hint">{time(mail.at)} · {nameOf(staff, mail.actor)}</span>
                  {#each mail.to as to}<div>
                      {to.name}{to.name === to.email ? '' : ` (${to.email})`} · {mailState(to.state)}
                    </div>{/each}
                </li>{/each}
            </ul>
          </section>
        {/if}
      </div>
    </div>
    {#if editable && (dirty || id === undefined || done !== '')}
      <footer>
        <button type="button" class="main" disabled={busy || !dirty} on:click={save}
          >{busy ? L('请稍等', 'Please wait') : L('保存', 'Save')}</button
        >
        <span role="status">{dirty ? L('还没保存', 'Not saved yet') : done}</span>
      </footer>
    {/if}
  {/if}
</div>

<style>
  .detail {
    display: grid;
    gap: 0.85rem;
    max-width: 78rem;
    min-width: 0;
    color: var(--theme-text);
  }
  header,
  .heading,
  .tools,
  .buttons {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex-wrap: wrap;
  }
  header,
  .heading {
    justify-content: space-between;
  }
  h2,
  h3,
  p,
  ul,
  dl {
    margin: 0;
    padding: 0;
  }
  h2 {
    font-size: 1.35rem;
    color: var(--theme-heading);
    overflow-wrap: anywhere;
  }
  h3 {
    font-size: 1rem;
    color: var(--theme-heading);
  }
  .columns {
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
    gap: 0.85rem;
    align-items: start;
  }
  .column {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
  }
  section {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 1rem;
    background: var(--theme-surface);
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }
  .wide {
    grid-column: 1 / -1;
  }
  .fields label,
  .field {
    display: grid;
    gap: 0.3rem;
    align-content: start;
    min-width: 0;
  }
  .fields span,
  .field span,
  dt,
  .hint,
  .by {
    color: var(--theme-muted);
  }
  input:not([type='checkbox']),
  select,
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
  .text {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.4rem 1rem;
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--theme-heading);
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 2.25rem;
    cursor: pointer;
  }
  .check input {
    flex: none;
    width: 18px;
    height: 18px;
    accent-color: var(--theme-accent);
  }
  button,
  .upload {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2.5rem;
    padding: 0.35rem 0.9rem;
    box-sizing: border-box;
    border: 1px solid var(--theme-control-border);
    border-radius: 0.4rem;
    background: var(--theme-surface);
    color: var(--theme-heading);
    cursor: pointer;
  }
  button:focus-visible,
  .upload:focus-within {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }
  .main {
    background: var(--theme-accent);
    border-color: var(--theme-accent);
    color: var(--theme-on-accent);
  }
  button:disabled,
  .disabled {
    opacity: 0.55;
    cursor: default;
  }
  .danger,
  .error {
    color: var(--theme-overdue);
  }
  .lock {
    padding: 0.6rem 0.85rem;
    border-radius: 0.4rem;
    background: var(--theme-active-surface);
  }
  .upload {
    position: relative;
    overflow: hidden;
  }
  .upload input {
    position: absolute;
    width: 1px;
    height: 1px;
    min-height: 0;
    opacity: 0;
  }
  .media {
    list-style: none;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(9rem, 100%), 1fr));
    gap: 0.75rem;
  }
  .media li {
    display: grid;
    gap: 0.3rem;
    align-content: start;
    min-width: 0;
  }
  .media .danger {
    justify-self: start;
    min-height: 2rem;
    padding: 0.15rem 0.55rem;
  }
  .open {
    position: relative;
    width: 100%;
    padding: 0;
    aspect-ratio: 16 / 9;
    overflow: hidden;
  }
  .open img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .play {
    position: absolute;
    inset: 0;
    margin: auto;
    width: 2.5rem;
    height: 2.5rem;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: rgb(0 0 0 / 0.6);
    color: #fff;
  }
  .by {
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
  }
  .sign {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
  }
  .signature {
    width: min(100%, 22rem);
    background: #fff;
    border: 1px solid var(--theme-line);
    border-radius: 0.4rem;
  }
  .log {
    list-style: none;
    display: grid;
    gap: 0.6rem;
    overflow-wrap: anywhere;
  }
  footer {
    position: sticky;
    bottom: 0;
    z-index: 4;
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0.75rem 1rem;
    background: var(--theme-surface);
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
    box-shadow: 0 -4px 14px rgb(0 0 0 / 0.08);
  }
  @media (max-width: 900px) {
    .columns {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  /* On a phone the customer gets the whole screen to sign. */
  @media (max-width: 600px) {
    .sign {
      position: fixed;
      inset: 0;
      z-index: 500;
      align-content: center;
      padding: 1rem;
      overflow: auto;
      background: var(--theme-surface);
    }
  }
  @media (max-width: 480px) {
    .fields {
      grid-template-columns: minmax(0, 1fr);
    }
    section {
      padding: 0.85rem;
    }
  }
</style>
