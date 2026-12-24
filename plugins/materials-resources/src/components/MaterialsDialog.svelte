<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { createEventDispatcher, onMount } from 'svelte'
  import { t } from '../trStore'
  export let title: string
  export let busy = false
  let closeButton: HTMLButtonElement
  const dispatch = createEventDispatcher()
  const close = (): void => {
    if (!busy) dispatch('close')
  }
  onMount(() => {
    const previous = document.activeElement as HTMLElement | null
    closeButton.focus()
    return () => previous?.focus()
  })
  function keys (event: KeyboardEvent): void {
    if (event.key === 'Escape' && !event.defaultPrevented) close()
    if (event.key !== 'Tab') return
    const panel = event.currentTarget as HTMLElement
    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex="0"]')
    ).filter((item) => !item.matches(':disabled') && item.getClientRects().length > 0)
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    }
    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }
</script>

<div class="overlay" role="presentation">
  <!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
  <section class="panel work-panel" role="dialog" aria-modal="true" aria-label={title} on:keydown={keys}>
    <header>
      <h2>{title}</h2>
      <button
        class="material-button"
        bind:this={closeButton}
        type="button"
        aria-label={$t('关闭')}
        disabled={busy}
        on:click={close}>×</button
      >
    </header>
    <slot />
  </section>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 1010;
    background: var(--theme-overlay-color);
    display: grid;
    place-items: center;
  }
  .panel {
    background: var(--theme-surface);
    width: min(58rem, 95vw);
    max-height: 90vh;
    overflow: auto;
    padding: 1.25rem;
    border-radius: 0.7rem;
    color: var(--theme-content-color);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
  }
  h2 {
    margin: 0;
    font-size: 1.15rem;
  }
  .panel :global(.material-button) {
    appearance: none;
    font: inherit;
    color: inherit;
    border: 1px solid var(--theme-button-border);
    background: var(--theme-button-default);
    border-radius: 0.4rem;
    padding: 0.45rem 0.65rem;
    cursor: pointer;
  }
  .panel :global(.material-button:disabled) {
    opacity: 0.55;
    cursor: default;
  }
  .panel :global(.material-primary) {
    background: var(--theme-accent);
    color: var(--theme-on-accent);
  }
</style>
