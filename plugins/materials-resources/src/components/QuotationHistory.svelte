<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { AccountRole, getCurrentAccount, hasAccountRole, SortingOrder, type Ref } from '@hcengineering/core'
  import contact, { formatName } from '@hcengineering/contact'
  import { createQuery, departmentModuleLevel } from '@hcengineering/presentation'
  import materials, { quoteTotals, type Quotation, type QuotationStatus } from '@hcengineering/materials'
  import { chinese, t } from '../trStore'
  import QuotationEditor from './QuotationEditor.svelte'
  import { createEventDispatcher } from 'svelte'

  const account = getCurrentAccount()
  const dispatch = createEventDispatcher()
  const authors = createQuery()
  let quotes: Quotation[] = []
  let names = new Map<string, string>()
  let status: QuotationStatus | '' = ''
  let search = ''
  let from = ''
  let to = ''
  let editor = false
  let selected: Ref<Quotation> | undefined
  let loaded = false
  const normalize = (value: string): string => value.normalize('NFKC').trim().toLocaleLowerCase()
  createQuery().query(
    materials.class.Quotation,
    {},
    (items) => {
      quotes = items
      loaded = true
    },
    { sort: { modifiedOn: SortingOrder.Descending } }
  )
  $: if (quotes.length > 0) {
    authors.query(
      contact.class.Person,
      { personUuid: { $in: [...new Set(quotes.map((quote) => quote.author))] } },
      (people) => {
        names = new Map(
          people.flatMap((person) =>
            person.personUuid === undefined ? [] : [[String(person.personUuid), formatName(person.name)]]
          )
        )
      }
    )
  }
  $: canEdit = hasAccountRole(account, AccountRole.User) && $departmentModuleLevel('materials') === 'edit'
  $: keyword = normalize(search)
  $: filtered = quotes.filter(
    (quote) =>
      (status === '' || status === quote.status) &&
      (from === '' || quote.quoteDate >= from) &&
      (to === '' || quote.quoteDate <= to) &&
      [quote.number, quote.customer, quote.contact, names.get(quote.author) ?? ''].some((value) =>
        normalize(value).includes(keyword)
      )
  )
  $: numberFormat = new Intl.NumberFormat($chinese ? 'zh' : 'en', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
  function open (id?: Ref<Quotation>): void {
    selected = id
    editor = true
  }
</script>

<div class="page work-page">
  <header>
    <h1>{$t('历史报价')}</h1>
    <button on:click={() => dispatch('close')}>{$t('返回价格表')}</button>
  </header>
  <div class="filters work-controls">
    <label>{$t('关键词')}<input bind:value={search} placeholder={$t('单号、客户或联系人')} /></label>
    <label
      >{$t('状态')}<select bind:value={status}
        ><option value="">{$t('全部')}</option>
        <option value="draft">{$t('草稿')}</option><option value="sent">{$t('已发送')}</option></select
      >
    </label>
    <label>{$t('起始日期')}<input type="date" bind:value={from} /></label>
    <label>{$t('截止日期')}<input type="date" bind:value={to} /></label>
  </div>
  <div class="table-wrap work-panel">
    <table>
      <thead
        ><tr
          >{#each ['报价单号', '客户名称', '日期', '合计', '状态', '做单人'] as heading}<th>{$t(heading)}</th
            >{/each}</tr
        ></thead
      >
      <tbody>
        {#each filtered as quote (quote._id)}
          <tr>
            <td
              ><button
                class="link"
                on:click={() => {
                  open(quote._id)
                }}>{quote.number}</button
              ></td
            >
            <td>{quote.customer}</td><td>{quote.quoteDate}</td>
            <td>{quote.currency} {numberFormat.format(quoteTotals(quote.lines, quote.discount).total)}</td>
            <td>{$t(quote.status === 'draft' ? '草稿' : '已发送')}</td><td>{names.get(quote.author) ?? quote.author}</td
            >
          </tr>
        {:else}<tr><td colspan="6">{loaded ? $t('没有符合条件的记录') : $t('加载中')}</td></tr>{/each}
      </tbody>
    </table>
  </div>
</div>
{#if editor}<QuotationEditor quoteId={selected} {canEdit} on:close={() => (editor = false)} />{/if}

<style>
  .page {
    width: 100%;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding: 1.4rem;
    gap: 1rem;
    color: var(--theme-content-color);
  }
  header,
  .filters {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.55rem;
  }
  header {
    justify-content: space-between;
  }
  h1 {
    margin: 0;
    font-size: var(--theme-title-size);
  }
  label {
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
  select option {
    background: var(--theme-surface);
  }
  button {
    cursor: pointer;
  }
  .link {
    padding: 0;
    border: 0;
    background: transparent;
    text-decoration: underline;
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
    padding: 0.65rem;
    border-bottom: 1px solid var(--theme-divider-color);
    white-space: nowrap;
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
