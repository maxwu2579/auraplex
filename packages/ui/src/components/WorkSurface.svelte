<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<div class="work-surface">
  <slot />
</div>

<style>
  .work-surface { display: contents; }
  .work-surface :global(.work-surface-card) {
    border: 1px solid var(--theme-divider-color);
    border-radius: 8px;
    background: var(--theme-popup-color);
    box-shadow: var(--theme-popup-shadow);
    color: var(--theme-content-color);
  }
  .work-surface :global(.work-surface-tabs) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: .45rem;
    margin-block: .6rem;
  }
  .work-surface :global(.work-surface-button) {
    border: 1px solid var(--theme-divider-color);
    border-radius: 6px;
    padding: .4rem .65rem;
    color: var(--theme-caption-color);
    background: var(--theme-button-default);
  }
  .work-surface :global(.work-surface-button[aria-pressed='true']),
  .work-surface :global(.work-surface-primary) {
    color: var(--theme-link-color);
    border-color: var(--theme-link-color);
    background: var(--theme-bg-accent-color);
  }
  .work-surface :global(.work-surface-count) {
    display: inline-block;
    min-width: 1.5em;
    margin-inline-start: .2rem;
    border: 1px solid var(--theme-divider-color);
    border-radius: 1rem;
    padding: 0 .35rem;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
</style>
