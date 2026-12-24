<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<!-- A settings card like the integration cards: icon, title, short explanation and a Configure button.
     The configuration itself (the default slot) opens in a centred window. -->
<script lang="ts">
  import { createEventDispatcher } from 'svelte'
  import { languageStore } from '@hcengineering/theme'

  export let title: string
  export let description: string
  export let glyph = '⚙'
  export let color = 'var(--theme-accent)'
  export let open = false

  const dispatch = createEventDispatcher<{ open: undefined, close: undefined }>()
  $: zh = $languageStore === 'zh'

  function show (): void {
    open = true
    dispatch('open')
  }
  function hide (): void {
    open = false
    dispatch('close')
  }
  function key (event: KeyboardEvent): void {
    if (open && event.key === 'Escape') hide()
  }
</script>

<svelte:window on:keydown={key} />

<div class="tile">
  <div class="head">
    <span class="glyph" style:background={color} aria-hidden="true">{glyph}</span>
    <span class="title">{title}</span>
  </div>
  <p class="text">{description}</p>
  <div class="foot">
    <button type="button" class="configure" on:click={show}>{zh ? '配置' : 'Configure'}</button>
  </div>
</div>

{#if open}
  <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
  <div class="backdrop" on:click|self={hide}>
    <div class="window" role="dialog" aria-modal="true" aria-label={title}>
      <div class="window-head">
        <span class="title">{title}</span>
        <button type="button" class="close" aria-label={zh ? '关闭' : 'Close'} on:click={hide}>×</button>
      </div>
      <div class="window-body"><slot /></div>
    </div>
  </div>
{/if}

<style>
  .tile {
    display: flex;
    flex-direction: column;
    min-width: 0;
    border: 1px solid var(--theme-button-border);
    border-radius: 0.75rem;
    overflow: hidden;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1rem;
  }
  .glyph {
    display: grid;
    place-items: center;
    flex: none;
    width: 2.25rem;
    height: 2.25rem;
    border-radius: 0.6rem;
    color: #fff;
    font-size: 1.15rem;
  }
  .title {
    color: var(--theme-caption-color);
    font-size: 1rem;
    font-weight: 600;
  }
  .text {
    flex-grow: 1;
    margin: 0 1.5rem 0.75rem;
    color: var(--theme-content-color);
    line-height: 1.5;
  }
  .foot {
    display: flex;
    justify-content: flex-end;
    padding: 0.75rem 1rem;
    border-top: 1px solid var(--theme-divider-color);
    background: var(--theme-button-default);
  }
  .configure {
    min-width: 5rem;
    padding: 0.4rem 0.9rem;
    border: none;
    border-radius: 0.5rem;
    color: var(--theme-on-accent, #fff);
    background: var(--theme-accent);
    font-weight: 500;
    cursor: pointer;
  }
  .configure:hover {
    background: var(--theme-accent-hover, var(--theme-accent));
  }
  /* Below the platform popups (z-index 10000+) so their dropdowns still open over it. */
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 9000;
    display: grid;
    place-items: center;
    padding: 1rem;
    background: rgba(0, 0, 0, 0.45);
  }
  .window {
    display: flex;
    flex-direction: column;
    width: min(48rem, 100%);
    max-height: 90vh;
    border-radius: 0.75rem;
    background: var(--theme-popup-color);
    box-shadow: var(--theme-popup-shadow, 0 8px 32px rgba(0, 0, 0, 0.3));
    color: var(--theme-content-color);
  }
  .window-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.85rem 1rem 0.85rem 1.25rem;
    border-bottom: 1px solid var(--theme-divider-color);
  }
  .close {
    padding: 0 0.4rem;
    border: none;
    background: none;
    color: var(--theme-content-color);
    font-size: 1.5rem;
    line-height: 1;
    cursor: pointer;
  }
  .window-body {
    overflow: auto;
    padding: 0.5rem 0.75rem 1rem;
  }
</style>
