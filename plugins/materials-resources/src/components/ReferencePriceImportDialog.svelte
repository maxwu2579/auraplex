<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { generateId, type OperationDomain, type Ref } from '@hcengineering/core'
  import { defaultPriceCurrency, priceDateLabel, type Material } from '@hcengineering/materials'
  import { getClient } from '@hcengineering/presentation'
  import { createEventDispatcher } from 'svelte'
  import { materialsErrors } from '../purchaseOrders'
  import { priceFileType, readPriceFile } from '../referencePriceFiles'
  import {
    parseReferencePrices,
    priceImportStatuses,
    referencePriceStatus,
    type PriceImportRow,
    type PriceImportStatus,
    type PriceSource
  } from '../referencePriceImport'
  import { chinese, t } from '../trStore'
  import MaterialsDialog from './MaterialsDialog.svelte'

  export let materials: Material[]

  const dispatch = createEventDispatcher()
  const today = new Date()
  const statuses: Record<PriceImportStatus, string> = {
    new: '新定价',
    change: '改价',
    same: '价格一样跳过',
    conflict: '有冲突',
    unmatched: '对不上'
  }
  interface PriceItem {
    id: Ref<Material>
    amount: number
  }
  interface Run {
    items: PriceItem[]
    filenames: string[]
    currency: string
    year: number
    month: number
    importId: string
  }

  let priceMonth = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0')
  let currency = defaultPriceCurrency
  let files: File[] = []
  let rows: PriceImportRow[] | undefined
  let choices = new Map<string, number>()
  let unchecked = new Set<string>()
  let filter: PriceImportStatus | '' = ''
  let error = ''
  let errorFile = ''
  let reading = false
  let saving = false
  let done = 0
  let run: Run | undefined

  $: [year, month] = priceMonth.split('-').map(Number)
  $: code = currency.trim().toUpperCase()
  $: valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(priceMonth) && year >= 1900 && /^[A-Z]{3}$/.test(code)
  $: format = new Intl.NumberFormat($chinese ? 'zh' : 'en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  $: preview = (rows ?? []).map((row) => {
    const choice = choices.get(row.key) ?? row.options.length - 1
    const amount = row.options[choice]?.amount
    return { row, choice, amount, status: referencePriceStatus(row, amount, code, year, month) }
  })
  $: counts = preview.reduce(
    (result, item) => {
      result[item.status]++
      return result
    },
    { new: 0, change: 0, same: 0, conflict: 0, unmatched: 0 }
  )
  $: items = preview.flatMap(({ row, amount, status }) =>
    row.material !== undefined && amount !== undefined && status !== 'same' && !unchecked.has(row.key)
      ? [{ id: row.material._id, amount }]
      : []
  )
  $: busy = reading || saving
  $: complete = run !== undefined && done === run.items.length

  function chooseFiles (input: HTMLInputElement): void {
    files = Array.from(input.files ?? [])
    rows = undefined
    error = ''
    errorFile = ''
  }

  async function readFiles (): Promise<void> {
    if (busy || run !== undefined || files.length === 0) return
    if (files.some((file) => priceFileType(file) === undefined)) {
      error = '请选择 PDF、Excel 或 CSV 文件'
      return
    }
    if (files.some((file) => file.name.length > 255) || files.map((file) => file.name).join(', ').length > 10000) {
      error = '文件名太长'
      return
    }
    reading = true
    error = ''
    errorFile = ''
    rows = undefined
    const lines: PriceSource[] = []
    try {
      for (const file of files) {
        errorFile = file.name
        const parsed = await readPriceFile(file)
        if (!parsed.some(({ text }) => text.trim() !== '')) {
          error = priceFileType(file) === 'pdf' ? 'PDF 没有可读取的文字' : '文件没有可读取的数据'
          return
        }
        for (const line of parsed) lines.push(line)
      }
      errorFile = ''
      rows = parseReferencePrices(lines, materials)
      choices = new Map()
      unchecked = new Set()
      filter = ''
    } catch {
      error = '无法读取价格文件'
    } finally {
      reading = false
    }
  }

  function toggle (key: string, checked: boolean): void {
    if (checked) unchecked.delete(key)
    else unchecked.add(key)
    unchecked = new Set(unchecked)
  }

  function selectPrice (key: string, index: string): void {
    choices = new Map(choices).set(key, Number(index))
  }

  function sourceLabel (source: PriceSource): string {
    const section =
      typeof source.section === 'number' ? $t('第 {page} 页').replace('{page}', String(source.section)) : source.section
    const row = $t('第 {row} 行').replace('{row}', String(source.row))
    return [source.file, section, row].filter(Boolean).join(' · ')
  }

  async function save (): Promise<void> {
    if (busy || !valid || complete || (run === undefined && items.length === 0)) return
    run ??= { items, filenames: files.map((file) => file.name), currency: code, year, month, importId: generateId() }
    const { items: batchItems, ...metadata } = run
    saving = true
    error = ''
    try {
      const client = getClient()
      const domain = 'materials-reference-price-import' as OperationDomain
      while (done < batchItems.length) {
        const batch = { ...metadata, items: batchItems.slice(done, done + 100) }
        let result = await client.domainRequest<{ error?: string }>(domain, batch)
        if (result.value.error === 'conflict') result = await client.domainRequest<{ error?: string }>(domain, batch)
        if (result.value.error !== undefined) {
          error = materialsErrors[result.value.error] ?? '操作失败，请重试'
          return
        }
        done += batch.items.length
      }
    } catch {
      error = '操作失败，请重试'
    } finally {
      saving = false
    }
  }
