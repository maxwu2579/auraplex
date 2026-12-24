<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<!-- Production board: open orders in four columns (to pick up, in progress, blocked, overdue). Read-only;
     moving an order on still goes through the order's own buttons and the server checks. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import contact, { formatName, type Employee } from '@hcengineering/contact'
  import {
    compareWorkPriority,
    getCurrentAccount,
    isOwnerOrMaintainer,
    type WorkPriority,
    type AccountUuid,
    type Ref
  } from '@hcengineering/core'
  import departments, {
    boardColumns,
    boardMine,
    boardPlace,
    orderDeadline,
    panelLink,
    type BoardColumn,
    type BoardPlace,
    type DepartmentAccess,
    type Order
  } from '@hcengineering/departments'
  import hr, { type Department } from '@hcengineering/hr'
  import { createQuery, getClient } from '@hcengineering/presentation'
  import {
    getCurrentLocation,
    languageStore,
    showPanel,
    WorkCard,
    WorkPrioritySelect,
    WorkSurface
  } from '@hcengineering/ui'

  const me = getCurrentAccount().uuid
  const owner = isOwnerOrMaintainer()
  const hierarchy = getClient().getHierarchy()
  const base = '/workbench/' + encodeURIComponent(getCurrentLocation().path[1])
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  let orders: Order[] = []
  let teams: DepartmentAccess[] = []
  let staff: Employee[] = []
  let now = Date.now()
  createQuery().query(departments.class.Order, { state: { $in: ['active', 'pending'] } }, (docs) => {
    orders = docs
  })
  createQuery().query(contact.mixin.Employee, { active: true }, (docs) => {
    staff = docs
  })
  createQuery().query(hr.class.Department, {}, (docs) => {
    teams = docs
      .filter((doc) => hierarchy.hasMixin(doc, departments.mixin.DepartmentAccess))
      .map((doc) => hierarchy.as(doc, departments.mixin.DepartmentAccess))
      .filter((doc) => !doc.archived)
  })
  onMount(() => {
    const timer = setInterval(() => {
      now = Date.now()
    }, 60_000)
    return () => {
      clearInterval(timer)
    }
  })

  const member = (team: DepartmentAccess, who: AccountUuid): boolean =>
    [team.administrators, team.supervisors, team.employees, team.readers].some((list) => list.includes(who))
  $: myTeams = teams.filter((team) => member(team, me))
  // Default: my departments; super admins and company admins see everything.
  let department: Ref<Department> | 'all' | 'mine-depts' | undefined
  $: if (department === undefined && teams.length > 0) department = owner || myTeams.length === 0 ? 'all' : 'mine-depts'
  let onlyMine = false
  let priority: WorkPriority | '' = ''

  $: myTeamIds = new Set<string>(myTeams.map((team) => team._id))
  $: placed = orders.flatMap((order) => {
    const place = boardPlace(order, now)
    if (place === undefined) return []
    const dept = place.stage?.department
    if (department === 'mine-depts' && !(dept !== undefined && myTeamIds.has(dept)) && !boardMine(order, me)) return []
    if (department !== undefined && department !== 'all' && department !== 'mine-depts' && dept !== department) {
      return []
    }
    if (onlyMine && !boardMine(order, me)) return []
    if (priority !== '' && (order.workPriority ?? 'normal') !== priority) return []
    return [{ order, place }]
  })
  const deadline = (place: BoardPlace): number =>
    place.stage === undefined ? Number.MAX_SAFE_INTEGER : (orderDeadline(place.stage) ?? Number.MAX_SAFE_INTEGER)
  $: byColumn = new Map<BoardColumn, Array<{ order: Order, place: BoardPlace }>>(
    boardColumns.map((column) => [
      column,
      placed
        .filter((it) => it.place.column === column)
        .sort(
          (a, b) =>
            compareWorkPriority(a.order.workPriority, b.order.workPriority) || deadline(a.place) - deadline(b.place)
        )
    ])
  )
  $: titles = {
    waiting: L('待接手', 'To pick up'),
    active: L('进行中', 'In progress'),
    blocked: L('卡在审批 / 等付款', 'Approval / payment'),
    overdue: L('已过期', 'Overdue')
  }
  $: name = (id: AccountUuid | undefined): string => {
    const found = id === undefined ? undefined : staff.find((it) => it.personUuid === id)
    return found === undefined ? '—' : formatName(found.name)
  }
  // Open the order in the side panel, like the inbox does (a plain link is not followed inside the app).
  function open (order: Order): void {
    showPanel(departments.component.OrderPanel, order._id, order._class, 'content')
  }
  $: deptName = (id: string | undefined): string | undefined => teams.find((it) => it._id === id)?.name
</script>

