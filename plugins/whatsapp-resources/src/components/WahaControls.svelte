<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<div class="waha-controls"><slot /></div>

<style>
  .waha-controls {
    display: contents;
  }
  .waha-controls :global(.waha-field) {
    min-width: 0;
    max-width: 100%;
    min-height: var(--theme-control-height);
    box-sizing: border-box;
    padding: 0.4rem 0.65rem;
    border: 1px solid var(--theme-control-border);
    border-radius: var(--theme-card-radius);
    color: var(--theme-text);
    background: var(--theme-surface);
    font: inherit;
  }
  .waha-controls :global(.waha-field:focus-visible) {
    outline: 2px solid var(--theme-accent);
    outline-offset: 1px;
  }
  .waha-controls :global(input[type='checkbox']) {
    accent-color: var(--theme-accent);
  }
  .waha-controls :global(.waha-icon) {
    display: inline-grid;
    place-items: center;
    width: var(--theme-control-height);
    padding: 0;
    flex: none;
  }
  .waha-controls :global(.waha-sr-only) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .waha-controls :global(.work-surface-button:disabled) {
    opacity: 0.55;
  }
</style>
