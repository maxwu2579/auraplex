<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'

  export let label: string
  export let compact = false
  let anchor: HTMLButtonElement
  let panel: HTMLDivElement
  let expanded = false

  onMount(() => {
    function toggled (): void {
      expanded = panel.matches(':popover-open')
    }
    function dismiss (event: Event): void {
      if (panel.matches(':popover-open') && !(event.target instanceof Node && panel.contains(event.target))) {
        panel.hidePopover()
      }
    }
    panel.addEventListener('toggle', toggled)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', dismiss, true)
    return () => {
      panel.removeEventListener('toggle', toggled)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  })

  function close (): void {
    panel.hidePopover()
    anchor.focus()
  }

  function toggle (): void {
    if (panel.matches(':popover-open')) {
      close()
      return
    }
    const gap = parseFloat(getComputedStyle(anchor).getPropertyValue('--theme-work-gap-xs'))
    const margin = Number.isFinite(gap) ? gap : 0
    panel.showPopover()
    const trigger = anchor.getBoundingClientRect()
    const menu = panel.getBoundingClientRect()
    const below = trigger.bottom + margin
    const above = trigger.top - menu.height - margin
    const top = below + menu.height <= window.innerHeight || above < margin ? below : above
    panel.style.top = Math.max(margin, Math.min(top, window.innerHeight - menu.height - margin)) + 'px'
    panel.style.left = Math.max(margin, Math.min(trigger.left, window.innerWidth - menu.width - margin)) + 'px'
    panel.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }
</script>

<button bind:this={anchor} type="button" class:compact aria-label={label} aria-expanded={expanded} on:click={toggle}>
  {#if compact}<span aria-hidden="true">⋯</span>{:else}{label} <span aria-hidden="true">▾</span>{/if}
</button>
<div bind:this={panel} popover="auto" class="work-panel action-menu">
  <slot {close} />
</div>

<style>
  button {
    min-block-size: var(--theme-row-control-height);
    padding-inline: var(--theme-work-gap-md);
    color: var(--theme-text);
    background: var(--theme-surface);
    border: 1px solid var(--theme-control-border);
    border-radius: var(--theme-card-radius);
    font: inherit;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  button.compact {
    min-inline-size: var(--theme-row-control-height);
    padding-inline: var(--theme-work-gap-xs);
  }
  button:hover {
    background: var(--theme-active-surface);
  }
  .action-menu {
    position: fixed;
    inset: auto;
    margin: 0;
    padding: var(--theme-work-gap-xs);
    min-inline-size: min(12rem, calc(100vw - 2 * var(--theme-work-gap)));
    max-inline-size: min(20rem, calc(100vw - 2 * var(--theme-work-gap)));
    max-block-size: calc(100dvh - 2 * var(--theme-work-gap));
    overflow: auto;
    color: var(--theme-text);
    box-sizing: border-box;
    box-shadow: var(--theme-card-shadow);
  }
  .action-menu :global(button) {
    display: block;
    width: 100%;
    background: transparent;
    border: 0;
    text-align: start;
    min-block-size: var(--theme-row-control-height);
    padding: var(--theme-work-gap-xs) var(--theme-work-gap);
    color: var(--theme-text);
    font: inherit;
    white-space: normal;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .action-menu :global(button:not(:disabled):hover) {
    background: var(--theme-active-surface);
  }
  .action-menu :global(button:disabled) {
    opacity: 0.6;
    cursor: default;
  }
  .action-menu :global(.danger) {
    color: var(--theme-danger);
    border-block-start: 1px solid var(--theme-line);
  }
  .action-menu :global(small) {
    display: block;
    color: var(--theme-muted);
    padding-inline: var(--theme-work-gap);
  }
</style>
