<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import attachment, { type Photo } from '@hcengineering/attachment'
  import { generateId, SortingOrder, type OperationDomain, type Ref } from '@hcengineering/core'
  import { createQuery, getClient } from '@hcengineering/presentation'
  import materials, {
    currentDateInput,
    defaultPriceCurrency,
    maxQuotationParts,
    quotationCategories,
    quoteTotals,
    type Material,
    type Quotation,
    type QuotationCategory,
    type QuotationCompany,
    type QuotationLine,
    type QuotationSigner
  } from '@hcengineering/materials'
  import { createEventDispatcher, onMount } from 'svelte'
  import { chinese, t } from '../trStore'
  import { materialsErrors } from '../purchaseOrders'
  import { exportQuotationExcel, exportQuotationPdf, openQuotationPrintWindow } from '../quotationExports'
  import MaterialsDialog from './MaterialsDialog.svelte'
  import MaterialPicker from './MaterialPicker.svelte'
  import QuotationCustomerPicker from './QuotationCustomerPicker.svelte'
  import QuotationLinePhoto from './QuotationLinePhoto.svelte'

  export let quoteId: Ref<Quotation> | undefined = undefined
  export let canEdit: boolean
  export let seed: Material[] = []
  const dispatch = createEventDispatcher()
  const client = getClient()
  const categoryLabels: Record<QuotationCategory, string> = {
    PARTS: '零件',
    TRADING: '贸易',
    MANUFACTURING: '制造',
    SERVICE: '服务'
  }
  type Draft = Omit<QuotationLine, 'quantity' | 'unitPrice'> & { quantity: string, unitPrice: string }
  let quote: Quotation | undefined
  let loading = true
  let saving = false
  let error = ''
  let saved = false
  let form: HTMLFormElement
  let materialsList: Material[] = []
  let pictures = new Map<Ref<Material>, Photo[]>()
  let activePhotoKey = ''
  let currency = seed.find((item) => item.referencePrice !== undefined)?.referenceCurrency ?? defaultPriceCurrency
  let category: QuotationCategory | '' = ''
  let fields = {
    customer: '',
    contact: '',
    customerAddress: '',
    customerPhone: '',
    customerFax: '',
    quoteDate: currentDateInput(),
    yourRef: '',
    cc: '',
    from: '',
    validity: '',
    deliveryTerm: '',
    paymentTerm: '',
    notes: ''
  }
  const newLine = (kind: 'free' | 'kit'): Draft => ({
    id: generateId(),
    kind,
    code: '',
    name: '',
    quantity: '1',
    unitPrice: '',
    uom: 'UNIT',
    ...(kind === 'kit' ? { parts: [{ id: generateId(), code: '' }] } : {})
  })
  function fromMaterial (item: Material): Draft {
    const referenceCurrency = item.referenceCurrency ?? defaultPriceCurrency
    return {
      id: generateId(),
      kind: 'material',
      material: item._id,
      code: item.code,
      name: item.name,
      uom: 'UNIT',
      quantity: '1',
      referencePrice: item.referencePrice,
      referenceCurrency,
      unitPrice: item.referencePrice !== undefined && referenceCurrency === currency ? String(item.referencePrice) : ''
    }
  }
  let lines: Draft[] = seed.map(fromMaterial)
  const photoQuery = createQuery()
  createQuery().query(materials.class.Material, {}, (docs) => {
    materialsList = docs
  })
  $: linked = [
    ...new Set(
      lines
        .flatMap((line) => [line.material, ...(line.parts ?? []).map((part) => part.material)])
        .filter((id): id is Ref<Material> => id !== undefined)
    )
  ].sort()
  $: photoKey = linked.join(',')
  $: if (linked.length > 0) {
    const key = photoKey
    photoQuery.query(
      attachment.class.Photo,
      { attachedTo: { $in: linked } },
      (docs) => {
        const map = new Map<Ref<Material>, Photo[]>()
        for (const photo of docs) {
          const id = photo.attachedTo as Ref<Material>
          const prior = map.get(id) ?? []
          prior.push(photo)
          map.set(id, prior)
        }
        pictures = map
        activePhotoKey = key
      },
      { sort: { createdOn: SortingOrder.Ascending, _id: SortingOrder.Ascending } }
    )
  }
  $: photosReady = linked.length === 0 || activePhotoKey === photoKey
  const fileOf = (
    item: { photo?: string | null, material?: Ref<Material> },
    all: Map<Ref<Material>, Photo[]>
  ): string | null =>
    item.photo === undefined
      ? item.material === undefined
        ? null
        : (all.get(item.material)?.[0]?.file ?? null)
      : item.photo
  $: amounts = lines.map((line) => ({
    ...line,
    quantity: Number(line.quantity),
    unitPrice: Number(line.unitPrice),
    photo: line.kind === 'material' ? fileOf(line, pictures) : undefined,
    parts: line.parts?.map((part) => ({ ...part, photo: fileOf(part, pictures) }))
  }))
  $: totals = quoteTotals(amounts, quote?.discount)
  $: numberFormat = new Intl.NumberFormat($chinese ? 'zh' : 'en', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })

  function useSaved (doc: Quotation): void {
    quote = doc
    quoteId = doc._id
    currency = doc.currency
    category = doc.category ?? ''
    fields = {
      customer: doc.customer,
      contact: doc.contact,
      customerAddress: doc.customerAddress ?? '',
      customerPhone: doc.customerPhone ?? '',
      customerFax: doc.customerFax ?? '',
      quoteDate: doc.quoteDate,
      yourRef: doc.yourRef ?? '',
      cc: doc.cc ?? '',
      from: doc.from ?? '',
      validity: doc.validity ?? doc.validDays + ' days',
      deliveryTerm: doc.deliveryTerm ?? '',
      paymentTerm: doc.paymentTerm ?? '',
      notes: doc.notes
    }
    lines = doc.lines.map((line) => ({
      ...line,
      kind: line.kind ?? (line.material === undefined ? 'free' : 'material'),
      uom: line.uom ?? 'UNIT',
      photo: line.photo ?? null,
      quantity: String(line.quantity),
      unitPrice: String(line.unitPrice)
    }))
  }

  onMount(() => {
    void load()
  })
  async function load (): Promise<void> {
    try {
      if (quoteId !== undefined) {
        const doc = await client.findOne(materials.class.Quotation, { _id: quoteId })
        if (doc === undefined) {
          error = '这条记录已不存在'
          return
        }
        useSaved(doc)
      } else {
        const { value } = await client.domainRequest<{ company?: QuotationCompany, signer?: QuotationSigner }>(
          'materials-quotation-settings' as OperationDomain,
          { op: 'read' }
        )
        fields = { ...fields, from: value.signer?.name ?? '', notes: value.company?.defaultNote ?? '' }
      }
    } catch {
      error = '操作失败，请重试'
    } finally {
      loading = false
    }
  }

  function setPart (index: number, partIndex: number, item: NonNullable<Draft['parts']>[number]): void {
    const parts = lines[index].parts
    if (parts !== undefined) {
      parts[partIndex] = item
      lines[index].parts = parts
    }
  }

  function move (index: number, by: number): void {
    const next = [...lines]
    const [line] = next.splice(index, 1)
    next.splice(index + by, 0, line)
    lines = next
  }

  async function output (kind: 'save' | 'excel' | 'pdf'): Promise<void> {
    if (saving || loading || (canEdit && (lines.length === 0 || !photosReady || !form.reportValidity()))) return
    let popup: Window | undefined
    if (kind === 'pdf') {
      popup = openQuotationPrintWindow() ?? undefined
      if (popup === undefined) {
        error = '请允许打开打印窗口'
        return
      }
    }
    error = ''
    saved = false
    saving = true
    try {
      let document = quote
      if (canEdit) {
        const { value } = await client.domainRequest<{ quote?: Quotation, error?: string }>(
          'materials-quotation' as OperationDomain,
          {
            ...fields,
            id: quoteId,
            revision: quote?.revision,
            category,
            currency,
            lines: amounts,
            validDays: quote?.validDays ?? 30,
            discount: quote?.discount,
            status: quote?.status ?? 'draft'
          }
        )
        if (value.quote === undefined) {
          error = materialsErrors[value.error ?? ''] ?? '操作失败，请重试'
          popup?.close()
          return
        }
        document = value.quote
        useSaved(document)
        saved = true
      }
      if (document !== undefined) {
        if (kind === 'pdf' && popup !== undefined) await exportQuotationPdf(document, popup, $t, $chinese)
        if (kind === 'excel') exportQuotationExcel(document, $t)
      }
    } catch {
      popup?.close()
      error = '操作失败，请重试'
    } finally {
      saving = false
    }
  }
