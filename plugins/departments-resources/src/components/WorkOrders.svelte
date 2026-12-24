<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import contact, { formatName, type Employee } from '@hcengineering/contact'
  import {
    AccountRole,
    SortingOrder,
    getCurrentAccount,
    hasAccountRole,
    type AccountUuid,
    type Ref
  } from '@hcengineering/core'
  import departments, { workOrderKindName, type DepartmentAccess, type WorkOrder } from '@hcengineering/departments'
  import hr from '@hcengineering/hr'
  import { createQuery, departmentModuleLevel, getClient } from '@hcengineering/presentation'
  import { Label, languageStore, WorkSurface } from '@hcengineering/ui'
  import { tick } from 'svelte'
  import WorkOrderDetail from './WorkOrderDetail.svelte'

  const account = getCurrentAccount()
  const me = account.uuid
  const hierarchy = getClient().getHierarchy()
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  let items: WorkOrder[] = []
  let loaded = false
  let staff: Employee[] = []
  let teams: DepartmentAccess[] = []
  let search = ''
  let state: 'all' | 'mine' | 'open' | 'done' = 'all'
  let picked: Ref<WorkOrder> | undefined
  /** undefined: the list; 'new': a new one; otherwise the work order that is open. */
  let opened: Ref<WorkOrder> | 'new' | undefined
  let page: HTMLElement
  let place = 0

  createQuery().query(
    departments.class.WorkOrder,
    {},
    (found) => {
      items = found
      loaded = true
    },
    { sort: { number: SortingOrder.Descending } }
  )
  createQuery().query(contact.mixin.Employee, { active: true }, (found) => {
    staff = found
      .filter((it) => it.personUuid != null)
      .sort((a, b) => formatName(a.name).localeCompare(formatName(b.name)))
  })
  createQuery().query(hr.class.Department, {}, (found) => {
    teams = found.flatMap((it) => hierarchy.asIf(it, departments.mixin.DepartmentAccess) ?? [])
  })

  $: canWrite = hasAccountRole(account, AccountRole.User) && $departmentModuleLevel('orders') !== 'none'
  $: admin =
    account.role === AccountRole.Owner ||
    account.role === AccountRole.Maintainer ||
    teams.some((it) => !it.archived && it.administrators.includes(me))
  $: person = (uuid: AccountUuid): string => {
    const found = staff.find((it) => it.personUuid === uuid)
    return found === undefined ? '-' : formatName(found.name)
  }
  $: words = search
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter((it) => it !== '')
  $: shown = items
    .filter((it) => {
      if (state === 'mine' && it.actor !== me && it.assignee !== me) return false
      if ((state === 'open' && it.signature !== null) || (state === 'done' && it.signature === null)) return false
      const text = [it.number, it.title, it.customer, it.orderNumber, person(it.assignee)].join(' ').toLocaleLowerCase()
      return words.every((word) => text.includes(word))
    })
    .sort((a, b) => b.number.localeCompare(a.number, undefined, { numeric: true }))
  $: day = new Intl.DateTimeFormat($languageStore === 'zh' ? 'zh-CN' : 'en-GB', {
    timeZone: 'Asia/Singapore',
    month: 'short',
    day: 'numeric'
  })
  $: filters = [
    { id: 'all', label: L('全部', 'All') },
    { id: 'mine', label: L('我的', 'Mine') },
    { id: 'open', label: L('待签名', 'To be signed') },
    { id: 'done', label: L('已完成', 'Completed') }
  ] as const

  async function open (id: Ref<WorkOrder> | 'new'): Promise<void> {
    place = page.scrollTop
    opened = id
    await tick()
    page.scrollTop = 0
  }
  async function close (): Promise<void> {
    if (opened !== 'new') picked = opened
    opened = undefined
    await tick()
    page.scrollTop = place
  }
</script>

