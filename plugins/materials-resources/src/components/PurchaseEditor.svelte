<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import attachment, { type Photo } from '@hcengineering/attachment'
  import { generateId, SortingOrder, type Ref } from '@hcengineering/core'
  import { getPersonByPersonId } from '@hcengineering/contact-resources'
  import {
    compressPicture,
    createQuery,
    getBlobRef,
    getClient,
    proofPicture,
    uploadFile
  } from '@hcengineering/presentation'
  import materials, {
    currentDateInput,
    parseQuantity,
    purchaseIssues,
    purchaseMaterialDeleted,
    type Material,
    type PurchaseIssue,
    type PurchaseLine,
    type PurchaseOrder,
    type PurchasePhotoKind,
    type PurchaseStatus
  } from '@hcengineering/materials'
  import contact, { formatName, type Person } from '@hcengineering/contact'
  import { createEventDispatcher } from 'svelte'
  import { t } from '../trStore'
  import { issueLabel, materialsErrors, photoLabel, purchaseAction, purchaseLabel } from '../purchaseOrders'
  import MaterialsDialog from './MaterialsDialog.svelte'
  import MaterialPicker from './MaterialPicker.svelte'

  export let orderId: Ref<PurchaseOrder> | undefined = undefined
  export let canEdit = false
  export let canDelete = false
  const dispatch = createEventDispatcher()
  const client = getClient()
  const orders = createQuery()
  const photoQuery = createQuery()
  let order: PurchaseOrder | undefined
  let loaded = false
  let number = ''
  let supplier = ''
  let orderDate = currentDateInput()
  let notes = ''
  interface DraftLine {
    id: string
    name: string
    quantity: string
    unitPrice: string
    material?: Ref<Material>
  }
  const draftLines = (items: PurchaseLine[]): DraftLine[] =>
    items.map(({ id, name, quantity, unitPrice, material }) => ({
      id,
      name,
      quantity: String(quantity),
      unitPrice: unitPrice === undefined ? '' : String(unitPrice),
      material
    }))
  const fresh = (): DraftLine => ({ id: generateId(), name: '', quantity: '1', unitPrice: '' })
  let lines = [fresh()]
  let materialsList: Material[] = []
  let materialsLoaded = false
  let photos: Photo[] = []
  let people: Record<string, string> = {}
  let loadedRevision: number | undefined
  let issue: PurchaseIssue = 'wrong'
  let detail = ''
  let showingIssue = false
  let confirmingDelete = false
  let busy = false
  let error = ''
  let success = ''
  const linkText: Record<string, string> = {}
  const newLinks: Record<string, Ref<Material> | undefined> = {}

  createQuery().query(materials.class.Material, {}, (docs) => {
    materialsList = docs
    materialsLoaded = true
  })
  $: availableMaterials = new Set(materialsList.map((material) => material._id))
  let suppliers: string[] = []
  createQuery().query(
    materials.class.PurchaseOrder,
    {},
    (docs) => {
      suppliers = [...new Set(docs.map((doc) => doc.supplier.trim()).filter((name) => name !== ''))].sort()
    },
    { projection: { supplier: 1 } }
  )
  $: hasReceiptPhoto = photos.some((photo) => photo.description === 'receipt')
  // A line typed without picking from the list is still linked when its text is exactly one material's code or name.
  function exactMaterial (text: string): Ref<Material> | undefined {
    const wanted = text.normalize('NFKC').trim().toLocaleLowerCase()
    if (wanted === '') return undefined
    const found = materialsList.filter(
      (item) =>
        item.code.normalize('NFKC').trim().toLocaleLowerCase() === wanted ||
        item.name.normalize('NFKC').trim().toLocaleLowerCase() === wanted
    )
    return found.length === 1 ? found[0]._id : undefined
  }
  $: unresolvedMaterial =
    materialsLoaded && order?.lines.some((line) => purchaseMaterialDeleted(line, availableMaterials)) === true
  $: if (orderId !== undefined) {
    orders.query(materials.class.PurchaseOrder, { _id: orderId }, ([result]) => {
      order = result
      loaded = true
      if (result !== undefined && result.revision !== loadedRevision) {
        loadedRevision = result.revision
        number = result.number
        supplier = result.supplier
        orderDate = result.orderDate
        notes = result.notes
        lines = draftLines(result.lines)
        void actorNames(result)
      }
    })
    photoQuery.query(
      attachment.class.Photo,
      { attachedTo: orderId },
      (docs) => {
        photos = docs
      },
      { sort: { createdOn: SortingOrder.Ascending } }
    )
  }
  $: editable = canEdit && (orderId === undefined || (order !== undefined && order.status !== 'received'))
  $: dirty =
    order !== undefined &&
    (number !== order.number ||
      supplier !== order.supplier ||
      orderDate !== order.orderDate ||
      notes !== order.notes ||
      JSON.stringify(lines) !== JSON.stringify(draftLines(order.lines)))
  $: categories = (
    showingIssue || order?.history.some((event) => event.status === 'problem') === true
      ? ['purchase', 'receipt', 'problem']
      : ['purchase', 'receipt']
  ) as PurchasePhotoKind[]

  async function actorNames (target: PurchaseOrder): Promise<void> {
    const actors = [...new Set(target.history.map((event) => event.actor))]
    try {
      const rows = await client.findAll(contact.class.Person, { personUuid: { $in: actors } })
      people = Object.fromEntries(
        rows.flatMap((person: Person) =>
          person.personUuid === undefined ? [] : [[person.personUuid, formatName(person.name)]]
        )
      )
      // The creator's social identity is available even when a person UUID lookup has no row.
      if (people[actors[0]] === undefined) {
        const creator = await getPersonByPersonId(target.createdBy ?? target.modifiedBy)
        if (creator !== null) people = { ...people, [actors[0]]: formatName(creator.name) }
      }
    } catch {}
  }

  async function execute (op: string, fields: Record<string, unknown>): Promise<boolean> {
    if (busy) return false
    busy = true
    error = ''
    success = ''
    try {
      const result = await purchaseAction(op, { id: orderId, revision: order?.revision, ...fields })
      if (result.error !== undefined) {
        error = materialsErrors[result.error] ?? '操作失败，请重试'
        return false
      }
      if (op === 'save') {
        orderId = result.id
        success = '采购单已保存'
      }
      return true
    } catch {
      error = '操作失败，请重试'
      return false
    } finally {
      busy = false
    }
  }

  async function save (): Promise<void> {
    const input: PurchaseLine[] = []
    for (const line of lines) {
      if (line.name.trim() === '' && line.unitPrice.trim() === '') continue // left blank: no material line
      const quantity = parseQuantity(line.quantity)
      const unitPrice = line.unitPrice.trim() === '' ? undefined : Number(line.unitPrice)
      if (
        line.name.trim() === '' ||
        quantity === undefined ||
        quantity <= 0 ||
        (unitPrice !== undefined && (!Number.isFinite(unitPrice) || unitPrice < 0))
      ) {
        error = '请检查必填项和数字'
        return
      }
      input.push({
        id: line.id,
        name: line.name,
        material: line.material ?? exactMaterial(line.name),
        quantity,
        unitPrice
      })
    }
    await execute('save', { number, supplier, orderDate, notes, lines: input })
  }

  async function status (next: PurchaseStatus): Promise<void> {
    if (await execute('status', { status: next, issue, detail })) showingIssue = false
  }

  async function upload (files: FileList | null, category: PurchasePhotoKind): Promise<void> {
    if (busy || files === null || files.length === 0) return
    busy = true
    error = ''
    try {
      for (const picked of Array.from(files)) {
        if (!picked.type.startsWith('image/')) throw new Error()
        const file = await compressPicture(picked, proofPicture)
        const { uuid } = await uploadFile(file)
        const result = await purchaseAction('photo', {
          id: orderId,
          category,
          photo: { file: uuid, name: file.name, type: file.type, size: file.size, lastModified: file.lastModified }
        })
        if (result.error !== undefined) throw new Error()
      }
    } catch {
      error = '图片上传失败，请重试'
    } finally {
      busy = false
    }
  }

  async function remove (): Promise<void> {
    if (await execute('delete', {})) dispatch('close')
  }
