<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<div class="work-surface">
  <slot />
</div>

<style>
  .work-surface {
    display: contents;
  }
  .work-surface :global(.work-surface-card) {
    min-width: 0;
    border: 1px solid var(--theme-line);
    border-radius: var(--theme-card-radius);
    background: var(--theme-surface);
    box-shadow: var(--theme-card-shadow);
    color: var(--theme-text);
  }
  .work-surface :global(.work-surface-tabs) {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 0.25rem 0.65rem;
    margin-block: 0.6rem;
    border-bottom: 1px solid var(--theme-line);
  }
  .work-surface :global(.work-surface-button) {
    min-height: var(--theme-control-height);
    max-width: 100%;
    padding: 0.4rem 0.75rem;
    border: 1px solid var(--theme-control-border);
    border-radius: var(--theme-card-radius);
    color: var(--theme-heading);
    background: var(--theme-surface);
  }
  .work-surface :global(.work-surface-button:not(:disabled):hover) {
    background: var(--theme-page-background);
  }
  .work-surface :global(.work-surface-primary),
  .work-surface :global(.work-surface-primary:not(:disabled):hover) {
    color: var(--theme-on-accent);
    border-color: var(--theme-accent);
    background: var(--theme-accent);
  }
  .work-surface :global(.work-surface-primary:not(:disabled):hover) {
    background: var(--theme-accent-hover);
  }
  .work-surface :global(.work-surface-tabs > button) {
    min-height: var(--theme-row-control-height);
    padding: 0.45rem 0.7rem;
    border: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    background: transparent;
    color: var(--theme-muted);
  }
  .work-surface :global(.work-surface-tabs > button[aria-pressed='true']),
  .work-surface :global(.work-surface-tabs > button[aria-selected='true']) {
    color: var(--theme-accent);
    border-bottom-color: var(--theme-accent);
    font-weight: 600;
  }
  .work-surface :global(.work-surface-count) {
    min-width: 1.5em;
    margin-inline-start: 0.2rem;
    border-radius: var(--theme-card-radius);
    padding: 0 0.35rem;
    font-size: var(--theme-section-size);
    font-variant-numeric: tabular-nums;
    background: var(--theme-column-background);
    color: var(--theme-text);
  }
  .work-surface :global(.work-surface-tag) {
    display: inline-flex;
    align-items: center;
    width: fit-content;
    padding: 0.15rem 0.42rem;
    border-radius: calc(var(--theme-card-radius) / 2);
    font-size: var(--theme-section-size);
    font-weight: 600;
    color: var(--theme-accent);
    background: var(--theme-active-surface);
  }
</style>
