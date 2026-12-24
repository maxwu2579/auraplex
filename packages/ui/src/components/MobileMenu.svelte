<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { themeStore } from '@hcengineering/theme'
  import { location } from '../location'
  import type { Asset } from '@hcengineering/platform'
  import type { AnySvelteComponent } from '../types'
  import Icon from './Icon.svelte'

  export let icon: Asset | AnySvelteComponent | undefined = undefined
  export let enabled = true
  export let caption = '⋯'
  export let bottom = false
  export let open = false
  let trigger: HTMLButtonElement
  let panel: HTMLDivElement
  let top = 0
  $: more = $themeStore.language === 'zh' ? '更多' : 'More'
  $: if ($location.path || !enabled) open = false

  function dismiss (event: Event): void {
    if (open && !event.composedPath().includes(panel) && !event.composedPath().includes(trigger)) open = false
  }
</script>

<svelte:window
  on:pointerdown={dismiss}
  on:keydown={(event) => {
    if (open && event.key === 'Escape') {
      open = false
      trigger.focus()
    }
  }}
/>

{#if enabled}
  <button
    type="button"
    class="mobile-trigger"
    class:withIcon={icon !== undefined}
    bind:this={trigger}
    aria-expanded={open}
    aria-label={caption === '⋯' ? more : caption}
    on:click={() => {
      top = trigger.getBoundingClientRect().bottom
      open = !open
    }}
  >
    {#if icon !== undefined}<Icon {icon} size="medium" />{/if}
    {caption}
  </button>
{/if}
<div bind:this={panel} class:sheet={enabled} class:bottom class:closed={enabled && !open} style:--menu-top={top + 'px'}>
  <slot />
</div>

<style>
  div {
    display: contents;
  }
  .mobile-trigger {
    min-width: var(--theme-control-height);
    min-height: var(--theme-control-height);
    color: var(--theme-text);
    background: transparent;
    font-size: var(--theme-body-size);
    border-radius: var(--theme-card-radius);
  }
  .mobile-trigger.withIcon {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--theme-work-gap-xs);
    font-size: var(--theme-section-size);
  }
  .mobile-trigger[aria-expanded='true'] {
    color: var(--theme-accent);
    background: var(--theme-active-surface);
  }
  .sheet {
    position: fixed;
    z-index: 470;
    inset: var(--menu-top) var(--theme-work-gap) auto;
    max-height: calc(100dvh - var(--menu-top) - var(--theme-work-gap));
    box-sizing: border-box;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--theme-work-gap);
    padding: var(--theme-work-gap-md);
    overflow: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
    background: var(--theme-surface);
    color: var(--theme-text);
    box-shadow: var(--theme-card-shadow);
  }
  .sheet.bottom {
    top: auto;
    bottom: var(--app-panel-width);
    max-height: calc(100dvh - var(--app-panel-width) - var(--status-bar-height));
  }
  .sheet.closed {
    display: none;
  }
  .sheet :global(button) {
    min-width: var(--theme-control-height);
    min-height: var(--theme-control-height);
  }
</style>
