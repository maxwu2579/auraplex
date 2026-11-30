<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import contact, { formatName, type Employee } from '@hcengineering/contact'
  import { getCurrentAccount } from '@hcengineering/core'
  import departments, { orderTimelineRange, orderTimelineStage, taskDayMs, type DepartmentAccess, type Order, type OrderStage } from '@hcengineering/departments'
  import hr from '@hcengineering/hr'
  import { createQuery, getClient } from '@hcengineering/presentation'
  import { Label, languageStore, showPanel, WorkPriorityMark, WorkSurface } from '@hcengineering/ui'

  const me = getCurrentAccount().uuid
  const hierarchy = getClient().getHierarchy()
  const zone = 'Asia/Singapore'
  let orders: Order[] = []
  let teams: DepartmentAccess[] = []
  let staff: Employee[] = []
  let mode: 'week' | 'month' = 'week'
  let offset = 0
  let now = Date.now()
  let team = ''
  let employee = ''
  let status = ''
  let mine = false

  createQuery().query(departments.class.Order, {}, (docs) => { orders = docs })
  createQuery().query(hr.class.Department, {}, (docs) => {
    teams = docs.flatMap((doc) => hierarchy.asIf(doc, departments.mixin.DepartmentAccess) ?? []).filter((row) => !row.archived)
  })
  createQuery().query(contact.mixin.Employee, { active: true }, (docs) => { staff = docs })
  onMount(() => {
    const timer = setInterval(() => { now = Date.now() }, 60_000)
    return () => clearInterval(timer)
  })
  $: L = (zh: string, en: string): string => $languageStore === 'zh' ? zh : en
  $: range = orderTimelineRange(now, mode, offset)
  $: days = Array.from({ length: Math.round((range.end - range.start) / taskDayMs) }, (_, i) => range.start + i * taskDayMs)
  $: humanDay = new Intl.DateTimeFormat($languageStore, { day: 'numeric', month: 'short', timeZone: zone })
  $: humanTime = new Intl.DateTimeFormat($languageStore, { dateStyle: 'medium', timeStyle: 'short', timeZone: zone })
  $: dayFormat = new Intl.DateTimeFormat($languageStore, { day: 'numeric', timeZone: zone })
  $: labels = { pending: L('未开始', 'Not started'), active: L('进行中', 'In progress'),
    done: L('完成', 'Done'), cancelled: L('已取消', 'Cancelled') }
  $: today = Math.floor((now + 8 * 3600_000) / taskDayMs) * taskDayMs - 8 * 3600_000
  const percent = (time: number, start: number, end: number): number =>
    Math.max(0, Math.min(100, (time - start) * 100 / (end - start)))

  function stageMatches (stage: OrderStage, department: string, account: string, mineOnly: boolean): boolean {
    return (!department || stage.department === department) && (!account || stage.assignee === account) && (!mineOnly || stage.assignee === me)
  }
  $: rows = orders.filter((order) => (!status || order.state === status) &&
    ((!team && !employee && !mine) || order.stages.some((stage) => stageMatches(stage, team, employee, mine)) ||
      (!team && (!employee || order.salesOwner === employee) && (!mine || order.salesOwner === me))))
    .map((order) => ({
      order,
      segments: order.stages.flatMap((stage) => {
        const segment = orderTimelineStage(stage, now)
        return segment !== undefined && segment.end >= range.start && segment.start < range.end
          ? [{ stage, ...segment }] : []
      })
    })).sort((a, b) => a.order.number.localeCompare(b.order.number, undefined, { numeric: true }))

  function open (order: Order): void {
    showPanel(departments.component.OrderPanel, order._id, order._class, 'content')
  }
</script>

