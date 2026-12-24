<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { AccountRole, getCurrentAccount, hasAccountRole, SortingOrder, type Ref } from '@hcengineering/core'
  import { createQuery, departmentModuleLevel } from '@hcengineering/presentation'
  import materials, {
    purchaseStatuses,
    receiptStatus,
    type PurchaseOrder,
    type PurchaseStatus,
    type ReceiptStatus
  } from '@hcengineering/materials'
  import { WorkDateInput } from '@hcengineering/ui'
  import { t } from '../trStore'
  import { recordExport } from '../audit'
  import { datedFilename, downloadWorkbook, createWorkbook } from '../xlsx'
  import { purchaseLabel, receiptLabel } from '../purchaseOrders'
  import { materialManagers } from '../materialManagers'
  import PurchaseEditor from './PurchaseEditor.svelte'
  import HistoricalImportDialog from './HistoricalImportDialog.svelte'

  const managers = materialManagers()
  const account = getCurrentAccount()
  let orders: PurchaseOrder[] = []
  let status: PurchaseStatus | '' = ''
  let source: '' | 'new' | 'historical' = ''
  let importingHistory = false
  let stock: ReceiptStatus | '' = ''
  let supplier = ''
  let from = ''
  let to = ''
  let search = ''
  let editing = false
  let orderId: Ref<PurchaseOrder> | undefined
  let loaded = false

  createQuery().query(
    materials.class.PurchaseOrder,
    {},
    (items) => {
      orders = items
      loaded = true
    },
    { sort: { modifiedOn: SortingOrder.Descending } }
  )
  $: canEdit = hasAccountRole(account, AccountRole.User) && $departmentModuleLevel('materials') === 'edit'
  $: suppliers = [...new Set(orders.map((order) => order.supplier).filter(Boolean))].sort()
  const normalize = (value: string): string => value.normalize('NFKC').trim().toLocaleLowerCase()
  $: keyword = normalize(search)
  $: filtered = orders.filter(
    (order) =>
      (source === '' || (order.source ?? 'new') === source) &&
      (status === '' || order.status === status) &&
      (stock === '' || receiptStatus(order.lines, order.source) === stock) &&
      (supplier === '' || order.supplier === supplier) &&
      (from === '' || order.orderDate >= from) &&
      (to === '' || order.orderDate <= to) &&
      (normalize(order.number).includes(keyword) || order.lines.some((line) => normalize(line.name).includes(keyword)))
  )
  function open (id?: Ref<PurchaseOrder>): void {
    orderId = id
    editing = true
  }

  function exportOrders (): void {
    const title = $t('采购单')
    const rows = filtered.flatMap((order) =>
      order.lines.map((line) => [
        order.number,
        order.supplier,
        order.orderDate,
        $t(purchaseLabel[order.status]),
        $t(receiptLabel[receiptStatus(order.lines, order.source)]),
        line.name,
        line.quantity,
        line.unit,
        line.unitPrice,
        $t(order.source === 'historical' ? '历史导入' : '新建'),
        order.originalStatus,
        order.notes,
        new Date(order.modifiedOn).toLocaleString()
      ])
    )
    downloadWorkbook(
      createWorkbook([
        {
          name: title,
          rows: [
            [
              '采购单号',
              '供应商',
              '下单日期',
              '状态',
              '入库情况',
              '物料',
              '数量',
              '单位',
              '单价',
              '来源',
              '原始状态',
              '备注',
              '最后修改'
            ].map($t),
            ...rows
          ]
        }
      ]),
      datedFilename(title, '', new Date())
    )
    void recordExport(title + ' · ' + $t('导出 Excel') + ' · ' + filtered.length)
  }
</script>

