<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { createEventDispatcher, tick } from 'svelte'
  import { Label } from '@hcengineering/ui'
  import departments, { type OrderStage, type OrderFlowStage } from '@hcengineering/departments'
  import type { AccountUuid } from '@hcengineering/core'

  export let stages: Array<OrderStage | OrderFlowStage>
  export let current = -1
  export let selected = ''
  export let department: (id: OrderStage['department']) => string
  export let person: (id: AccountUuid) => string = () => ''
  export let countdown: (stage: OrderStage) => { text: string, late: boolean } | undefined = () => undefined
  export let awaitingPayment = false
  const dispatch = createEventDispatcher<{ select: string }>()
  const labels = {
    active: departments.string.FlowActive,
    approval: departments.string.OrderAwaitingApproval,
    waiting: departments.string.FlowWaiting,
    done: departments.string.StepFinished
  }
  let list: HTMLOListElement
  async function reveal (index: number, length: number): Promise<void> {
    await tick()
    if (!list || length <= 7 || list.scrollWidth <= list.clientWidth) return
    const item = list.children[index] as HTMLElement
    if (item) list.scrollLeft = item.offsetLeft - (list.clientWidth - item.offsetWidth) / 2
  }
  $: length = stages.length
  $: void reveal(current, length)
</script>

<ol bind:this={list} class:long={length > 7}>
  {#each stages as item, i (item.id)}
    {@const stage = 'status' in item ? item : undefined}
    {@const left = stage && countdown(stage)}
    {@const team = item.department && department(item.department)}
    <li class={stage?.status ?? ''} class:late={left?.late} class:picked={selected === item.id}>
      <button
        type="button"
        aria-current={i === current ? 'step' : undefined}
        aria-pressed={selected === item.id}
        on:click={() => dispatch('select', item.id)}
      >
        <span class="dot">{stage?.status === 'done' ? '✓' : i + 1}</span>
        <strong>{item.name}</strong>
        <small>
          {#if team && team !== item.name}<span>{team}</span>{/if}
          {#if stage}
            <span
              ><Label
                label={i === current && awaitingPayment
                  ? departments.string.OrderWaitingForPayment
                  : labels[stage.status]}
              /></span
            >
            {#if stage.assignee}<span>{person(stage.assignee)}</span>{/if}
            {#if left}<span>{left.text}</span>{/if}
          {:else if item.waitForPayment}
            <span><Label label={departments.string.OrderWaitForPayment} /></span>
          {/if}
        </small>
      </button>
    </li>
  {/each}
</ol>

<style>
  ol {
    display: flex;
    list-style: none;
    position: relative;
    padding: 6px;
    margin: 0;
    overflow-x: auto;
  }
  li {
    flex: 1;
    min-width: 0;
    position: relative;
    --tone: var(--theme-muted);
    --edge: var(--theme-control-border);
  }
  .long li {
    min-width: 8.5rem;
  }
  @media (min-width: 721px) {
    li {
      min-width: 4.25rem;
    }
  }
  li:not(:last-child)::after {
    content: '';
    position: absolute;
    left: 52px;
    right: 8px;
    top: 21px;
    height: 3px;
    background: var(--theme-line);
    border-radius: 2px;
    pointer-events: none;
  }
  button {
    display: grid;
    width: 100%;
    background: transparent;
    padding: 0 6px 0 0;
    border: none;
    font: inherit;
    text-align: start;
    color: var(--tone);
    cursor: pointer;
    gap: 4px;
    overflow-wrap: anywhere;
    grid-template-columns: minmax(0, 1fr);
  }
  button:focus-visible {
    outline: 2px solid var(--theme-accent);
    border-radius: 6px;
  }
  .dot {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    box-sizing: border-box;
    border-radius: 50%;
    border: 3px solid var(--edge);
    font-size: 17px;
    font-weight: 700;
    margin-bottom: 4px;
  }
  strong {
    color: var(--theme-heading);
  }
  small {
    line-height: 1.5;
  }
  small span + span::before {
    content: ' · ';
  }
  .done .dot,
  .done:not(:last-child)::after {
    background: var(--theme-success-color);
    border-color: var(--theme-success-color);
    color: var(--theme-on-accent);
  }
  .active {
    --tone: var(--theme-accent);
    --edge: var(--tone);
  }
  .approval {
    --tone: var(--theme-warn);
    --edge: var(--tone);
  }
  .late {
    --tone: var(--theme-overdue);
    --edge: var(--tone);
  }
  .picked strong,
  button:hover strong {
    color: var(--theme-accent);
  }
  .picked .dot,
  .active .dot {
    box-shadow: 0 0 0 4px var(--theme-active-surface);
  }
  @media (max-width: 720px) {
    ol {
      flex-direction: column;
    }
    li {
      padding-bottom: 18px;
    }
    button {
      grid-template-columns: 44px 1fr;
      column-gap: 14px;
    }
    .dot {
      grid-row: 1/3;
      margin: 0;
    }
    li:not(:last-child)::after {
      left: 21px;
      top: 49px;
      bottom: 5px;
      width: 3px;
      height: auto;
    }
  }
</style>