</script>

<MaterialsDialog title={quote?.number ?? $t('导出报价单')} busy={saving} on:close={() => dispatch('close')}>
  {#if loading}<p>{$t('加载中')}</p>
  {:else if quoteId === undefined || quote !== undefined}
    <form bind:this={form} on:submit|preventDefault={() => output('save')}>
      <fieldset disabled={saving || !canEdit}>
        {#if canEdit}<QuotationCustomerPicker
            on:select={(event) => {
              fields = {
                ...fields,
                customer: event.detail.customer,
                contact: event.detail.contact,
                customerAddress: event.detail.address,
                customerPhone: event.detail.phone,
                customerFax: event.detail.fax
              }
            }}
          />{/if}
        <div class="fields">
          <label>{$t('客户名称')}<input required maxlength="500" bind:value={fields.customer} /></label>
          <label>{$t('联系人')}<input maxlength="500" bind:value={fields.contact} /></label>
          <label
            >{$t('报价类别')}<select
              required={quoteId === undefined}
              disabled={quoteId !== undefined}
              bind:value={category}
            >
              <option value="">{$t('请选择')}</option>
              {#each quotationCategories as value}<option {value}>{$t(categoryLabels[value])}</option>{/each}
            </select></label
          >
          <label class="wide"
            >{$t('客户地址')}<textarea rows="3" maxlength="1500" bind:value={fields.customerAddress}></textarea></label
          >
          <label>{$t('电话')}<input maxlength="150" bind:value={fields.customerPhone} /></label>
          <label>{$t('传真')}<input maxlength="150" bind:value={fields.customerFax} /></label>
          <label
            >{$t('日期')}<input
              required
              type="date"
              bind:value={fields.quoteDate}
              min={quote?.category === undefined ? undefined : quote.year + '-01-01'}
              max={quote?.category === undefined ? undefined : quote.year + '-12-31'}
            /></label
          >
          <label>{$t('客户参考号')}<input maxlength="500" bind:value={fields.yourRef} /></label>
          <label>{$t('做单人')}<input maxlength="500" bind:value={fields.from} /></label>
          <label>{$t('抄送')}<input maxlength="500" bind:value={fields.cc} /></label>
          <label>{$t('币种')}<input required maxlength="3" pattern={'[A-Za-z]{3}'} bind:value={currency} /></label>
        </div>

        <h3>{$t('物料行')}</h3>
        {#each lines as line, index (line.id)}
          <article class="line">
            <div class="line-heading">
              <strong
                >{index + 1}. {$t(line.kind === 'kit' ? '套件行' : line.kind === 'free' ? '自由行' : '物料')}</strong
              >
              {#if line.optional}<small>{$t('可选项')}</small>{/if}
              {#if canEdit}<div class="buttons">
                  <button
                    type="button"
                    class="material-button"
                    disabled={index === 0}
                    aria-label={$t('上移')}
                    on:click={() => {
                      move(index, -1)
                    }}>↑</button
                  >
                  <button
                    type="button"
                    class="material-button"
                    disabled={index === lines.length - 1}
                    aria-label={$t('下移')}
                    on:click={() => {
                      move(index, 1)
                    }}>↓</button
                  >
                  <button
                    type="button"
                    class="material-button"
                    on:click={() => (lines = lines.filter((item) => item.id !== line.id))}>{$t('移除')}</button
                  >
                </div>{/if}
            </div>
            <div class="line-fields">
              {#if line.kind === 'material'}
                <label>{$t('编号')}<input maxlength="200" bind:value={line.code} /></label>
                {#if line.material !== undefined}
                  <QuotationLinePhoto
                    pictures={pictures.get(line.material) ?? []}
                    photo={line.photo}
                    name={line.name}
                    on:change={(event) => {
                      lines[index].photo = event.detail
                    }}
                  />
                {/if}
              {/if}
              <label class="description"
                >{$t(line.kind === 'material' ? '名称' : '描述')}
                <textarea required rows="2" maxlength="500" bind:value={line.name}></textarea></label
              >
              <label
                >{$t('数量')}<input
                  type="number"
                  min="0.001"
                  max="100000"
                  step="0.001"
                  required
                  value={line.quantity}
                  on:input={(event) => (lines[index].quantity = event.currentTarget.value)}
                /></label
              >
              <label>{$t('单位')}<input required maxlength="24" bind:value={line.uom} /></label>
              <label
                >{$t('单价')}<input
                  type="number"
                  min="0"
                  max="1000000"
                  step="0.01"
                  required
                  value={line.unitPrice}
                  on:input={(event) => (lines[index].unitPrice = event.currentTarget.value)}
                />
                {#if line.referencePrice !== undefined && (Number(line.unitPrice) !== line.referencePrice || line.unitPrice === '' || currency.toUpperCase() !== line.referenceCurrency)}
                  <small>{$t('默认价格')} · {line.referenceCurrency} {numberFormat.format(line.referencePrice)}</small>
                {/if}
              </label>
              <span class="amount"
                ><small>{$t('小计')}</small>
                {line.unitPrice !== '' && Number(line.unitPrice) === 0
                  ? $t('赠送')
                  : numberFormat.format(totals.amounts[index])}</span
              >
            </div>
            {#if line.kind === 'kit' && line.parts !== undefined}
              <div class="parts">
                {#each line.parts as part, partIndex (part.id)}
                  <div class="part">
                    <span>{String.fromCharCode(97 + partIndex)})</span>
                    <div>
                      <MaterialPicker
                        items={materialsList}
                        linked={part.material}
                        value={part.code}
                        required
                        on:change={(event) => {
                          setPart(index, partIndex, { id: part.id, code: event.detail, photo: null })
                        }}
                        on:select={(event) => {
                          setPart(index, partIndex, {
                            id: part.id,
                            code: event.detail.code,
                            material: event.detail._id
                          })
                        }}
                      />
                    </div>
                    {#if part.material !== undefined}
                      <QuotationLinePhoto
                        pictures={pictures.get(part.material) ?? []}
                        photo={part.photo}
                        name={part.code}
                        on:change={(event) => {
                          setPart(index, partIndex, { ...part, photo: event.detail })
                        }}
                      />
                    {/if}
                    {#if canEdit}<button
                        type="button"
                        class="material-button"
                        disabled={line.parts.length <= 1}
                        on:click={() => {
                          lines[index].parts = line.parts?.filter((row) => row.id !== part.id)
                        }}>{$t('移除')}</button
                      >{/if}
                  </div>
                {/each}
                {#if canEdit}<button
                    type="button"
                    class="material-button"
                    disabled={line.parts.length >= maxQuotationParts}
                    on:click={() => {
                      lines[index].parts = [...(line.parts ?? []), { id: generateId(), code: '' }]
                    }}>{$t('添加子项')}</button
                  >{/if}
              </div>
            {/if}
          </article>
        {/each}
        {#if canEdit}
          <div class="buttons">
            <button
              type="button"
              class="material-button"
              disabled={lines.length >= 200}
              on:click={() => (lines = [...lines, newLine('free')])}>{$t('加自由行')}</button
            >
            <button
              type="button"
              class="material-button"
              disabled={lines.length >= 200}
              on:click={() => (lines = [...lines, newLine('kit')])}>{$t('加套件行')}</button
            >
          </div>
        {/if}
        <div class="fields terms">
          <label>{$t('有效期')}<input maxlength="500" bind:value={fields.validity} /></label>
          <label>{$t('交货条款')}<input maxlength="500" bind:value={fields.deliveryTerm} /></label>
          <label>{$t('付款条款')}<input maxlength="500" bind:value={fields.paymentTerm} /></label>
          <label class="wide"
            >{$t('备注')}<textarea rows="4" maxlength="5000" bind:value={fields.notes}></textarea></label
          >
        </div>
      </fieldset>
      <div class="actions">
        <strong>{$t('合计')} {currency.toUpperCase()} {numberFormat.format(totals.total)}</strong>
        <div class="buttons">
          {#if canEdit}<button
              class="material-button"
              type="submit"
              disabled={saving || !photosReady || lines.length === 0}>{$t('只保存')}</button
            >{/if}
          <button
            class="material-button"
            type="button"
            disabled={saving || !photosReady || lines.length === 0}
            on:click={() => output('excel')}>{$t('导出 Excel')}</button
          >
          <button
            class="material-button material-primary"
            type="button"
            disabled={saving || !photosReady || lines.length === 0}
            on:click={() => output('pdf')}>{$t('生成 PDF')}</button
          >
        </div>
      </div>
    </form>
  {/if}
  {#if error}<p class="error" role="alert">{$t(error)}</p>{/if}
  {#if saved}<p role="status">{$t('报价单已保存')}</p>{/if}
</MaterialsDialog>

<style>
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.65rem;
  }
  .wide {
    grid-column: 1 / -1;
  }
  label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
    align-content: start;
  }
  input,
  select,
  textarea {
    font: inherit;
    color: inherit;
    border: 1px solid var(--theme-button-border);
    background: var(--theme-button-default);
    border-radius: 0.35rem;
    padding: 0.4rem;
    min-width: 0;
  }
  select option {
    background: var(--theme-surface);
  }
  h3 {
    font-size: 1rem;
    margin: 1rem 0 0.35rem;
  }
  .line {
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.55rem;
    padding: 0.65rem;
    margin-bottom: 0.55rem;
  }
  .line-heading,
  .buttons,
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    align-items: center;
  }
  .line-heading {
    justify-content: space-between;
    margin-bottom: 0.6rem;
  }
  .line-fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 0.9fr)) minmax(0, 2fr) repeat(3, minmax(0, 0.65fr)) auto;
    align-items: start;
    gap: 0.5rem;
  }
  .amount {
    text-align: right;
    white-space: nowrap;
  }
  small {
    display: block;
    color: var(--theme-caption-color);
  }
  .terms {
    margin-top: 1rem;
  }
  .parts {
    padding: 0.65rem 0 0 0.7rem;
    border-left: 2px solid var(--theme-divider-color);
  }
  .part {
    display: grid;
    grid-template-columns: auto minmax(0, 2fr) minmax(0, 1fr) auto;
    gap: 0.45rem;
    align-items: start;
    margin-bottom: 0.5rem;
  }
  .actions {
    margin-top: 1rem;
    justify-content: space-between;
  }
  .error {
    color: var(--theme-error-color);
  }
  @media (max-width: 670px) {
    .fields,
    .line-fields {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .description {
      grid-column: 1 / -1;
    }
  }
</style>
