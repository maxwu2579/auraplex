<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { OperationDomain } from '@hcengineering/core'
  import { getClient } from '@hcengineering/presentation'
  import { defaultPriceCurrency, type Material } from '@hcengineering/materials'
  import { createEventDispatcher } from 'svelte'
  import { t } from '../trStore'
  import { materialsErrors } from '../purchaseOrders'
  import MaterialsDialog from './MaterialsDialog.svelte'
  import ReferencePriceHistory from './ReferencePriceHistory.svelte'

  export let items: Material[]
  const dispatch = createEventDispatcher()
  const single = items.length === 1 ? items[0] : undefined
  let amount = single?.referencePrice === undefined ? '' : String(single.referencePrice)
  let currency = single?.referenceCurrency ?? defaultPriceCurrency
  const today = new Date()
  // A price can change several times a year, so it is dated by month ("2026-03").
  let priceMonth =
    single?.referenceYear === undefined
      ? today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0')
      : single.referenceYear + '-' + String(single.referenceMonth ?? 1).padStart(2, '0')
  let saving = false
  let error = ''
  let done = 0

  async function save (): Promise<void> {
    if (saving || amount.trim() === '') return
    saving = true
    error = ''
    try {
      for (let start = done; start < items.length; start += 100) {
        const ids = items.slice(start, start + 100).map((item) => item._id)
        const [year, month] = priceMonth.split('-').map(Number)
        const result = await getClient().domainRequest<{ error?: string }>(
          'materials-reference-price' as OperationDomain,
          { ids, amount: Number(amount), currency, year, month }
        )
        if (result.value.error !== undefined) {
          error = materialsErrors[result.value.error] ?? '操作失败，请重试'
          return
        }
        done += ids.length
      }
      dispatch('close')
    } catch {
      error = '操作失败，请重试'
    } finally {
      saving = false
    }
  }
</script>

<MaterialsDialog title={$t('设定默认价格')} busy={saving} on:close={() => dispatch('close')}>
  <p>
    {single === undefined
      ? $t('已选 {count} 个物料').replace('{count}', String(items.length))
      : single.code + ' · ' + single.name}
  </p>
  {#if single !== undefined}<ReferencePriceHistory material={single} />{/if}
  <form on:submit|preventDefault={save}>
    <div class="fields">
      <label
        >{$t('默认价格')}<input
          type="number"
          min="0"
          max="1000000"
          step="0.01"
          required
          value={amount}
          disabled={saving || done > 0}
          on:input={(event) => (amount = event.currentTarget.value)}
        /></label
      >
      <label
        >{$t('币种')}<input
          minlength="3"
          maxlength="3"
          pattern={'[A-Za-z]{3}'}
          required
          bind:value={currency}
          disabled={saving || done > 0}
        /></label
      >
      <label
        >{$t('价格年月')}<input
          type="month"
          min="1900-01"
          max="9999-12"
          required
          bind:value={priceMonth}
          disabled={saving || done > 0}
        /></label
      >
    </div>
    {#if done > 0}<p role="status">
        {$t('已保存 {done} / {total}').replace('{done}', String(done)).replace('{total}', String(items.length))}
      </p>{/if}
    {#if error}<p role="alert" class="error">{$t(error)}</p>{/if}
    <div class="actions">
      <button class="material-button" type="button" on:click={() => dispatch('close')} disabled={saving}
        >{$t('关闭')}</button
      >
      <button class="material-button material-primary" type="submit" disabled={saving}>{$t('保存')}</button>
    </div>
  </form>
</MaterialsDialog>

<style>
  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
    gap: 0.65rem;
  }
  label {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  input {
    color: inherit;
    background: var(--theme-button-default);
    border: 1px solid var(--theme-button-border);
    border-radius: 0.35rem;
    padding: 0.45rem;
    font: inherit;
    min-width: 0;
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
</style>