<div class="page work-page">
  <header>
    <h1>{$t('采购单')}</h1>
    <div class="actions">
      <button disabled={filtered.length === 0} on:click={exportOrders}>{$t('导出 Excel')}</button>
      {#if canEdit && $managers.administrator}
        <button on:click={() => (importingHistory = true)}>{$t('导入历史采购记录')}</button>
      {/if}
      {#if canEdit}<button
          class="primary"
          on:click={() => {
            open()
          }}>{$t('新建采购单')}</button
        >{/if}
    </div>
  </header>
  <div class="filters work-controls">
    <label>{$t('关键词')}<input bind:value={search} placeholder={$t('单号或物料名')} /></label>
    <label
      >{$t('来源')}<select bind:value={source}
        ><option value="">{$t('全部')}</option>
        <option value="historical">{$t('历史导入')}</option><option value="new">{$t('新建')}</option>
      </select></label
    >
    <label
      >{$t('状态')}<select bind:value={status}
        ><option value="">{$t('全部')}</option>
        {#each purchaseStatuses as state}<option value={state}>{$t(purchaseLabel[state])}</option>{/each}
      </select></label
    >
    <label
      >{$t('入库情况')}<select bind:value={stock}
        ><option value="">{$t('全部')}</option>
        {#each Object.entries(receiptLabel) as [value, label]}<option {value}>{$t(label)}</option>{/each}
      </select></label
    >
    <label
      >{$t('供应商')}<select bind:value={supplier}
        ><option value="">{$t('全部')}</option>
        {#each suppliers as value}<option {value}>{value}</option>{/each}
      </select></label
    >
    <div class="date-filter">
      <span>{$t('起始日期')}</span><WorkDateInput bind:value={from} name={$t('起始日期')} clearName={$t('清空')} />
    </div>
    <div class="date-filter">
      <span>{$t('截止日期')}</span><WorkDateInput bind:value={to} name={$t('截止日期')} clearName={$t('清空')} />
    </div>
  </div>
  <div class="table-wrap work-panel">
    <table>
      <thead
        ><tr
          >{#each ['采购单号', '供应商', '物料', '下单日期', '状态', '入库情况', '来源', '最后修改'] as heading}
            <th>{$t(heading)}</th>
          {/each}</tr
        ></thead
      >
      <tbody>
        {#each filtered as order (order._id)}
          <tr>
            <td data-caption={$t('采购单号')}
              ><button
                class="link"
                on:click={() => {
                  open(order._id)
                }}>{order.number}</button
              ></td
            >
            <td data-caption={$t('供应商')}>{order.supplier || '—'}</td>
            <td data-caption={$t('物料')}
              >{order.lines
                .slice(0, 2)
                .map((line) => line.name)
                .join(' · ')}
              {#if order.lines.length > 2}
                {$t('等 {count} 项').replace('{count}', String(order.lines.length))}{/if}</td
            >
            <td class="short" data-caption={$t('下单日期')}>{order.orderDate}</td><td
              class="short"
              data-caption={$t('状态')}>{$t(purchaseLabel[order.status])}</td
            ><td class="short" data-caption={$t('入库情况')}
              >{$t(receiptLabel[receiptStatus(order.lines, order.source)])}</td
            >
            <td class="short" data-caption={$t('来源')}>{$t(order.source === 'historical' ? '历史导入' : '新建')}</td>
            <td data-caption={$t('最后修改')}>{new Date(order.modifiedOn).toLocaleString()}</td>
          </tr>
        {:else}
          <tr><td colspan="8">{loaded ? $t('没有符合条件的记录') : $t('加载中')}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>
{#if importingHistory}<HistoricalImportDialog on:close={() => (importingHistory = false)} />{/if}
{#if editing}<PurchaseEditor
    {orderId}
    {canEdit}
    canDelete={canEdit && $managers.administrator}
    on:close={() => (editing = false)}
  />{/if}

<style>
  .page {
    container-type: inline-size;
    width: 100%;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: var(--theme-work-gap-xl);
    gap: var(--theme-work-gap-lg);
    color: var(--theme-content-color);
  }
  header,
  .actions,
  .filters {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--theme-work-gap);
  }
  header {
    justify-content: space-between;
  }
  h1 {
    margin: 0;
    font-size: var(--theme-title-size);
  }
  label,
  .date-filter {
    min-width: 0;
    display: grid;
    gap: 0.2rem;
    color: var(--theme-caption-color);
  }
  button,
  input,
  select {
    font: inherit;
    border: 1px solid var(--theme-button-border);
    background: var(--theme-button-default);
    color: var(--theme-content-color);
    border-radius: 0.4rem;
    padding: 0.45rem 0.65rem;
  }
  label:first-child {
    flex: 1 1 min(17rem, 100%);
  }
  .filters :is(input, select) {
    min-width: 0;
  }
  select option {
    background: var(--theme-surface);
  }
  button {
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .primary {
    background: var(--theme-accent);
    color: var(--theme-on-accent);
  }
  .link {
    padding: 0;
    border: 0;
    background: transparent;
    text-decoration: underline;
    text-align: start;
  }
  .table-wrap {
    overflow: auto;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.5rem;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    text-align: left;
  }
  th,
  td {
    padding: var(--theme-work-gap);
    border-bottom: 1px solid var(--theme-line);
    overflow-wrap: break-word;
  }
  td.short {
    white-space: nowrap;
  }
  @container (max-width: 45rem) {
    table,
    tbody {
      display: block;
    }
    thead {
      display: none;
    }
    tr {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      padding: var(--theme-work-gap-xs);
      border-block-end: 1px solid var(--theme-line);
    }
    td {
      min-width: 0;
      border: 0;
    }
    td:first-child,
    td:nth-child(3) {
      grid-column: 1 / -1;
    }
    td[data-caption]::before {
      content: attr(data-caption);
      display: block;
      color: var(--theme-muted);
      font-size: var(--theme-section-size);
    }
  }
  th {
    color: var(--theme-caption-color);
  }
  @media (max-width: 600px) {
    .page {
      padding: 0.75rem;
    }
  }
</style>