<WorkSurface>
  <div class="page work-page">
    <header>
      <h1>{L('生产看板', 'Production board')}</h1>
      <div class="board-filters work-controls">
        <label
          >{L('部门', 'Department')}
          <select bind:value={department}>
            <option value="all">{L('全部', 'All')}</option>
            {#if myTeams.length > 0}<option value="mine-depts">{L('我所在的部门', 'My departments')}</option>{/if}
            {#each teams as team (team._id)}<option value={team._id}>{team.name}</option>{/each}
          </select>
        </label>
        <WorkPrioritySelect
          value={priority}
          allowAll
          on:change={(event) => {
            priority = event.detail
          }}
        />
        <label class="check"><input type="checkbox" bind:checked={onlyMine} /> {L('只看我的', 'Only mine')}</label>
      </div>
    </header>
    <div class="board">
      {#each boardColumns as column (column)}
        {@const items = byColumn.get(column) ?? []}
        <section class={column}>
          <h2>{titles[column]} <span class="count work-surface-count">{items.length}</span></h2>
          {#each items as { order, place } (order._id)}
            {@const stage = place.stage}
            {@const due =
              stage?.startedOn !== undefined && stage.limitDays !== undefined
                ? stage.startedOn + stage.limitDays * 86_400_000
                : undefined}
            {@const departmentName = deptName(stage?.department)}
            {@const near =
              place.days !== undefined &&
              stage?.limitDays !== undefined &&
              stage.limitDays > 0 &&
              place.days >= Math.ceil(stage.limitDays * 0.8)}
            <WorkCard
              href={panelLink(base, 'departments:component:OrderPanel', order)}
              title={order.title}
              subtitle={order.customer}
              priority={order.workPriority ?? 'normal'}
              on:click={(event) => {
                event.preventDefault()
                open(order)
              }}
            >
              <div slot="leading" class="card-line card-top">
                <span>{order.number}</span>
                {#if stage?.name}<span
                    >{stage.name}{#if departmentName !== undefined}
                      · {departmentName}{/if}</span
                  >{/if}
              </div>
              <div class="card-line card-bottom">
                {#if place.days !== undefined}
                  <span class:warn={near && column !== 'overdue'} class:late={column === 'overdue'}>
                    {L('已用', 'Used')}
                    {place.days}
                    {L('天', 'd')}{#if stage?.limitDays !== undefined}
                      / {L('限时', 'limit')} {stage.limitDays} {L('天', 'd')}{/if}
                  </span>
                {/if}
                {#if due !== undefined}<time class:late={column === 'overdue'} datetime={new Date(due).toISOString()}
                    >{new Date(due).toLocaleDateString($languageStore)}</time
                  >{/if}
                {#if place.blockedBy === 'payment'}<span class="tag warn">{L('等付款', 'Awaiting payment')}</span>{/if}
                {#if place.blockedBy === 'approval'}<span class="tag warn">{L('等审批', 'Awaiting approval')}</span
                  >{/if}
                {#if order.state === 'pending'}<span class="tag">{L('还没开始', 'Not started')}</span>{/if}
                <span class="assignee">{name(stage?.assignee)}</span>
              </div>
            </WorkCard>
          {:else}
            <p class="empty">{L('没有', 'None')}</p>
          {/each}
        </section>
      {/each}
    </div>
  </div>
</WorkSurface>

<style>
  .page {
    padding: var(--theme-work-gap-xl);
    overflow: auto;
    min-width: 0;
    color: var(--theme-text);
  }
  header {
    display: grid;
    gap: var(--theme-work-gap-md);
    margin-block-end: var(--theme-work-gap-lg);
  }
  header h1 {
    margin: 0;
  }
  .board-filters,
  label {
    display: flex;
    flex-wrap: wrap;
    gap: var(--theme-work-gap);
    align-items: center;
    min-width: 0;
  }
  select {
    min-width: 0;
    max-width: 100%;
    color: var(--theme-text);
    background: var(--theme-surface);
    border: 1px solid var(--theme-control-border);
    padding: var(--theme-work-gap-xs);
    border-radius: var(--theme-card-radius);
  }
  .board {
    display: grid;
    grid-template-columns: repeat(
      auto-fit,
      minmax(min(100%, max(14rem, calc((100% - 3 * var(--theme-work-gap-md)) / 4))), 1fr)
    );
    gap: var(--theme-work-gap-md);
    align-items: start;
  }
  section {
    min-width: 0;
    background: var(--theme-column-background);
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
    padding: var(--theme-card-padding);
  }
  h2 {
    font-size: var(--theme-subtitle-size);
    margin: 0 0 var(--theme-work-gap);
    display: flex;
    flex-wrap: wrap;
    gap: var(--theme-work-gap-xs);
    align-items: center;
  }
  .count {
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
    padding-inline: var(--theme-work-gap-xs);
    font-size: var(--theme-section-size);
  }
  .card-line {
    display: flex;
    flex-wrap: wrap;
    gap: var(--theme-work-gap-xs) var(--theme-work-gap);
    align-items: center;
    color: var(--theme-muted);
    font-size: var(--theme-section-size);
    overflow-wrap: anywhere;
  }
  .card-top > :first-child,
  time {
    font-variant-numeric: tabular-nums;
  }
  .card-bottom .assignee {
    margin-inline-start: auto;
  }
  .overdue h2,
  .late {
    color: var(--theme-overdue);
  }
  .warn {
    color: var(--theme-warn);
  }
  .tag {
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
    padding-inline: var(--theme-work-gap-xs);
  }
  .empty {
    color: var(--theme-muted);
    margin: var(--theme-work-gap-xs);
  }
  @media (max-width: 40rem) {
    .page {
      padding: var(--theme-work-gap-md);
    }
  }
</style>