</script>

<MaterialsDialog
  title={orderId === undefined ? $t('新建采购单') : $t('采购单') + ' · ' + (order?.number ?? '')}
  {busy}
  on:close={() => dispatch('close')}
>
  {#if confirmingDelete}
    <p>{$t('确定删除这张采购单吗？')}</p>
    {#if order?.lines.some((line) => line.stockedOn !== undefined)}
      <p>{$t('已入库的库存不会扣回，如需要请手动出库')}</p>
    {/if}
    <div class="actions">
      <button class="material-button" disabled={busy} on:click={() => (confirmingDelete = false)}>{$t('取消')}</button>
      <button class="material-button material-primary" disabled={busy} on:click={remove}>{$t('确认删除')}</button>
    </div>
  {:else if orderId !== undefined && order === undefined}
    <p>{loaded ? $t('这条记录已不存在') : $t('加载中')}</p>
  {:else}
    {#if order !== undefined}<p class="status">
        {$t(purchaseLabel[order.status])}
        {#if order.source === 'historical'}
          · {$t('历史导入')}
          {#if order.originalStatus}
            · {$t('原始状态')} {order.originalStatus}{/if}{/if}
      </p>{/if}
    <form on:submit|preventDefault={save}>
      <fieldset disabled={busy || !editable}>
        <div class="fields">
          <label>{$t('采购单号')} <input required maxlength="150" bind:value={number} /></label>
          <label>{$t('供应商')} <input maxlength="500" list="purchase-suppliers" bind:value={supplier} /></label>
          <datalist id="purchase-suppliers"
            >{#each suppliers as name}<option value={name}></option>{/each}</datalist
          >
          <label>{$t('下单日期')} <input type="date" required bind:value={orderDate} /></label>
          <label>{$t('备注')} <textarea rows="2" maxlength="5000" bind:value={notes}></textarea></label>
        </div>
        {#if editable}
          <h3>{$t('物料行')}</h3>
          <small>{$t('物料可以不填；不填的采购单会一直显示未入库')}</small>
          {#each lines as line, i (line.id)}
            <div class="line">
              <div>
                <MaterialPicker
                  items={materialsList}
                  value={line.name}
                  linked={line.material}
                  on:change={(event) => {
                    lines[i].name = event.detail
                    lines[i].material = undefined
                  }}
                  on:select={(event) => {
                    lines[i].name = event.detail.name
                    lines[i].material = event.detail._id
                  }}
                />
                {#if materialsLoaded && purchaseMaterialDeleted(line, availableMaterials)}
                  <small>{$t('（物料已删除）')}</small>
                {/if}
              </div>
              <label>{$t('数量')} <input required inputmode="decimal" bind:value={line.quantity} /></label>
              <label>{$t('单价')} <input inputmode="decimal" bind:value={line.unitPrice} /></label>
              <button
                type="button"
                class="material-button"
                on:click={() => (lines = lines.filter((item) => item.id !== line.id))}>{$t('移除')}</button
              >
            </div>
          {/each}
          <div class="actions">
            <button
              class="material-button"
              type="button"
              disabled={lines.length >= 200}
              on:click={() => (lines = [...lines, fresh()])}>{$t('添加物料行')}</button
            >
            <button class="material-button material-primary" type="submit">{$t('保存')}</button>
          </div>
        {/if}
      </fieldset>
    </form>

    {#if orderId === undefined}<p>{$t('保存采购单后可以上传照片')}</p>{/if}
    {#if order !== undefined}
      {#if !editable || order.status === 'received'}
        <h3>{$t('物料行')}</h3>
        {#each order.lines as line (line.id)}
          {@const materialDeleted = materialsLoaded && purchaseMaterialDeleted(line, availableMaterials)}
          {@const newLink = newLinks[line.id]}
          <div class="received-line">
            <span
              >{line.name}{materialDeleted ? $t('（物料已删除）') : ''} · {line.quantity}
              {line.unit ?? ''}{line.unitPrice === undefined ? '' : ' × ' + line.unitPrice}</span
            >
            <span
              >{$t(
                line.stockedOn !== undefined ? '已入库' : order.status === 'received' ? '到货未入库' : '未到货'
              )}</span
            >
            {#if order.status === 'received' && line.stockedOn === undefined && canEdit && order.source !== 'historical'}
              {#if !materialDeleted}
                <MaterialPicker
                  items={materialsList}
                  value={linkText[line.id] ?? ''}
                  linked={newLinks[line.id]}
                  on:change={(event) => {
                    linkText[line.id] = event.detail
                    newLinks[line.id] = undefined
                  }}
                  on:select={(event) => {
                    linkText[line.id] = event.detail.name
                    newLinks[line.id] = event.detail._id
                  }}
                />
              {/if}
              <button
                class="material-button"
                disabled={busy ||
                  !materialsLoaded ||
                  materialDeleted ||
                  newLink === undefined ||
                  !availableMaterials.has(newLink)}
                on:click={() => execute('stockLine', { line: line.id, material: newLinks[line.id] })}
                >{$t('入库')}</button
              >
            {/if}
          </div>
        {/each}
      {:else}
        <p>{$t('物料行')} · {$t('未到货')}</p>
      {/if}
      {#if order.source !== 'historical'}
        <div class="photos">
          {#each categories as category}
            <section>
              <h3>{$t(photoLabel[category])}</h3>
              <div class="thumbnails">
                {#each photos.filter((photo) => photo.description === category) as photo (photo._id)}
                  {#await getBlobRef(photo.file, photo.name) then image}
                    <a href={image.src} target="_blank" rel="noreferrer"><img src={image.src} alt={photo.name} /></a>
                  {/await}
                {/each}
              </div>
              {#if canEdit}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={busy}
                  aria-label={$t(photoLabel[category])}
                  on:change={(event) => {
                    void upload(event.currentTarget.files, category)
                    event.currentTarget.value = ''
                  }}
                />
              {/if}
            </section>
          {/each}
        </div>
      {/if}
      {#if canEdit && order.status !== 'received'}
        {#if dirty}<p>{$t('请先保存采购单的改动')}</p>{/if}
        {#if showingIssue}
          <div class="fields">
            <label
              >{$t('问题原因')}<select bind:value={issue}
                >{#each purchaseIssues as value}<option {value}>{$t(issueLabel[value])}</option>{/each}</select
              ></label
            >
            <label>{$t('说明')}<textarea rows="2" maxlength="5000" bind:value={detail}></textarea></label>
          </div>
        {/if}
        <div class="actions">
          {#if order.status === 'ordered' || order.status === 'problem'}
            <button class="material-button" disabled={busy || dirty} on:click={() => status('shipping')}
              >{$t('标为发货中')}</button
            >
          {/if}
          {#if order.status === 'shipping' || order.status === 'problem'}
            <button
              class="material-button"
              disabled={busy || dirty || !materialsLoaded || unresolvedMaterial || (!hasReceiptPhoto && !canDelete)}
              on:click={() => status('received')}
              >{$t(hasReceiptPhoto || !canDelete ? '标为已收到' : '确认收货（无照片）')}</button
            >
            {#if !hasReceiptPhoto && !canDelete}<small>{$t('请先上传至少一张签收照片')}</small>{/if}
          {/if}
          {#if order.status !== 'problem'}
            <button
              class="material-button"
              disabled={busy || dirty}
              on:click={() => (showingIssue ? status('problem') : (showingIssue = true))}>{$t('标为问题件')}</button
            >
          {/if}
        </div>
      {/if}
      <details>
        <summary>{$t('状态记录')}</summary>
        <ul>
          {#each order.history as event}
            <li>
              {new Date(event.time).toLocaleString()} · {people[event.actor] ?? event.actor} · {$t(
                purchaseLabel[event.status]
              )}
              {#if event.issue !== undefined}
                · {$t(issueLabel[event.issue])} · {event.detail}{/if}
              {#if event.noPhoto === true}
                · {$t('无签收照片')}{/if}
            </li>
          {/each}
        </ul>
      </details>
      {#if canDelete}
        <div class="actions">
          <button class="material-button" disabled={busy} on:click={() => (confirmingDelete = true)}
            >{$t('删除采购单')}</button
          >
        </div>
      {/if}
    {/if}
  {/if}
  {#if error}<p class="error" role="alert">{$t(error)}</p>{/if}
  {#if success}<p role="status">{$t(success)}</p>{/if}
</MaterialsDialog>

<style>
  fieldset {
    padding: 0;
    border: 0;
    margin: 0;
    min-width: 0;
  }
  .fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.6rem;
  }
  label {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
  }
  input,
  select,
  textarea {
    color: inherit;
    background: var(--theme-button-default);
    border: 1px solid var(--theme-button-border);
    border-radius: 0.35rem;
    padding: 0.4rem;
    font: inherit;
    min-width: 0;
  }
  .line,
  .received-line {
    display: grid;
    grid-template-columns: minmax(9rem, 2fr) 1fr 1fr auto;
    gap: 0.55rem;
    margin: 0.6rem 0;
    align-items: end;
  }
  .received-line {
    border-bottom: 1px solid var(--theme-divider-color);
    padding-bottom: 0.4rem;
    align-items: center;
  }
  .actions {
    display: flex;
    gap: 0.55rem;
    justify-content: flex-end;
    flex-wrap: wrap;
    margin: 0.8rem 0;
  }
  .photos {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
    margin: 1rem 0;
  }
  .thumbnails {
    display: flex;
    gap: 0.3rem;
    flex-wrap: wrap;
  }
  img {
    width: 4rem;
    height: 4rem;
    object-fit: cover;
    border-radius: 0.3rem;
  }
  h3 {
    margin: 0.65rem 0 0.4rem;
    font-size: 1rem;
  }
  .error {
    color: var(--theme-error-color);
  }
  .status {
    font-weight: 600;
  }
  @media (max-width: 550px) {
    .line,
    .received-line {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