<WorkSurface>
  <section class="timeline work-page">
    <h1><Label label={departments.string.OrderTimeline} /></h1>
    <nav class="work-surface-tabs">
      <button aria-pressed={mode === 'week'} on:click={() => { mode = 'week'; offset = 0 }}>{L('周', 'Week')}</button>
      <button aria-pressed={mode === 'month'} on:click={() => { mode = 'month'; offset = 0 }}>{L('月', 'Month')}</button>
      <button aria-label={L('上一段日期', 'Previous range')} on:click={() => { offset-- }}>‹</button>
      <button on:click={() => { offset = 0 }}>{L('今天', 'Today')}</button>
      <button aria-label={L('下一段日期', 'Next range')} on:click={() => { offset++ }}>›</button>
      <strong>{humanDay.format(range.start)} – {humanDay.format(range.end - 1)}</strong>
    </nav>
    <div class="filters work-controls">
      <label>{L('部门', 'Department')} <select bind:value={team}>
        <option value="">{L('全部', 'All')}</option>
        {#each teams as row (row._id)}<option value={row._id}>{row.name}</option>{/each}
      </select></label>
      <label>{L('负责人', 'Assignee')} <select bind:value={employee}>
        <option value="">{L('全部', 'All')}</option>
        {#each staff as row (row._id)}{#if row.personUuid}<option value={row.personUuid}>{formatName(row.name)}</option>{/if}{/each}
      </select></label>
      <label>{L('状态', 'Status')} <select bind:value={status}>
        <option value="">{L('全部', 'All')}</option>
        {#each Object.entries(labels) as [id, value] (id)}<option value={id}>{value}</option>{/each}
      </select></label>
      <label><input type="checkbox" bind:checked={mine} /> {L('只看我的', 'Only mine')}</label>
    </div>

    <div class="scroll work-panel">
      <div class="grid" style:--days={days.length}>
        <div class="axis row">
          <strong class="order">{L('订单 / 客户', 'Order / Customer')}</strong>
          <div class="dates">
            {#each days as day (day)}<time class:today={day === today} title={humanDay.format(day)}>{dayFormat.format(day)}</time>{/each}
          </div>
        </div>
        {#each rows as { order, segments } (order._id)}
          <div class="row">
            <button class="order" on:click={() => open(order)}><WorkPriorityMark value={order.workPriority ?? 'normal'} />
              <strong>{order.number}</strong><span class="customer">{order.customer}</span>
            </button>
            <div class="track">
              {#if today >= range.start && today < range.end}
                <span class="today-line" style:left={percent(today, range.start, range.end) + '%'}></span>
              {/if}
              {#each segments as segment, index (segment.stage.id)}
                {@const left = percent(segment.start, range.start, range.end)}
                {@const right = percent(segment.end, range.start, range.end)}
                {@const tooltip = segment.stage.name + ' · ' + humanTime.format(segment.start) + ' – ' + humanTime.format(segment.end)}
                <button class="segment" class:done={segment.stage.doneOn !== undefined} title={tooltip} aria-label={tooltip}
                  style:left={left + '%'} style:width={Math.max(0.4, right - left) + '%'} style:--line={index % 2}
                  on:click={() => open(order)}>
                  {#if segment.lateFrom !== undefined}
                    <span class="late" style:left={Math.max(0, (percent(segment.lateFrom, range.start, range.end) - left) * 100 / Math.max(.4, right - left)) + '%'}></span>
                  {/if}
                  <span class="stage-name">{segment.stage.name}</span>
                </button>
              {/each}
            </div>
          </div>
        {:else}
          <p>{L('没有符合条件的订单。', 'No matching orders.')}</p>
        {/each}
      </div>
    </div>
  </section>
</WorkSurface>

<style>
  .timeline { padding: 1rem; overflow: auto; color: var(--theme-caption-color); }
  .filters { display: flex; gap: .6rem; align-items: center; flex-wrap: wrap; margin: .65rem 0; }
  select { color: var(--theme-caption-color); background: var(--theme-button-default); border: 1px solid var(--theme-divider-color); }
  .scroll { overflow: auto; }
  .grid { min-width: max(100%, calc(12rem + var(--days) * 2.1rem)); }
  .row { display: grid; grid-template-columns: 12rem minmax(0, 1fr); border-bottom: 1px solid var(--theme-divider-color); }
  .axis { font-size: .82rem; }
  .order { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; padding: .45rem; position: sticky; left: 0; z-index: 2; text-align: start; background: var(--theme-popup-color); color: var(--theme-caption-color); overflow-wrap: anywhere; }
  .order .customer { display: block; color: var(--theme-content-color); }
  .dates { display: grid; grid-template-columns: repeat(var(--days), minmax(0, 1fr)); text-align: center; }
  .dates time { padding: .4rem 0; }
  .today { color: var(--theme-link-color); font-weight: 700; }
  .track { position: relative; height: 3.45rem;
    background-image: linear-gradient(to right, var(--theme-divider-color) 1px, transparent 1px);
    background-size: calc(100% / var(--days)) 100%; }
  .today-line { position: absolute; inset-block: 0; width: 2px; background: var(--theme-link-color); z-index: 1; pointer-events: none; }
  .segment { position: absolute; top: calc(.25rem + var(--line) * 1.52rem); z-index: 0; height: 1.44rem;
    min-width: .35rem; padding: 0 .2rem; border: 1px solid var(--theme-link-color); border-radius: .3rem;
    background: var(--theme-bg-accent-color); color: var(--theme-caption-color); overflow: hidden; text-align: start; }
  .done { border-color: var(--theme-success-color); }
  .late { position: absolute; inset-block: 0; right: 0; background: color-mix(in srgb, var(--theme-error-color) 25%, var(--theme-popup-color)); border-bottom: 2px solid var(--theme-error-color); }
  .stage-name { position: relative; white-space: nowrap; }
</style>
