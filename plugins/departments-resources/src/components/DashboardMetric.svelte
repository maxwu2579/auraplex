<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { DashboardCardId, DashboardTotal } from '@hcengineering/core'
  import departments from '@hcengineering/departments'
  import { Label } from '@hcengineering/ui'

  export let metric: DashboardCardId
  export let value: DashboardTotal
  export let charts = false
  const s = departments.string
  let sort: 'value' | 'name' = 'value'
  let ascending = false
  function order (column: typeof sort): void {
    if (sort === column) ascending = !ascending
    else {
      sort = column
      ascending = column === 'name'
    }
  }
  $: ranks = [...value.ranking].sort(
    (a, b) => (ascending ? 1 : -1) * (sort === 'name' ? a.name.localeCompare(b.name) : a.value - b.value)
  )
  $: format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
  $: delta = value.previous === 0 ? undefined : ((value.value - value.previous) / Math.abs(value.previous)) * 100
  $: max = Math.max(1, ...value.trend.map((point) => point.value))
  $: points = value.trend
    .map((point, index) =>
      [12 + (296 * index) / Math.max(1, value.trend.length - 1), 100 - (84 * point.value) / max].join(',')
    )
    .join(' ')
  const shades = [
    'var(--theme-link-color)',
    'var(--theme-success-color)',
    'var(--theme-warning-color)',
    'var(--theme-error-color)',
    'var(--theme-divider-color)'
  ]
  $: total = Math.max(
    1,
    value.breakdown.reduce((sum, bucket) => sum + bucket.value, 0)
  )
  $: ring = value.breakdown
    .map((bucket, index) => {
      const start = (value.breakdown.slice(0, index).reduce((sum, item) => sum + item.value, 0) * 100) / total
      return `${shades[index % shades.length]} ${start}% ${start + (bucket.value * 100) / total}%`
    })
    .join(', ')
</script>

<div>
  <button class="headline" on:click>
    <strong><Label label={s[`Dashboard_${metric}`]} /></strong>
    <span>{format.format(value.value)}</span>
    {#if metric === 'customerCalls'}
      <Label
        label={s.CustomerConnectionRate}
        params={{
          value: format.format(
            (100 * (value.breakdown.find((bucket) => bucket.name === 'connected')?.value ?? 0)) /
              Math.max(1, value.value - (value.breakdown.find((bucket) => bucket.name === 'pending')?.value ?? 0))
          )
        }}
      />
    {/if}
  </button>
  {#if delta !== undefined}
    <p class="meta">
      <Label label={s.DashboardChange} params={{ change: (delta > 0 ? '+' : '') + format.format(delta) + '%' }} />
    </p>
  {/if}
  <p class="meta">
    <Label label={s.DashboardAverage} params={{ value: format.format(value.average) }} />
    {#if value.best}
      · <Label label={s.DashboardBest} params={{ value: value.best }} />{/if}
    {#if value.top}
      · <Label label={s.DashboardTop} params={{ value: value.top }} />{/if}
  </p>
  {#if charts}
    {#if value.trend.length === 0 && value.breakdown.length === 0 && ranks.length === 0}
      <p class="meta"><Label label={s.DashboardNoChart} /></p>
    {/if}
    {#if value.trend.length > 0}
      <svg
        viewBox="0 0 320 108"
        role="img"
        aria-label={value.trend.map((point) => `${point.name}: ${point.value}`).join(', ')}
      >
        <path d="M12 100h296" class="axis" />
        <polyline {points} />
        {#each value.trend as point, index (point.name)}
          <circle
            cx={12 + (296 * index) / Math.max(1, value.trend.length - 1)}
            cy={100 - (84 * point.value) / max}
            r="3"
          >
            <title>{point.name}: {format.format(point.value)}</title>
          </circle>
        {/each}
      </svg>
    {/if}
    {#if value.breakdown.length > 0}
      <div class="distribution">
        <div aria-hidden="true" class="ring" style:background={`conic-gradient(${ring})`} />
        <ul>
          {#each value.breakdown as group, index (group.name)}
            <li><i style:background={shades[index % shades.length]}></i>{group.name} · {format.format(group.value)}</li>
          {/each}
        </ul>
      </div>
    {/if}
    {#if ranks.length > 0}
      <table>
        <thead
          ><tr>
            <th
              ><button
                on:click={() => {
                  order('name')
                }}><Label label={s.DashboardEmployee} /></button
              ></th
            >
            <th
              ><button
                on:click={() => {
                  order('value')
                }}><Label label={s.DashboardNumber} /></button
              ></th
            >
          </tr></thead
        >
        <tbody
          >{#each ranks as row (row.name)}<tr><td>{row.name}</td><td>{format.format(row.value)}</td></tr>{/each}</tbody
        >
      </table>
    {/if}
  {/if}
</div>

<style>
  .headline {
    color: var(--theme-heading);
    display: grid;
    justify-items: start;
    justify-content: start;
    text-align: start;
    gap: var(--theme-work-gap-xs);
    width: 100%;
    min-width: 0;
    padding: 0;
    overflow-wrap: anywhere;
  }
  .headline span {
    font-size: var(--theme-metric-size);
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }
  .meta {
    color: var(--theme-muted);
    font-size: var(--theme-section-size);
    margin-block: var(--theme-work-gap-xs);
    overflow-wrap: anywhere;
  }
  svg {
    width: 100%;
    max-height: 8rem;
  }
  svg polyline,
  .axis {
    stroke: var(--theme-link-color);
    fill: none;
    stroke-width: 2;
  }
  .axis {
    stroke: var(--theme-divider-color);
  }
  circle {
    fill: var(--theme-link-color);
  }
  .distribution {
    display: flex;
    gap: 0.8rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .ring {
    width: 4rem;
    height: 4rem;
    border-radius: 50%;
    display: grid;
    place-items: center;
  }
  .ring::after {
    content: '';
    width: 63%;
    height: 63%;
    border-radius: 50%;
    background: var(--theme-popup-color);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  i {
    display: inline-block;
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 50%;
    margin-inline-end: 0.3rem;
  }
  table {
    width: 100%;
    margin-top: 0.65rem;
    text-align: start;
  }
  td,
  th {
    overflow-wrap: anywhere;
    color: var(--theme-caption-color);
    padding: 0.25rem;
    border-bottom: 1px solid var(--theme-divider-color);
  }
</style>
