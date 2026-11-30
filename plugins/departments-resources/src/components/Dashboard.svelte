<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { dashboardListDestinations } from '@hcengineering/core'
  import type { DashboardCardId, DashboardRow, DashboardTile, DashboardTotal, OperationDomain } from '@hcengineering/core'
  import { formatName } from '@hcengineering/contact'
  import departments, { singaporeClock, taskDayMs } from '@hcengineering/departments'
  import { getClient } from '@hcengineering/presentation'
  import { getCurrentLocation, Label, navigate, WorkSurface, showPanel } from '@hcengineering/ui'
  import CustomerReplyQueue from './CustomerReplyQueue.svelte'
  import DashboardMetric from './DashboardMetric.svelte'

  const s = departments.string
  const client = getClient()
  const domain = 'dashboard' as OperationDomain
  const options = [
    s.DashboardToday, s.DashboardYesterday, s.DashboardThisWeek, s.DashboardLastWeek, s.DashboardThisMonth, s.DashboardLastMonth,
    s.DashboardSeven, s.DashboardThirty, s.DashboardNinety, s.DashboardThisQuarter, s.DashboardThisYear, s.DashboardAll
  ]
  const format = (timestamp: number): string => singaporeClock(timestamp).date
  const start = (date: string): number => Date.parse(date + 'T00:00:00+08:00')
  const today = start(format(Date.now()))
  const parts = new Date(today + 8 * 3600000)
  type Names = Array<{ id: string, name: string }>
  interface Report {
    allowed: DashboardCardId[], tiles: DashboardTile[], defaults: DashboardTile[], totals: Partial<Record<DashboardCardId, DashboardTotal>>
    people: Names, departments: Names
  }
  let from = format(today)
  let to = from
  let period = 0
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

  function preset (index: number): void {
    period = index
    const weekday = (parts.getUTCDay() + 6) % 7
    const monday = today - weekday * taskDayMs
    const localMonth = (month: number): number => Date.UTC(parts.getUTCFullYear(), month, 1) - 8 * 3600000
    const month = parts.getUTCMonth()
    const starts = [today, today - taskDayMs, monday, monday - 7 * taskDayMs, localMonth(month), localMonth(month - 1),
      today - 6 * taskDayMs, today - 29 * taskDayMs, today - 89 * taskDayMs, localMonth(month - month % 3), localMonth(0), 0]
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
      navigate({ path: [...current.path.slice(0, 2), ...destination],
        query: { dashboard: metric, from: String(Math.max(0, start(from))), to: String(start(to) + taskDayMs), employee, department } })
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
    } catch { failed = true }
  }

  function reorder (id: DashboardCardId, target: DashboardCardId): void {
    if (id === target) return
    const item = tiles.find((tile) => tile.id === id)
    if (item === undefined) return
    const next = tiles.filter((tile) => tile.id !== id)
    next.splice(next.findIndex((tile) => tile.id === target), 0, item)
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

  onMount(() => { void refresh() })
</script>

<WorkSurface>
<div class="dashboard work-page">
  <header>
    <h1><Label label={s.Dashboard} /></h1>
    <button aria-pressed={!chart} on:click={() => { chart = false }}><Label label={s.DashboardNumber} /></button>
    <button aria-pressed={chart} on:click={() => { chart = true }}><Label label={s.DashboardChart} /></button>
    <button disabled={busy} on:click={refresh}><Label label={s.DashboardRefresh} /></button>
    <button on:click={() => { editing = !editing; if (!editing) tiles = data?.tiles ?? [] }}><Label label={editing ? s.DashboardCancel : s.DashboardEdit} /></button>
  </header>
  <div class="filters work-controls">
    <label><Label label={s.DashboardFrom} /><input type="date" bind:value={from} on:change={() => { period = -1 }} /></label>
    <label><Label label={s.DashboardTo} /><input type="date" bind:value={to} on:change={() => { period = -1 }} /></label>
    <label class="employee-filter"><span><Label label={s.DashboardEmployee} /></span><select bind:value={employee} on:change={refresh}>
      <option value=""><Label label={s.DashboardEveryone} /></option>
      {#each data?.people ?? [] as person (person.id)}<option value={person.id}>{formatName(person.name)}</option>{/each}
    </select></label>
    <label><Label label={s.DashboardDepartment} /><select bind:value={department} on:change={refresh}>
      <option value=""><Label label={s.DashboardAll} /></option>
      {#each data?.departments ?? [] as dept (dept.id)}<option value={dept.id}>{dept.name}</option>{/each}
    </select></label>
  </div>
  <div class="presets work-surface-tabs">
    {#each options as label, index (label)}
      <button class="work-surface-button" aria-pressed={period === index} on:click={() => preset(index)}><Label {label} /></button>
    {/each}
  </div>
  {#if failed}<p role="alert"><Label label={s.DashboardError} /></p>{/if}
  {#if editing && data}
    <div class="filters work-controls">
      <select aria-label="+" bind:value={add}>
        <option value=""><Label label={s.DashboardAdd} /></option>
        {#each data.allowed.filter((id) => !tiles.some((tile) => tile.id === id)) as id (id)}
          <option value={id}><Label label={s[`Dashboard_${id}`]} /></option>
        {/each}
      </select>
      <button disabled={add === ''} on:click={() => { if (add !== '') tiles = [...tiles, { id: add, size: 'small' }]; add = '' }}><Label label={s.DashboardAdd} /></button>
      <button on:click={() => save(tiles)}><Label label={s.DashboardSave} /></button>
      <button on:click={() => save(data?.defaults ?? [])}><Label label={s.DashboardReset} /></button>
    </div>
  {/if}
  {#if selected}
    <div class="detail">
      <header><h2><Label label={s[`Dashboard_${selected}`]} /></h2>
        <button on:click={() => { selected = undefined }}><Label label={s.DashboardBack} /></button>
      </header>
      <p>{from} → {to}</p>
      {#each details as row (row.id)}
        <p>
          {#if row.href}<button on:click={() => { if (row.href) open(row.href) }}>{row.title}</button>{:else}{row.title}{/if}
          · {format(row.at)}
        </p>
      {:else}<p><Label label={s.DashboardEmpty} /></p>{/each}
    </div>
  {:else}
    <div class="tiles">
      {#each tiles as tile (tile.id)}
        {@const value = data?.totals[tile.id]}
        <article class="work-surface-card" class:wide={tile.size === 'wide'} draggable={editing}
          on:dragstart={(event) => { dragging = tile.id; event.dataTransfer?.setData('text/plain', tile.id) }}
          on:dragover|preventDefault on:drop|preventDefault={() => { if (dragging) reorder(dragging, tile.id); dragging = undefined }}>
          {#if editing}
            <div class="edit">
              <button on:click={() => moveButton(tile.id, -1)} aria-label="↑">↑</button>
              <button on:click={() => moveButton(tile.id, 1)} aria-label="↓">↓</button>
              <button on:click={() => { tiles = tiles.map((item) => item.id === tile.id ? { ...item, size: item.size === 'wide' ? 'small' : 'wide' } : item) }}>
                <Label label={tile.size === 'wide' ? s.DashboardSmall : s.DashboardWide} />
              </button>
              <button on:click={() => { tiles = tiles.filter((item) => item.id !== tile.id) }}><Label label={s.DashboardRemove} /></button>
            </div>
          {/if}
          {#if tile.id === 'inboxUnowned'}<CustomerReplyQueue showEmpty />{:else if value}<DashboardMetric metric={tile.id} {value} charts={chart} on:click={() => look(tile.id)} />{/if}
        </article>
      {/each}
    </div>
  {/if}
</div>
</WorkSurface>

<style>
  .dashboard { padding: clamp(.75rem, 3vw, 1.5rem); overflow: auto; flex: 1; color: var(--theme-caption-color); }
  header, .filters, .presets, .edit { display: flex; flex-wrap: wrap; align-items: center; gap: .45rem; margin-bottom: .7rem; }
  header h1, header h2 { margin: 0; margin-inline-end: auto; }
  button, input, select { color: var(--theme-caption-color); background: var(--theme-button-default); border: 1px solid var(--theme-divider-color); border-radius: .35rem; padding: .35rem .55rem; }
  button[aria-pressed='true'], .detail button { color: var(--theme-link-color); }
  label { display: flex; align-items: center; gap: .3rem; }
  .employee-filter { min-width: 0; max-width: 100%; }
  .employee-filter span { flex: 0 0 auto; white-space: nowrap; }
  .employee-filter select { min-width: 0; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr)); gap: .85rem; }
  article.work-surface-card { padding: var(--theme-card-padding); border: 1px solid var(--theme-divider-color); background: var(--theme-popup-color); border-radius: var(--theme-dashboard-radius); box-shadow: var(--theme-card-shadow); min-width: 0; }
  .wide { grid-column: span 2; }
  [role='alert'] { color: var(--theme-error-color); }
  @media (max-width: 650px) { .wide { grid-column: span 1; } }
</style>