</script>

<MaterialsDialog title={$t('导入价格')} {busy} on:close={() => dispatch('close')}>
  <form on:submit|preventDefault={readFiles}>
    <div class="fields">
      <label class="files"
        >{$t('价格文件')}
        <input
          type="file"
          multiple
          accept=".pdf,.xlsx,.csv"
          disabled={busy || run !== undefined}
          on:change={(event) => {
            chooseFiles(event.currentTarget)
          }}
        />
      </label>
      <label
        >{$t('价格年月')}
        <input
          type="month"
          min="1900-01"
          max="9999-12"
          required
          bind:value={priceMonth}
          disabled={busy || run !== undefined}
        />
      </label>
      <label
        >{$t('币种')}
        <input
          minlength="3"
          maxlength="3"
          pattern={'[A-Za-z]{3}'}
          required
          bind:value={currency}
          disabled={busy || run !== undefined}
        />
      </label>
    </div>
    <p>{$t('文件只在浏览器读取，确认后才更新默认价格。')}</p>
    <button class="material-button" type="submit" disabled={!valid || busy || files.length === 0 || run !== undefined}>
      {reading ? $t('正在读取文件') : $t('预览价格')}
    </button>
  </form>

  {#if rows !== undefined}
    <div class="summary">
      <div aria-live="polite">
        {#each priceImportStatuses as status}
          <span>{$t(statuses[status])} {counts[status]}</span>
        {/each}
      </div>
      <label
        >{$t('导入状态')}
        <select bind:value={filter}>
          <option value="">{$t('全部')}</option>
          {#each priceImportStatuses as status}<option value={status}>{$t(statuses[status])}</option>{/each}
        </select>
      </label>
    </div>
    {#if rows.length === 0}
      <p>{$t('没有找到可预览的价格')}</p>
    {:else}
      <div class="table">
        <table aria-label={$t('预览价格')}>
          <thead
            ><tr>
              <th scope="col">{$t('导入')}</th><th scope="col">{$t('物料编号')}</th><th scope="col">{$t('名称')}</th>
              <th scope="col">{$t('现在的默认价格')}</th><th scope="col">{$t('新价格')}</th><th scope="col"
                >{$t('导入状态')}</th
              >
            </tr></thead
          >
          <tbody>
            {#each preview.filter(({ status }) => filter === '' || status === filter) as { row, choice, amount, status } (row.key)}
              <tr>
                <td>
                  {#if status !== 'unmatched' && status !== 'same'}
                    <input
                      type="checkbox"
                      aria-label={$t('导入') + ' ' + row.code}
                      checked={!unchecked.has(row.key)}
                      disabled={run !== undefined}
                      on:change={(event) => {
                        toggle(row.key, event.currentTarget.checked)
                      }}
                    />
                  {/if}
                </td>
                <td>{row.code}</td><td>{row.material?.name ?? '—'}</td>
                <td>
                  {#if row.material?.referencePrice !== undefined}
                    {(row.material.referenceCurrency ?? defaultPriceCurrency) +
                      ' ' +
                      format.format(row.material.referencePrice)}
                    {priceDateLabel(row.material.referenceYear, row.material.referenceMonth)}
                  {:else}—{/if}
                </td>
                <td>
                  {#if status === 'conflict'}
                    <select
                      aria-label={$t('新价格') + ' ' + row.code}
                      value={choice}
                      disabled={run !== undefined}
                      on:change={(event) => {
                        selectPrice(row.key, event.currentTarget.value)
                      }}
                    >
                      {#each row.options as option, index}
                        <option value={index}
                          >{code} {format.format(option.amount)} · {sourceLabel(option.source)}</option
                        >
                      {/each}
                    </select>
                  {:else if amount !== undefined}{code} {format.format(amount)}
                  {:else}—{/if}
                </td>
                <td title={row.ambiguous ? $t('目录有多个相同的物料编号') : undefined}>{$t(statuses[status])}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {/if}
  {#if run !== undefined}
    <p role="status">
      {$t('已导入 {done} / {total}').replace('{done}', String(done)).replace('{total}', String(run.items.length))}
    </p>
  {/if}
  {#if error !== ''}<p role="alert" class="error">{$t(error)}{errorFile === '' ? '' : ' · ' + errorFile}</p>{/if}
  <div class="actions">
    <button class="material-button" type="button" disabled={busy} on:click={() => dispatch('close')}
      >{$t('关闭')}</button
    >
    {#if rows !== undefined && !complete}
      <button
        class="material-button material-primary"
        type="button"
        disabled={busy || !valid || (run === undefined && items.length === 0)}
        on:click={save}>{$t(run === undefined ? '确认导入' : '继续导入')}</button
      >
    {/if}
  </div>
</MaterialsDialog>

<style>
  .fields {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(8rem, 1fr) minmax(5rem, 1fr);
    gap: 0.65rem;
  }
  label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  input:not([type='checkbox']),
  select {
    color: inherit;
    background: var(--theme-button-default);
    border: 1px solid var(--theme-button-border);
    border-radius: 0.35rem;
    padding: 0.45rem;
    font: inherit;
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
  }
  .summary {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: 0.65rem;
    margin: 1rem 0;
  }
  .summary div {
    display: flex;
    flex-wrap: wrap;
    gap: 0.7rem;
  }
  .table {
    max-height: 42vh;
    overflow: auto;
  }
  table {
    border-collapse: collapse;
    width: 100%;
    text-align: start;
  }
  th,
  td {
    text-align: start;
    border-bottom: 1px solid var(--theme-button-border);
    padding: 0.4rem;
  }
  td select {
    max-width: 15rem;
  }
  .actions {
    display: flex;
    gap: 0.5rem;
    justify-content: flex-end;
    margin-top: 1rem;
  }
  .error {
    color: var(--theme-error-color);
  }
  @media (max-width: 600px) {
    .fields {
      grid-template-columns: 1fr 1fr;
    }
    .files {
      grid-column: 1 / -1;
    }
  }
</style>
