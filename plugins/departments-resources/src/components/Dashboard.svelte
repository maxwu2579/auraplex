<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { dashboardListDestinations } from '@hcengineering/core'
  import type {
    DashboardCardId,
    DashboardRow,
    DashboardTile,
    DashboardTotal,
    OperationDomain
  } from '@hcengineering/core'
  import { translateCB } from '@hcengineering/platform'
  import { formatName } from '@hcengineering/contact'
  import departments, { singaporeClock, taskDayMs } from '@hcengineering/departments'
  import { getClient } from '@hcengineering/presentation'
  import {
    getCurrentLocation,
    Label,
    navigate,
    WorkSurface,
    WorkDateInput,
    showPanel,
    languageStore
  } from '@hcengineering/ui'
  import CustomerReplyQueue from './CustomerReplyQueue.svelte'
  import DashboardMetric from './DashboardMetric.svelte'

  const s = departments.string
  const client = getClient()
  let otherRangesLabel = ''
  let fromLabel = ''
  let toLabel = ''
  $: {
    translateCB(s.DashboardOtherRanges, {}, $languageStore, (label) => {
      otherRangesLabel = label
    })
    translateCB(s.DashboardFrom, {}, $languageStore, (label) => {
      fromLabel = label
    })
    translateCB(s.DashboardTo, {}, $languageStore, (label) => {
      toLabel = label
    })
  }
  const domain = 'dashboard' as OperationDomain
  const options = [
    s.DashboardToday,
    s.DashboardYesterday,
    s.DashboardThisWeek,
    s.DashboardLastWeek,
    s.DashboardThisMonth,
    s.DashboardLastMonth,
    s.DashboardSeven,
    s.DashboardThirty,
    s.DashboardNinety,
    s.DashboardThisQuarter,
    s.DashboardThisYear,
    s.DashboardAll
  ]
  const format = (timestamp: number): string => singaporeClock(timestamp).date
  const start = (date: string): number => Date.parse(date + 'T00:00:00+08:00')
  const today = start(format(Date.now()))
  const parts = new Date(today + 8 * 3600000)
  type Names = Array<{ id: string, name: string }>
  interface Report {
    allowed: DashboardCardId[]
    tiles: DashboardTile[]
    defaults: DashboardTile[]
    totals: Partial<Record<DashboardCardId, DashboardTotal>>
    people: Names
    departments: Names
  }
  let from = format(today)
  let to = from
  const mainPeriods = [0, 2, 4, 7]
  const otherPeriods = [1, 3, 5, 6, 8, 9, 10, 11]
  let period = 0
  let unowned = 0
  let unownedVisible = false
  let employee = ''
  let department = ''
  let data: Report | undefined
  let editing = false
  let chart = false
  let tiles: DashboardTile[] = []
  let dragging: DashboardCardId | undefined
  let add: DashboardCardId | '' = ''
  let failed = false
  let busy = false
  let selected: DashboardCardId | undefined
  let details: DashboardRow[] = []
  let serial = 0

  function changePeriod (index: number): void {
    if (index === -1) period = index
    else preset(index)
  }

  function preset (index: number): void {
    period = index
    const weekday = (parts.getUTCDay() + 6) % 7
    const monday = today - weekday * taskDayMs
    const localMonth = (month: number): number => Date.UTC(parts.getUTCFullYear(), month, 1) - 8 * 3600000
    const month = parts.getUTCMonth()
    const starts = [
      today,
      today - taskDayMs,
      monday,
      monday - 7 * taskDayMs,
      localMonth(month),
      localMonth(month - 1),
      today - 6 * taskDayMs,
      today - 29 * taskDayMs,
      today - 89 * taskDayMs,
      localMonth(month - (month % 3)),
      localMonth(0),
      0
    ]
    const ends = [today, today - taskDayMs, today, monday - taskDayMs, today, localMonth(month) - taskDayMs]
    from = format(starts[index])
    to = format(ends[index] ?? today)
    void refresh()
  }

  function filters (op: string): Record<string, unknown> {
    return { op, from: Math.max(0, start(from)), to: start(to) + taskDayMs, employee, department }
  }

  async function refresh (): Promise<void> {
    const ticket = ++serial
    busy = true
    failed = false
    selected = undefined
    try {
      const { value } = await client.domainRequest<Report>(domain, filters('report'))
      if (ticket !== serial) return
      data = value
      if (!editing) tiles = value.tiles
    } catch {
      if (ticket === serial) failed = true
    } finally {
      if (ticket === serial) busy = false
    }
  }

  async function look (metric: DashboardCardId): Promise<void> {
    const destination = dashboardListDestinations[metric]
    if (destination !== undefined) {
      const current = getCurrentLocation()
      navigate({
        path: [...current.path.slice(0, 2), ...destination],
        query: {
          dashboard: metric,
          from: String(Math.max(0, start(from))),
          to: String(start(to) + taskDayMs),
          employee,
          department
        }
      })
      return
    }
    const ticket = ++serial
    try {
      const { value } = await client.domainRequest<DashboardRow[]>(domain, { ...filters('detail'), metric })
      if (ticket !== serial) return
      selected = metric
      details = value
    } catch {
      if (ticket === serial) failed = true
    } finally {
      if (ticket === serial) busy = false
    }
  }

  async function save (layout: DashboardTile[]): Promise<void> {
    try {
      const { value } = await client.domainRequest<{ success?: boolean }>(domain, { op: 'save', tiles: layout })
      if (value?.success === false) throw new Error('Layout changed')
      editing = false
      await refresh()
    } catch {
      failed = true
    }
  }

  function reorder (id: DashboardCardId, target: DashboardCardId): void {
    if (id === target) return
    const item = tiles.find((tile) => tile.id === id)
    if (item === undefined) return
    const next = tiles.filter((tile) => tile.id !== id)
    next.splice(
      next.findIndex((tile) => tile.id === target),
      0,
      item
    )
    tiles = next
  }

  function moveButton (id: DashboardCardId, offset: number): void {
    const items = [...tiles]
    const index = items.findIndex((tile) => tile.id === id)
    const target = index + offset
    if (index < 0 || target < 0 || target >= items.length) return
    const item = items[index]
    items[index] = items[target]
    items[target] = item
    tiles = items
  }

  function open (href: string): void {
    const [component, id, cls] = decodeURIComponent(href.slice(1)).split('|')
    if (component && id && cls) showPanel(component as any, id, cls, 'content')
  }

  onMount(() => {
    void refresh()
  })
