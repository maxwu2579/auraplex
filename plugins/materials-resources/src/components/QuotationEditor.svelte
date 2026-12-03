<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { generateId, type OperationDomain, type Ref } from '@hcengineering/core'
  import { createQuery, getClient } from '@hcengineering/presentation'
  import materials, { currentDateInput, defaultPriceCurrency, defaultQuotationTerm, quotationCategories, quoteTotals,
    type Material, type Quotation, type QuotationCategory, type QuotationCompany, type QuotationDiscount, type QuotationLine, type QuotationStatus } from '@hcengineering/materials'
  import { createEventDispatcher, onMount } from 'svelte'
  import { chinese, t } from '../trStore'
  import { materialsErrors } from '../purchaseOrders'
  import { exportQuotationExcel, exportQuotationPdf } from '../quotationExports'
  import MaterialsDialog from './MaterialsDialog.svelte'
  import MaterialPicker from './MaterialPicker.svelte'
  import QuotationCustomerPicker from './QuotationCustomerPicker.svelte'

  export let quoteId: Ref<Quotation> | undefined = undefined
  export let canEdit: boolean
  const dispatch = createEventDispatcher()
  const quoteQuery = createQuery()
  let quote: Quotation | undefined
  let loaded = false
  let revision: number | undefined
  let customer = ''
  let customerAddress = ''
  let customerPhone = ''
  let customerFax = ''
  let category: QuotationCategory | '' = ''
  let terms = [defaultQuotationTerm]
  let termsModified = false
  let printing = false
  const categoryLabels: Record<QuotationCategory, string> = { TRADING: '贸易', MANUFACTURING: '制造', SERVICE: '服务' }
  onMount(() => {
    if (quoteId !== undefined) return
    void getClient().domainRequest<{ company?: QuotationCompany }>('materials-quotation-settings' as OperationDomain,
      { op: 'read' }).then(({ value }) => {
      if (value.company?.terms.length && terms.length === 1 && terms[0] === defaultQuotationTerm) terms = value.company.terms
    }).catch(() => {})
  })
  let contact = ''
  let quoteDate = currentDateInput()
  let validDays = 30
  let notes = ''
  let currency = defaultPriceCurrency
  let status: QuotationStatus = 'draft'
  let discountKind: QuotationDiscount['kind'] | '' = ''
  let discountValue = ''
  let materialsList: Material[] = []
  let saving = false
  let error = ''
  let success = false

  type Draft = Omit<QuotationLine, 'quantity' | 'unitPrice'> & { quantity: string, unitPrice: string }
  const blank = (): Draft => ({ id: generateId(), code: '', name: '', quantity: '1', unitPrice: '' })
  let lines: Draft[] = [blank()]
  createQuery().query(materials.class.Material, {}, (items) => { materialsList = items })
  $: if (quoteId !== undefined) {
    quoteQuery.query(materials.class.Quotation, { _id: quoteId }, ([result]) => {
      quote = result
      loaded = true
      if (result !== undefined && result.revision !== revision) {
        revision = result.revision
        customer = result.customer
        customerAddress = result.customerAddress ?? ''
        customerPhone = result.customerPhone ?? ''
        customerFax = result.customerFax ?? ''
        category = result.category ?? ''
        terms = result.terms ?? [defaultQuotationTerm]
        contact = result.contact
        quoteDate = result.quoteDate
        validDays = result.validDays
        notes = result.notes
        currency = result.currency
        status = result.status
        discountKind = result.discount?.kind ?? ''
        discountValue = result.discount === undefined || result.discount === null ? '' : String(result.discount.value)
        lines = result.lines.map((line) => ({ ...line, quantity: String(line.quantity), unitPrice: String(line.unitPrice) }))
      }
    })
  }
  $: amounts = lines.map((line) => ({ ...line, quantity: Number(line.quantity), unitPrice: Number(line.unitPrice) }))
  $: discount = discountKind === '' ? null : { kind: discountKind, value: Number(discountValue) }
  $: totals = quoteTotals(amounts, discount)
  $: dirty = quote !== undefined && (customer !== quote.customer || contact !== quote.contact || quoteDate !== quote.quoteDate ||
    customerAddress !== (quote.customerAddress ?? '') || customerPhone !== (quote.customerPhone ?? '') ||
    customerFax !== (quote.customerFax ?? '') || JSON.stringify(terms) !== JSON.stringify(quote.terms ?? [defaultQuotationTerm]) ||
    validDays !== quote.validDays || notes !== quote.notes || currency !== quote.currency || status !== quote.status ||
    lines.some((line) => line.unitPrice === '' || line.quantity === '') ||
    JSON.stringify(discount) !== JSON.stringify(quote.discount ?? null) || JSON.stringify(amounts) !== JSON.stringify(quote.lines))
  $: numberFormat = new Intl.NumberFormat($chinese ? 'zh' : 'en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  function selectMaterial (index: number, item: Material): void {
    const materialCurrency = item.referenceCurrency ?? defaultPriceCurrency
    if (lines.length === 1 && lines[index].unitPrice === '' && currency === defaultPriceCurrency && item.referencePrice !== undefined) {
      currency = materialCurrency
    }
    lines[index] = { ...lines[index], code: item.code, name: item.name, material: item._id,
      unitPrice: item.referencePrice !== undefined && materialCurrency === currency.toUpperCase() ? String(item.referencePrice) : '',
      referencePrice: item.referencePrice,
      referenceCurrency: item.referencePrice === undefined ? undefined : materialCurrency }
  }

  function changeName (index: number, name: string): void {
    const line = lines[index]
    lines[index] = { ...line, name, material: undefined, referencePrice: undefined, referenceCurrency: undefined }
  }

  async function save (): Promise<void> {
    if (!canEdit || saving) return
    saving = true
    error = ''
    success = false
    try {
      const { value } = await getClient().domainRequest<{ id?: Ref<Quotation>, error?: string }>('materials-quotation' as OperationDomain,
        { id: quoteId, revision, customer, customerAddress, customerPhone, customerFax,
          category, terms: quoteId === undefined && !termsModified ? undefined : terms,
          contact, quoteDate, validDays, notes, currency, status, discount, lines: amounts })
      if (value.error !== undefined) error = materialsErrors[value.error] ?? '操作失败，请重试'
      else { quoteId = value.id; success = true }
    } catch {
      error = '操作失败，请重试'
    } finally {
      saving = false
    }
  }

  async function print (saved: Quotation): Promise<void> {
    error = ''
    printing = true
    try {
      if (!await exportQuotationPdf(saved, $t, $chinese)) error = '请允许打开打印窗口'
    } catch {
      error = '操作失败，请重试'
    } finally {
      printing = false
    }
  }
