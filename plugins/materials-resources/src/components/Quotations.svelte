<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { AccountRole, getCurrentAccount, hasAccountRole, SortingOrder, type Ref } from '@hcengineering/core'
  import attachment, { type Photo } from '@hcengineering/attachment'
  import contact, { formatName } from '@hcengineering/contact'
  import { createQuery, departmentModuleLevel } from '@hcengineering/presentation'
  import materials, {
    defaultPriceCurrency,
    quotationMaterialSearch,
    priceDateLabel,
    type Material,
    type ReferencePriceChange
  } from '@hcengineering/materials'
  import { chinese, t } from '../trStore'
  import { materialManagers } from '../materialManagers'
  import PhotoDialog from './PhotoDialog.svelte'
  import QuotationEditor from './QuotationEditor.svelte'
  import QuotationHistory from './QuotationHistory.svelte'
  import QuotationSettingsDialog from './QuotationSettingsDialog.svelte'
  import QuotationThumbnail from './QuotationThumbnail.svelte'
  import ReferencePriceDialog from './ReferencePriceDialog.svelte'
  import ReferencePriceImportDialog from './ReferencePriceImportDialog.svelte'

  const account = getCurrentAccount()
  const managers = materialManagers()
  const viewKey = 'materials:quotation-price-view:' + account.uuid
  type View = 'grid' | 'list'
  function savedView (): View {
    try {
      return localStorage.getItem(viewKey) === 'grid' ? 'grid' : 'list'
    } catch {
      return 'list'
    }
  }
  let view = savedView()
  let all: Material[] = []
  let loaded = false
  let search = ''
  let category = ''
  let withPhotos = false
  let priceFilter: '' | 'priced' | 'unpriced' = ''
  let page = 0
  const pageSize = 36
  let checking = new Set<Ref<Material>>()
  let photos = new Map<Ref<Material>, Photo>()
  let people = new Map<string, string>()
  let preview: Material | undefined
  let pricing: Material[] | undefined
  let drafting: Material[] | undefined
  let history = false
  let settings = false
  let importing = false

  const photoQuery = createQuery()
  const photoIndexQuery = createQuery()
  let photographed: Set<Ref<Material>> | undefined
  const authors = createQuery()
  createQuery().query(
    materials.class.Material,
    {},
    (docs) => {
      all = docs
      loaded = true
    },
    { sort: { code: SortingOrder.Ascending } }
  )
  $: canEdit = hasAccountRole(account, AccountRole.User) && $departmentModuleLevel('materials') === 'edit'
  $: canPrice = canEdit && $managers.supervisor
  $: categories = [...new Set(all.map((item) => item.category).filter(Boolean))].sort()
  $: if (withPhotos) {
    photoIndexQuery.query(
      attachment.class.Photo,
      { attachedToClass: materials.class.Material },
      (docs) => {
        photographed = new Set(docs.map((photo) => photo.attachedTo as Ref<Material>))
      },
      { projection: { attachedTo: 1 } }
    )
  } else {
    photoIndexQuery.unsubscribe()
    photographed = undefined
  }
  $: items = all.filter(
    (item) =>
      (category === '' || item.category === category) &&
      (!withPhotos || (photographed?.has(item._id) ?? (item.photos ?? 0) > 0)) &&
      (priceFilter === '' || (priceFilter === 'priced') === (item.referencePrice !== undefined)) &&
      quotationMaterialSearch(item, search)
  )
  $: maxPage = Math.max(0, Math.ceil(items.length / pageSize) - 1)
  $: currentPage = Math.min(page, maxPage)
  $: visible = items.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  $: byId = new Map(all.map((item) => [item._id, item]))
  $: selected = [...checking].flatMap((id) => byId.get(id) ?? [])
  $: if (visible.length > 0 && !history) {
    photoQuery.query(
      attachment.class.Photo,
      { attachedTo: { $in: visible.map((item) => item._id) } },
      (docs) => {
        const first = new Map<Ref<Material>, Photo>()
        for (const photo of docs) {
          const id = photo.attachedTo as Ref<Material>
          if (!first.has(id)) first.set(id, photo)
        }
        photos = first
      },
      { sort: { createdOn: SortingOrder.Ascending, _id: SortingOrder.Ascending } }
    )
  }
  $: if (view === 'list') {
    const actors = [
      ...new Set(
        visible.flatMap((item) => {
          const edit = lastPrice(item)
          return edit === undefined ? [] : [edit.actor]
        })
      )
    ]
    if (actors.length > 0) {
      authors.query(contact.class.Person, { personUuid: { $in: actors } }, (docs) => {
        people = new Map(docs.map((person) => [String(person.personUuid), formatName(person.name)]))
      })
    }
  }

  function switchView (value: View): void {
    view = value
    try {
      localStorage.setItem(viewKey, value)
    } catch {}
  }

  function toggle (id: Ref<Material>): void {
    const next = new Set(checking)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    checking = next
  }

  function lastPrice (item: Material): ReferencePriceChange | undefined {
    const entries = item.referencePriceHistory ?? []
    return entries[entries.length - 1]
  }
  $: numberFormat = new Intl.NumberFormat($chinese ? 'zh' : 'en', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
</script>

{#if history}
  <QuotationHistory on:close={() => (history = false)} />
{:else}
  <section class="page work-page" aria-label={$t('物料价格表')}>
    <header>
      <div class="page-title">
        <h1>{$t('物料价格表')}</h1>
        {#if canEdit}<span>{$t('勾选物料后导出报价单')}</span>{/if}
      </div>
      <div class="controls">
        {#if canPrice}<button disabled={!loaded} on:click={() => (importing = true)}>{$t('导入价格')}</button>{/if}
        <button on:click={() => (history = true)}>{$t('历史报价')}</button>
        {#if canEdit}<button on:click={() => (settings = true)}>{$t('报价单设置')}</button>{/if}
      </div>
    </header>
    <div class="controls filters work-controls">
      <input
        aria-label={$t('搜索物料')}
        placeholder={$t('搜编号、名称、型号、类别、品牌')}
        bind:value={search}
        on:input={() => (page = 0)}
      />
      <select aria-label={$t('类别')} bind:value={category} on:change={() => (page = 0)}>
        <option value="">{$t('全部')}</option>
        {#each categories as value}<option {value}>{value}</option>{/each}
      </select>
      <label><input type="checkbox" bind:checked={withPhotos} on:change={() => (page = 0)} />{$t('只看有图片')}</label>
      <select aria-label={$t('定价')} bind:value={priceFilter} on:change={() => (page = 0)}>
        <option value="">{$t('全部价格')}</option>
        <option value="priced">{$t('已定价')}</option>
        <option value="unpriced">{$t('未定价')}</option>
      </select>
      <div class="view controls work-surface-tabs">
        <button
          aria-pressed={view === 'grid'}
          on:click={() => {
            switchView('grid')
          }}>{$t('图片模式')}</button
        >
        <button
          aria-pressed={view === 'list'}
          on:click={() => {
            switchView('list')
          }}>{$t('列表模式')}</button
        >
      </div>
    </div>
    <div class="results">
      {#if visible.length === 0}
        <p role="status">{loaded ? $t('没有符合条件的记录') : $t('加载中')}</p>
      {:else}
        {#if view === 'list'}
          <div class="list header-row">
            <span></span><span>{$t('图片')}</span><span>{$t('编号')}</span><span>{$t('名称')}</span>
            <span>{$t('默认价格')}</span><span>{$t('价格年月')}</span><span>{$t('最后改价')}</span>
          </div>
        {/if}
        <div class:grid={view === 'grid'}>
          {#each visible as item (item._id)}
            {@const change = lastPrice(item)}
            {@const price =
              item.referencePrice === undefined
                ? $t('未定价')
                : (item.referenceCurrency ?? defaultPriceCurrency) + ' ' + numberFormat.format(item.referencePrice)}
            <article class:card={view === 'grid'} class:list={view === 'list'} class:checked={checking.has(item._id)}>
              {#if canEdit}
                <input
                  class="select-item"
                  type="checkbox"
                  checked={checking.has(item._id)}
                  on:change={() => {
                    toggle(item._id)
                  }}
                  aria-label={$t('选择物料 {code}').replace('{code}', () => item.code)}
                />
              {:else}<span></span>{/if}
              <button
                class="thumb"
                aria-label={$t('预览图片') + ' ' + item.name}
                on:click={() => (preview = item)}
                disabled={!photos.has(item._id)}
              >
                <QuotationThumbnail
                  file={photos.get(item._id)?.file}
                  name={item.name}
                  size={view === 'grid' ? 320 : 96}
                />
              </button>
              <span class="code">{item.code}</span>
              <strong class="name">{item.name}</strong>
              {#if canPrice}<button
                  class="price"
                  on:click={() => (pricing = [item])}
                  aria-label={$t('设定默认价格') + ' ' + item.code}>{price}</button
                >
              {:else}<span class="price">{price}</span>{/if}
              {#if view === 'list'}
                <span class="price-date"
                  ><small>{$t('价格年月')}</small>{priceDateLabel(item.referenceYear, item.referenceMonth)}</span
                >
                <span class="price-history"
                  ><small>{$t('最后改价')}</small>{change === undefined
                    ? '—'
                    : (people.get(String(change.actor)) ?? change.actor) +
                      ' · ' +
                      new Date(change.time).toLocaleString()}</span
                >
              {/if}
            </article>
          {/each}
        </div>
      {/if}
    </div>
    <div class="navigation controls">
      <span
        >{$t('第 {current} / {total} 页')
          .replace('{current}', String(currentPage + 1))
          .replace('{total}', String(maxPage + 1))}</span
      >
      <button disabled={currentPage === 0} on:click={() => (page = currentPage - 1)}>{$t('上一页')}</button>
      <button disabled={currentPage === maxPage} on:click={() => (page = currentPage + 1)}>{$t('下一页')}</button>
    </div>
    {#if canEdit}
      <footer class="controls">
        <strong>{$t('已选 {count} 个物料').replace('{count}', String(selected.length))}</strong>
        {#if canPrice}<button disabled={selected.length === 0} on:click={() => (pricing = selected)}
            >{$t('批量设定默认价格')}</button
          >{/if}
        <button disabled={selected.length === 0} on:click={() => (checking = new Set())}>{$t('清空')}</button>
        <button
          class="primary"
          disabled={selected.length === 0 || selected.length > 200}
          on:click={() => (drafting = selected)}
        >
          {$t('导出报价单')} →
        </button>
        {#if selected.length > 200}<small role="status">{$t('一张报价单最多 200 行')}</small>{/if}
      </footer>
    {/if}
  </section>
{/if}

{#if preview !== undefined}<PhotoDialog material={preview} on:close={() => (preview = undefined)} />{/if}
{#if importing && canPrice}<ReferencePriceImportDialog materials={all} on:close={() => (importing = false)} />{/if}
{#if pricing !== undefined}<ReferencePriceDialog items={pricing} on:close={() => (pricing = undefined)} />{/if}
{#if drafting !== undefined}<QuotationEditor seed={drafting} {canEdit} on:close={() => (drafting = undefined)} />{/if}
{#if settings}<QuotationSettingsDialog
    administrator={$managers.administrator}
    on:close={() => (settings = false)}
  />{/if}

<style>
  .page {
    container-type: inline-size;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: var(--theme-work-gap-md);
    padding: var(--theme-work-gap-lg);
  }
  header,
  .controls,
  label {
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
  .page-title {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--theme-work-gap);
  }
  .page-title > span {
    color: var(--theme-muted);
    font-size: var(--theme-body-size);
  }
  .filters > input {
    flex: 1;
    min-width: min(16rem, 100%);
  }
  .filters select {
    min-width: 0;
    max-width: 100%;
  }
  .view {
    margin-left: auto;
  }
  button,
  input:not([type='checkbox']),
  select {
    font: inherit;
    border: 1px solid var(--theme-button-border);
    background: var(--theme-button-default);
    color: var(--theme-content-color);
    border-radius: var(--theme-card-radius);
    padding: var(--theme-work-gap-xs) var(--theme-work-gap);
  }
  button {
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.55;
    cursor: default;
  }
  button.primary {
    background: var(--theme-accent);
    color: var(--theme-on-accent);
  }
  .view button {
    border: 0;
    border-radius: 0;
    border-bottom: 2px solid transparent;
    background: transparent;
  }
  .view button[aria-pressed='true'] {
    color: var(--theme-accent);
    border-bottom-color: var(--theme-accent);
  }
  .results {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(12rem, 100%), 1fr));
    gap: 0.7rem;
  }
  .card {
    position: relative;
    padding: 0.65rem;
    display: grid;
    gap: 0.35rem;
    justify-items: start;
    background: var(--theme-surface);
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.55rem;
    min-width: 0;
  }
  .card.checked,
  .list.checked {
    border-color: var(--theme-accent);
  }
  .card .select-item {
    position: absolute;
    z-index: 1;
    top: 0.75rem;
    left: 0.75rem;
  }
  .thumb {
    display: grid;
    place-items: center;
    overflow: hidden;
  }
  .card .thumb {
    width: 100%;
    height: 9rem;
  }
  .code {
    font-size: 0.8rem;
    color: var(--theme-caption-color);
    overflow-wrap: anywhere;
  }
  .name {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .price {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  button.price {
    border: 0;
    background: transparent;
    text-align: start;
    padding: 0;
    color: var(--theme-link-color);
    min-height: var(--theme-row-control-height);
  }
  button.price:hover {
    text-decoration: underline;
  }
  .list {
    display: grid;
    grid-template-columns:
      auto var(--theme-control-height) minmax(0, 1fr) minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, 0.65fr)
      minmax(0, 1.1fr);
    align-items: center;
    gap: var(--theme-work-gap);
    padding: var(--theme-work-gap);
    border-bottom: 1px solid var(--theme-line);
    overflow-wrap: anywhere;
  }
  .price-date small,
  .price-history small {
    display: none;
  }
  @container (max-width: 43rem) {
    .list.header-row {
      display: none;
    }
    .list {
      grid-template-columns: auto var(--theme-control-height) repeat(2, minmax(0, 1fr));
    }
    .list .select-item {
      grid-column: 1;
      grid-row: 1;
    }
    .list .thumb {
      grid-column: 2;
      grid-row: 1 / 3;
    }
    .list .code,
    .list .name {
      grid-column: 3 / -1;
    }
    .list .name {
      grid-row: 2;
    }
    .list .price {
      grid-column: 1 / 3;
    }
    .price-history {
      grid-column: 1 / -1;
    }
    .price-date small,
    .price-history small {
      display: block;
      color: var(--theme-muted);
      font-size: var(--theme-section-size);
    }
  }
  .header-row {
    position: sticky;
    top: 0;
    background: var(--theme-surface);
    z-index: 2;
    color: var(--theme-caption-color);
  }
  .list .thumb {
    height: 2.8rem;
    font-size: 0.625rem;
    line-height: 1.1;
  }
  .navigation {
    justify-content: flex-end;
  }
  footer {
    border-top: 1px solid var(--theme-divider-color);
    justify-content: flex-end;
    padding-top: 0.65rem;
  }
  footer strong {
    margin-right: auto;
  }
  @media (max-width: 40rem) {
    .page {
      padding: var(--theme-work-gap-md);
    }
  }
  @container (max-width: 24rem) {
    .card .thumb {
      height: 7.5rem;
    }
  }
</style>
