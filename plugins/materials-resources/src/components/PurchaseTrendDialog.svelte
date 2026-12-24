<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { createEventDispatcher } from 'svelte'
  import { createQuery } from '@hcengineering/presentation'
  import materials, {
    purchaseTrend,
    type Material,
    type PurchaseOrder,
    type TrendRange
  } from '@hcengineering/materials'
  import { t, chinese } from '../trStore'
  import MaterialsDialog from './MaterialsDialog.svelte'
  import LineChart, { type LineSeries } from './LineChart.svelte'

  export let material: Material
  const dispatch = createEventDispatcher()
  let orders: PurchaseOrder[] = []
  let range: TrendRange = 12
  let showPrice = false
  let loaded = false
  createQuery().query(
    materials.class.PurchaseOrder,
    { status: 'received' },
    (items) => {
      orders = items
      loaded = true
    },
    { projection: { lines: 1, status: 1, receivedOn: 1, source: 1, orderDate: 1 } }
  )
  $: months = purchaseTrend(orders, material._id, range)
  $: numbers = new Intl.NumberFormat($chinese ? 'zh' : 'en', { maximumFractionDigits: 3 })
  $: format = (value: number): string => numbers.format(value)
  $: series = [
    { label: $t('采购数量'), values: months.map((row) => row.quantity), color: 'var(--theme-accent, #517bed)' },
    ...(showPrice && months.some((row) => row.averagePrice !== null)
      ? [
          {
            label: $t('平均单价'),
            values: months.map((row) => row.averagePrice),
            color: '#ba6b3c',
            axis: 'right' as const
          }
        ]
      : [])
  ] satisfies LineSeries[]
</script>

<MaterialsDialog
  title={$t('采购趋势') + ' · ' + material.code + ' · ' + material.name}
  on:close={() => dispatch('close')}
>
  <div class="controls">
    <label
      >{$t('月份范围')}
      <select bind:value={range}>
        <option value={12}>{$t('最近 12 个月')}</option>
        <option value={24}>{$t('最近 24 个月')}</option>
        <option value="all">{$t('全部')}</option>
      </select>
    </label>
    <label><input type="checkbox" bind:checked={showPrice} /> {$t('显示平均单价')}</label>
  </div>
  {#if months.length > 0}
    <LineChart labels={months.map((row) => row.month)} {series} {format} ariaLabel={$t('采购趋势')} />
    <div class="table-wrap">
      <table>
        <thead
          ><tr><th>{$t('月份')}</th><th>{$t('采购数量')}</th><th>{$t('采购次数')}</th><th>{$t('平均单价')}</th></tr
          ></thead
        >
        <tbody>
          {#each months.slice().reverse() as row (row.month)}
            <tr
              ><td>{row.month}</td><td>{format(row.quantity)}</td><td>{row.orders}</td>
              <td>{row.averagePrice === null ? '—' : format(row.averagePrice)}</td></tr
            >
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <p role="status">{loaded ? $t('还没有采购记录') : $t('加载中')}</p>
  {/if}
</MaterialsDialog>

<style>
  .controls {
    display: flex;
    gap: 1rem;
    align-items: center;
    flex-wrap: wrap;
  }
  select {
    color: inherit;
    background: var(--theme-button-default);
    border: 1px solid var(--theme-button-border);
    padding: 0.35rem;
    border-radius: 0.35rem;
    font: inherit;
  }
  select option {
    background: var(--theme-surface);
  }
  .table-wrap {
    margin-top: 1rem;
    max-height: 16rem;
    overflow: auto;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.4rem;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    white-space: nowrap;
  }
  th,
  td {
    text-align: right;
    padding: 0.45rem 0.6rem;
    border-bottom: 1px solid var(--theme-divider-color);
  }
  th:first-child,
  td:first-child {
    text-align: left;
  }
  th {
    position: sticky;
    top: 0;
    background: var(--theme-surface);
  }
</style>