<WorkSurface>
  <div class="page" bind:this={page}>
    {#if opened !== undefined}
      {#key opened}
        <WorkOrderDetail
          id={opened === 'new' ? undefined : opened}
          {staff}
          {admin}
          {canWrite}
          on:back={close}
          on:created={(event) => {
            opened = event.detail
          }}
        />
      {/key}
    {:else}
      <header>
        <h2><Label label={departments.string.WorkOrders} /></h2>
        {#if canWrite}<button
            type="button"
            class="work-surface-button work-surface-primary"
            on:click={() => open('new')}>{L('新建工作单', 'New work order')}</button
          >{/if}
      </header>
      <div class="filters">
        <input
          type="search"
          bind:value={search}
          placeholder={L('搜索编号、客户、工作、负责人', 'Search number, customer, job, person')}
          aria-label={L('搜索', 'Search')}
        />
        <div class="work-surface-tabs">
          {#each filters as filter}<button
              type="button"
              aria-pressed={state === filter.id}
              on:click={() => {
                state = filter.id
              }}>{filter.label}</button
            >{/each}
        </div>
      </div>
      {#if shown.length === 0}
        <p>
          {!loaded
            ? L('正在读取', 'Loading')
            : items.length === 0
              ? L(
                '还没有工作单。外出维修、售后或安装时，按“新建工作单”。',
                'No work orders yet. Make one for each repair, service visit or installation.'
              )
              : L('没有符合的工作单。', 'No matching work orders.')}
        </p>
      {:else}
        <div class="list work-surface-card" role="table" aria-label={L('工作单', 'Work orders')}>
          <div class="row head" role="row">
            <span role="columnheader">{L('编号', 'Number')}</span><span role="columnheader"
              >{L('客户 / 工作', 'Customer / job')}</span
            ><span role="columnheader">{L('类型', 'Type')}</span>
            <span role="columnheader">{L('负责人', 'In charge')}</span><span role="columnheader"
              >{L('日期', 'Date')}</span
            ><span role="columnheader">{L('状态', 'Status')}</span><span role="columnheader"></span>
          </div>
          {#each shown as item (item._id)}
            <!-- svelte-ignore a11y-click-events-have-key-events a11y-interactive-supports-focus -->
            <div
              class="row item"
              role="row"
              class:picked={picked === item._id}
              title={L('双击打开', 'Double-click to open')}
              on:click={() => {
                picked = item._id
              }}
              on:dblclick={() => open(item._id)}
            >
              <span role="cell" class="number">{item.number}</span>
              <span role="cell" class="job"
                ><b>{item.customer}</b> · {item.title}{item.orderNumber === '' ? '' : ` · ${item.orderNumber}`}</span
              >
              <span role="cell">{workOrderKindName(item.kind, $languageStore === 'zh')}</span>
              <span role="cell">{person(item.assignee)}</span>
              <span role="cell">{day.format(item.date)}</span>
              <span role="cell"
                ><i class:done={item.signature !== null}
                  >{item.signature === null ? L('待签名', 'To be signed') : L('已完成', 'Completed')}</i
                ></span
              >
              <span role="cell" class="act"
                ><button
                  type="button"
                  class="work-surface-button"
                  aria-label={L('详细', 'Details') + ' ' + item.number}
                  on:click|stopPropagation={() => open(item._id)}
                  on:dblclick|stopPropagation>{L('详细', 'Details')}</button
                ></span
              >
            </div>
          {/each}
        </div>
      {/if}
    {/if}
  </div>
</WorkSurface>

<style>
  .page {
    height: 100%;
    min-height: 0;
    box-sizing: border-box;
    padding: 1rem;
    overflow: hidden auto;
    overscroll-behavior: contain;
    scroll-padding-bottom: 6rem;
    color: var(--theme-text);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }
  h2 {
    margin: 0;
    font-size: 1.35rem;
    color: var(--theme-heading);
  }
  .filters {
    display: flex;
    align-items: center;
    gap: 0.5rem 1.25rem;
    flex-wrap: wrap;
    margin: 0.5rem 0;
  }
  input {
    flex: 0 1 22rem;
    min-width: 0;
    min-height: 2.5rem;
    box-sizing: border-box;
    padding: 0.4rem 0.7rem;
    font: inherit;
    color: var(--theme-heading);
    background: var(--theme-surface);
    border: 1px solid var(--theme-control-border);
    border-radius: 0.4rem;
  }
  .row {
    display: grid;
    grid-template-columns: 6rem minmax(0, 1fr) 6rem 8rem 5.5rem 6rem auto;
    gap: 0.9rem;
    align-items: center;
    padding: 0.45rem 1rem;
    border-bottom: 1px solid var(--theme-line);
  }
  .row:last-child {
    border-bottom: 0;
  }
  .head {
    color: var(--theme-muted);
    min-height: 2.25rem;
  }
  .head span:last-child {
    width: 4.25rem;
  }
  .item {
    cursor: default;
    user-select: none;
    touch-action: manipulation;
  }
  .item:hover,
  .picked {
    background: var(--theme-active-surface);
  }
  .number {
    font-weight: 700;
    color: var(--theme-heading);
  }
  .job {
    overflow-wrap: anywhere;
  }
  .job b {
    font-weight: 600;
    color: var(--theme-heading);
  }
  .act {
    width: 4.25rem;
  }
  i {
    display: inline-block;
    padding: 0.15rem 0.5rem;
    border-radius: 0.35rem;
    font-style: normal;
    font-size: 0.8125rem;
    font-weight: 600;
    white-space: nowrap;
    background: #fff0cc;
    color: #6b4100;
  }
  i.done {
    background: #1a7a43;
    color: #fff;
  }
  @media (max-width: 900px) {
    .head {
      display: none;
    }
    .row {
      grid-template-columns: auto minmax(0, 1fr) auto;
      gap: 0.25rem 0.75rem;
      padding: 0.75rem 0.85rem;
    }
    .job {
      grid-column: 1 / 3;
      grid-row: 2;
    }
    .item span:nth-child(3) {
      grid-row: 1;
      grid-column: 2;
    }
    .item span:nth-child(4) {
      grid-column: 1;
      grid-row: 3;
    }
    .item span:nth-child(5) {
      grid-column: 2;
      grid-row: 3;
      white-space: nowrap;
    }
    .item span:nth-child(6) {
      grid-column: 3;
      grid-row: 1;
      justify-self: end;
    }
    .act {
      grid-column: 3;
      grid-row: 2 / 4;
      justify-self: end;
    }
    input {
      flex-basis: 100%;
    }
  }
</style>