</script>

<MaterialsDialog title={quoteId === undefined ? $t('新建报价单') : $t('报价单') + ' · ' + (quote?.number ?? '')}
  busy={saving} on:close={() => dispatch('close')}>
  {#if quoteId !== undefined && quote === undefined}
    <p>{loaded ? $t('这条记录已不存在') : $t('加载中')}</p>
  {:else}
    <form on:submit|preventDefault={save}>
      <fieldset disabled={saving || !canEdit}>
        {#if canEdit}<QuotationCustomerPicker on:select={(event) => {
          customer = event.detail.customer
          contact = event.detail.contact
          customerAddress = event.detail.address
          customerPhone = event.detail.phone
          customerFax = event.detail.fax
        }} />{/if}
        <div class="fields">
          <label>{$t('客户名称')}<input required maxlength="500" bind:value={customer} /></label>
          <label>{$t('联系人')}<input maxlength="500" bind:value={contact} /></label>
          <label>{$t('报价类别')}
            <select bind:value={category} required={quoteId === undefined} disabled={quoteId !== undefined}>
              <option value="">{$t('请选择')}</option>
              {#each quotationCategories as kind}<option value={kind}>{$t(categoryLabels[kind])}</option>{/each}
            </select>
          </label>
          <label>{$t('客户地址')}<textarea rows="2" maxlength="1500" bind:value={customerAddress}></textarea></label>
          <label>{$t('电话')}<input maxlength="150" bind:value={customerPhone} /></label>
          <label>{$t('传真')}<input maxlength="150" bind:value={customerFax} /></label>
          <label>{$t('日期')}<input type="date" required bind:value={quoteDate}
            min={quote?.category === undefined ? undefined : quote.year + '-01-01'}
            max={quote?.category === undefined ? undefined : quote.year + '-12-31'} /></label>
          <label>{$t('有效期（天）')}<input type="number" min="1" max="3650" required bind:value={validDays} /></label>
          <label>{$t('币种')}<input required maxlength="3" pattern={'[A-Za-z]{3}'} bind:value={currency} /></label>
          <label>{$t('状态')}<select bind:value={status}><option value="draft">{$t('草稿')}</option>
            <option value="sent">{$t('已发送')}</option></select></label>
        </div>

        <h3>{$t('物料行')}</h3>
        {#each lines as line, index (line.id)}
          <div class="line">
            <label>{$t('编号')}<input maxlength="200" bind:value={line.code} /></label>
            <div>
              <MaterialPicker items={materialsList} value={line.name} linked={line.material} required
                on:change={(event) => changeName(index, event.detail)}
                on:select={(event) => selectMaterial(index, event.detail)} />
              {#if line.referencePrice !== undefined &&
                (line.unitPrice === '' || Number(line.unitPrice) !== line.referencePrice || currency.toUpperCase() !== line.referenceCurrency)}
                <small>{$t('参考价')} · {line.referenceCurrency} {numberFormat.format(line.referencePrice)}</small>
                {#if currency.toUpperCase() !== line.referenceCurrency && line.unitPrice === ''}
                  <small>{$t('请用报价币种填写单价')}</small>
                {/if}
              {/if}
            </div>
            <label>{$t('数量')}<input type="number" min="0.001" max="100000" step="0.001" required value={line.quantity}
              on:input={(event) => (lines[index].quantity = event.currentTarget.value)} /></label>
            <label>{$t('单价')}<input type="number" min="0" max="1000000" step="0.01" required value={line.unitPrice}
              on:input={(event) => (lines[index].unitPrice = event.currentTarget.value)} /></label>
            <span class="line-total">
              <small>{$t('小计')}</small>
              {line.unitPrice !== '' && Number(line.unitPrice) === 0 ? $t('赠送') : numberFormat.format(totals.amounts[index])}
            </span>
            <label class="optional"><input type="checkbox" checked={line.optional === true} on:change={(event) => {
              lines[index].optional = event.currentTarget.checked
            }} />{$t('可选项')}</label>
            {#if canEdit}<button class="material-button" type="button" disabled={lines.length <= 1}
              on:click={() => (lines = lines.filter((item) => item.id !== line.id))}>{$t('移除')}</button>{/if}
          </div>
        {/each}
        {#if canEdit}
          <button class="material-button" type="button" disabled={lines.length >= 200} on:click={() => (lines = [...lines, blank()])}>{$t('添加物料行')}</button>
        {/if}
        <h3>{$t('报价条款')}</h3>
        {#each terms as term, index}
          <div class="term-row">
            <span>{index + 1}.</span>
            <textarea aria-label={$t('报价条款') + ' ' + (index + 1)} maxlength="1500" rows="2"
              value={term} on:input={(event) => { termsModified = true; terms[index] = event.currentTarget.value }}></textarea>
            {#if canEdit}<button class="material-button" type="button"
              on:click={() => { termsModified = true; terms = terms.filter((_, i) => i !== index) }}>{$t('移除')}</button>{/if}
          </div>
        {/each}
        {#if canEdit}<button class="material-button" type="button" disabled={terms.length >= 30}
          on:click={() => { termsModified = true; terms = [...terms, ''] }}>{$t('添加条款')}</button>{/if}
        <div class="fields summary">
          <label>{$t('折扣')}
            <select bind:value={discountKind}>
              <option value="">{$t('无折扣')}</option><option value="amount">{$t('金额')}</option><option value="percent">{$t('百分比')}</option>
            </select>
          </label>
          {#if discountKind !== ''}
            <label>{$t(discountKind === 'percent' ? '百分比' : '金额')}
              <input type="number" min="0" max={discountKind === 'percent' ? 100 : 1e12} step="0.01" required value={discountValue}
                on:input={(event) => (discountValue = event.currentTarget.value)} />
            </label>
          {/if}
          <label class="notes">{$t('备注')}<textarea rows="2" maxlength="5000" bind:value={notes}></textarea></label>
        </div>
      </fieldset>
      <dl class="totals">
        <dt>{$t('小计')}</dt><dd>{numberFormat.format(totals.subtotal)}</dd>
        <dt>{$t('折扣')}</dt><dd>{numberFormat.format(totals.discount)}</dd>
        <dt><strong>{$t('合计')}</strong></dt><dd><strong>{currency.toUpperCase()} {numberFormat.format(totals.total)}</strong></dd>
      </dl>
      {#if dirty}<p>{$t('请先保存报价单的改动')}</p>{/if}
      <div class="actions">
        {#if quote !== undefined}
          <button type="button" class="material-button" disabled={saving || dirty} on:click={() => { if (quote !== undefined) exportQuotationExcel(quote, $t) }}>
            {$t('导出 Excel')}
          </button>
          <button type="button" class="material-button" disabled={saving || dirty || printing} on:click={() => { if (quote !== undefined) void print(quote) }}>
            {$t('打印 / 保存 PDF')}
          </button>
        {/if}
        {#if canEdit}<button class="material-button material-primary" type="submit" disabled={saving}>{$t('保存')}</button>{/if}
      </div>
    </form>
  {/if}
  {#if error}<p class="error" role="alert">{$t(error)}</p>{/if}
  {#if success}<p role="status">{$t('报价单已保存')}</p>{/if}
</MaterialsDialog>

<style>
  fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
  .fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.65rem; }
  label { display: grid; gap: 0.25rem; min-width: 0; }
  input, select, textarea { font: inherit; color: inherit; border: 1px solid var(--theme-button-border); background: var(--theme-button-default); border-radius: 0.35rem; padding: 0.4rem; min-width: 0; }
  select option { background: var(--theme-surface); }
  h3 { font-size: 1rem; margin: 0.8rem 0 0.35rem; }
  .line { display: grid; grid-template-columns: 0.9fr 2fr 0.7fr 0.85fr 0.85fr auto auto; align-items: end; gap: 0.55rem; margin-bottom: 0.6rem; }
  .line-total { display: grid; text-align: right; }
  small { display: block; color: var(--theme-caption-color); }
  .optional { display: flex; align-items: center; white-space: nowrap; }
  .term-row { display: grid; grid-template-columns: auto 1fr auto; gap: 0.5rem; margin: 0.4rem 0; align-items: start; }
  .summary { margin-top: 0.9rem; }
  .notes { grid-column: 1 / -1; }
  .totals { display: grid; grid-template-columns: auto auto; width: max-content; margin-left: auto; gap: 0.25rem 1rem; }
  dd { margin: 0; text-align: right; }
  .actions { display: flex; gap: 0.55rem; justify-content: flex-end; flex-wrap: wrap; }
  .error { color: var(--theme-error-color); }
  @media (max-width: 630px) { .line { grid-template-columns: 1fr 1fr; border-bottom: 1px solid var(--theme-divider-color); padding-bottom: 0.5rem; } .fields { grid-template-columns: 1fr 1fr; } }
</style>
