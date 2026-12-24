<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script context="module" lang="ts">
  export interface LineSeries {
    label: string
    values: Array<number | null>
    color: string
    axis?: 'left' | 'right'
  }
</script>

<script lang="ts">
  export let labels: string[]
  export let series: LineSeries[]
  export let ariaLabel: string
  export let format: (value: number) => string = (value) => String(Math.round(value * 100) / 100)
  const width = 740
  const height = 280
  const left = 74
  const right = 666
  const top = 20
  const bottom = 242
  const ticks = [0, 0.25, 0.5, 0.75, 1]

  function ceiling (values: Array<number | null>): number {
    const max = values.reduce<number>((value, next) => Math.max(value, next ?? 0), 0)
    if (max <= 0) return 1
    const magnitude = Math.pow(10, Math.floor(Math.log10(max)))
    const choices = [1, 2, 2.5, 4, 5, 8, 10]
    return magnitude * (choices.find((factor) => factor * magnitude >= max) ?? 10)
  }
  $: leftMax = ceiling(series.filter((line) => line.axis !== 'right').flatMap((line) => line.values))
  $: rightSeries = series.filter((line) => line.axis === 'right')
  $: rightMax = ceiling(rightSeries.flatMap((line) => line.values))
  $: labelInterval = Math.max(1, Math.ceil(labels.length / 11))
  const x = (index: number, length: number): number =>
    length < 2 ? (left + right) / 2 : left + (index * (right - left)) / (length - 1)
  const y = (value: number, max: number): number => bottom - (value / max) * (bottom - top)

  function segments (values: LineSeries['values'], length: number, max: number): string {
    let start = true
    let path = ''
    for (const [index, value] of values.entries()) {
      if (value === null) {
        start = true
        continue
      }
      path += `${start ? 'M' : 'L'}${x(index, length)},${y(value, max)} `
      start = false
    }
    return path
  }
</script>

<div class="chart">
  <svg viewBox="0 0 {width} {height}" role="img" aria-label={ariaLabel}>
    {#each ticks as tick}
      {@const at = y(tick, 1)}
      <line x1={left} x2={right} y1={at} y2={at} class="grid" />
      <text x={left - 9} y={at + 4} text-anchor="end">{format(leftMax * tick)}</text>
      {#if rightSeries.length > 0}
        <text x={right + 9} y={at + 4} text-anchor="start">{format(rightMax * tick)}</text>
      {/if}
    {/each}
    <path d="M{left},{top}V{bottom}H{right}" class="axis" />
    {#if rightSeries.length > 0}<path d="M{right},{top}V{bottom}" class="axis" />{/if}
    {#each labels as label, index}
      {#if index % labelInterval === 0 && (index === 0 || index + Math.ceil(labelInterval / 2) < labels.length)}
        <text x={x(index, labels.length)} y={bottom + 20} text-anchor="middle">{label}</text>
      {:else if index === labels.length - 1}
        <text x={x(index, labels.length)} y={bottom + 20} text-anchor="middle">{label}</text>
      {/if}
    {/each}
    {#each series as line}
      {@const max = line.axis === 'right' ? rightMax : leftMax}
      <path d={segments(line.values, labels.length, max)} fill="none" stroke={line.color} stroke-width="2.4" />
      {#each line.values as value, index}
        {#if value !== null}
          <circle cx={x(index, labels.length)} cy={y(value, max)} r="3.4" fill={line.color}>
            <title>{labels[index]} · {line.label} · {format(value)}</title>
          </circle>
        {/if}
      {/each}
    {/each}
  </svg>
  <div class="legend">
    {#each series as line}
      <span><i style:background={line.color}></i>{line.label}</span>
    {/each}
  </div>
</div>

<style>
  .chart {
    width: 100%;
    overflow-x: auto;
  }
  svg {
    display: block;
    min-width: 31rem;
    width: 100%;
  }
  text {
    fill: var(--theme-caption-color);
    font-size: 12px;
  }
  .grid {
    stroke: var(--theme-divider-color);
  }
  .axis {
    stroke: var(--theme-caption-color);
    fill: none;
  }
  circle:hover {
    stroke: currentColor;
    stroke-width: 2;
  }
  .legend {
    display: flex;
    gap: 0.85rem;
    justify-content: center;
    flex-wrap: wrap;
  }
  .legend span {
    display: inline-flex;
    gap: 0.3rem;
    align-items: center;
  }
  .legend i {
    width: 0.7rem;
    height: 0.7rem;
    border-radius: 50%;
  }
</style>