</script>

<WorkSurface>
  <div class="dashboard work-page">
    <header>
      <h1><Label label={s.Dashboard} /></h1>
      <button
        aria-pressed={!chart}
        on:click={() => {
          chart = false
          selected = undefined
        }}><Label label={s.DashboardNumber} /></button
      >
      <button
        aria-pressed={chart}
        on:click={() => {
          chart = true
          selected = undefined
        }}><Label label={s.DashboardChart} /></button
      >
      <button disabled={busy} on:click={refresh}><Label label={s.DashboardRefresh} /></button>
      <button
        on:click={() => {
          editing = !editing
          if (!editing) tiles = data?.tiles ?? []
        }}><Label label={editing ? s.DashboardCancel : s.DashboardEdit} /></button
      >
    </header>
    <div class="filters work-controls">
      <label
        ><Label label={s.DashboardRange} />
        <select
          value={period}
          on:change={(event) => {
            changePeriod(Number(event.currentTarget.value))
          }}
        >
          {#each mainPeriods as index}<option value={index}><Label label={options[index]} /></option>{/each}
          <option value={-1}><Label label={s.DashboardCustom} /></option>
          <optgroup label={otherRangesLabel}>
            {#each otherPeriods as index}<option value={index}><Label label={options[index]} /></option>{/each}
          </optgroup>
        </select>
      </label>
      <label class="employee-filter"
        ><span><Label label={s.DashboardEmployee} /></span><select bind:value={employee} on:change={refresh}>
          <option value=""><Label label={s.DashboardEveryone} /></option>
          {#each data?.people ?? [] as person (person.id)}<option value={person.id}>{formatName(person.name)}</option
            >{/each}
        </select></label
      >
      <label
        ><Label label={s.DashboardDepartment} /><select bind:value={department} on:change={refresh}>
          <option value=""><Label label={s.DashboardAll} /></option>
          {#each data?.departments ?? [] as dept (dept.id)}<option value={dept.id}>{dept.name}</option>{/each}
        </select></label
      >
    </div>
    {#if period === -1}
      <div class="filters work-controls">
        <div class="date-field">
          <Label label={s.DashboardFrom} /><WorkDateInput bind:value={from} name={fromLabel} allowClear={false} />
        </div>
        <div class="date-field">
          <Label label={s.DashboardTo} /><WorkDateInput bind:value={to} name={toLabel} allowClear={false} />
        </div>
      </div>
    {/if}
    {#if failed}<p role="alert"><Label label={s.DashboardError} /></p>{/if}
    {#if editing && data}
      <div class="filters work-controls">
        <select aria-label="+" bind:value={add}>
          <option value=""><Label label={s.DashboardAdd} /></option>
          {#each data.allowed.filter((id) => !tiles.some((tile) => tile.id === id)) as id (id)}
            <option value={id}><Label label={s[`Dashboard_${id}`]} /></option>
          {/each}
        </select>
        <button
          disabled={add === ''}
          on:click={() => {
            if (add !== '') tiles = [...tiles, { id: add, size: 'small' }]
            add = ''
          }}><Label label={s.DashboardAdd} /></button
        >
        <button on:click={() => save(tiles)}><Label label={s.DashboardSave} /></button>
        <button on:click={() => save(data?.defaults ?? [])}><Label label={s.DashboardReset} /></button>
      </div>
    {/if}
    {#if selected}
      <div class="detail">
        <header>
          <h2><Label label={s[`Dashboard_${selected}`]} /></h2>
          <button
            on:click={() => {
              selected = undefined
            }}><Label label={s.DashboardBack} /></button
          >
        </header>
        <p>{from} → {to}</p>
        {#each details as row (row.id)}
          <p>
            {#if row.href}<button
                on:click={() => {
                  if (row.href) open(row.href)
                }}>{row.title}</button
              >{:else}{row.title}{/if}
            · {format(row.at)}
          </p>
        {:else}<p><Label label={s.DashboardEmpty} /></p>{/each}
      </div>
    {:else}
      {#if data !== undefined && !busy && !editing && period !== 4 && unowned === 0 && tiles.some((tile) => data?.totals[tile.id] !== undefined) && tiles.every((tile) => (data?.totals[tile.id]?.value ?? 0) === 0)}
        <div class="range-hint work-panel">
          <Label label={s.DashboardEmptyRange} />
          <button
            on:click={() => {
              preset(4)
            }}><Label label={s.DashboardThisMonth} /></button
          >
        </div>
      {/if}
      <div class="tiles">
        {#each tiles as tile (tile.id)}
          {@const value = data?.totals[tile.id]}
          {@const count = tile.id === 'inboxUnowned' && unownedVisible ? unowned : (value?.value ?? 0)}
          <article
            class="work-surface-card"
            class:wide={tile.size === 'wide'}
            class:attention={count > 0 && ['mineApproval', 'orderUrgent', 'inboxUnowned'].includes(tile.id)}
            class:overdue={count > 0 && tile.id === 'orderLate'}
            draggable={editing}
            on:dragstart={(event) => {
              dragging = tile.id
              event.dataTransfer?.setData('text/plain', tile.id)
            }}
            on:dragover|preventDefault
            on:drop|preventDefault={() => {
              if (dragging) reorder(dragging, tile.id)
              dragging = undefined
            }}
          >
            {#if editing}
              <div class="edit">
                <button
                  on:click={() => {
                    moveButton(tile.id, -1)
                  }}
                  aria-label="↑">↑</button
                >
                <button
                  on:click={() => {
                    moveButton(tile.id, 1)
                  }}
                  aria-label="↓">↓</button
                >
                <button
                  on:click={() => {
                    tiles = tiles.map((item) =>
                      item.id === tile.id ? { ...item, size: item.size === 'wide' ? 'small' : 'wide' } : item
                    )
                  }}
                >
                  <Label label={tile.size === 'wide' ? s.DashboardSmall : s.DashboardWide} />
                </button>
                <button
                  on:click={() => {
                    tiles = tiles.filter((item) => item.id !== tile.id)
                  }}><Label label={s.DashboardRemove} /></button
                >
              </div>
            {/if}
            {#if tile.id === 'inboxUnowned'}
              {#if unownedVisible}
                <h2 class="reply-title"><Label label={s.Dashboard_inboxUnowned} /></h2>
                <strong class="reply-total">{unowned}</strong>
              {/if}
              <CustomerReplyQueue showEmpty compact bind:count={unowned} bind:available={unownedVisible} />
            {:else if value}
              <DashboardMetric metric={tile.id} {value} charts={chart} on:click={() => look(tile.id)} />
            {/if}
          </article>
        {/each}
      </div>
    {/if}
  </div>
</WorkSurface>

<style>
  .dashboard {
    container-type: inline-size;
    padding: clamp(var(--theme-work-gap-md), 3vw, var(--theme-work-gap-xl));
    overflow: auto;
    flex: 1;
    color: var(--theme-caption-color);
  }
  header,
  .filters,
  .edit {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--theme-work-gap);
    margin-bottom: var(--theme-work-gap-md);
  }
  header h1,
  header h2 {
    margin: 0;
    margin-inline-end: auto;
  }
  button,
  input,
  select {
    color: var(--theme-caption-color);
    background: var(--theme-button-default);
    border: 1px solid var(--theme-divider-color);
    border-radius: var(--theme-card-radius);
    padding: var(--theme-work-gap-xs) var(--theme-work-gap);
  }
  button[aria-pressed='true'],
  .detail button {
    color: var(--theme-link-color);
  }
  label {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }
  .employee-filter {
    min-width: 0;
    max-width: 100%;
  }
  .employee-filter span {
    flex: 0 0 auto;
    white-space: nowrap;
  }
  .employee-filter select {
    min-width: 0;
  }
  .filters .date-field {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--theme-work-gap);
  }
  .filters label {
    min-width: 0;
    max-width: 100%;
    flex-wrap: wrap;
  }
  .filters select {
    min-width: 0;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(
      auto-fill,
      minmax(min(100%, max(14rem, calc((100% - 3 * var(--theme-work-gap-md)) / 4))), 1fr)
    );
    gap: var(--theme-work-gap-md);
  }
  article.work-surface-card {
    padding: var(--theme-card-padding);
    border: 1px solid var(--theme-divider-color);
    background: var(--theme-popup-color);
    border-radius: var(--theme-dashboard-radius);
    box-shadow: var(--theme-card-shadow);
    min-width: 0;
  }
  article.attention {
    border-inline-start: var(--theme-work-gap-xs) solid var(--theme-warn);
  }
  article.overdue {
    border-inline-start: var(--theme-work-gap-xs) solid var(--theme-overdue);
  }
  .range-hint {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--theme-work-gap);
    margin-block-end: var(--theme-work-gap-md);
    padding: var(--theme-work-gap) var(--theme-card-padding);
    color: var(--theme-muted);
  }
  .reply-title {
    font-size: var(--theme-body-size);
    margin: 0 0 var(--theme-work-gap-xs);
    color: var(--theme-heading);
  }
  .reply-total {
    font-size: var(--theme-metric-size);
    font-variant-numeric: tabular-nums;
  }
  .wide {
    grid-column: span 2;
  }
  [role='alert'] {
    color: var(--theme-error-color);
  }
  @container (max-width: 29rem) {
    .wide {
      grid-column: span 1;
    }
  }
</style>
