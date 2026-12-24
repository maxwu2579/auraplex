<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  export let isFullSize = false
</script>

<section class:full-size={isFullSize}>
  <header><slot name="title" /></header>
  <slot />
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .full-size {
    flex: 1;
  }
  header {
    flex-shrink: 0;
    padding-block-end: 0.65rem;
    border-bottom: 1px solid var(--theme-line);
    color: var(--theme-heading);
    font-weight: 600;
    overflow-wrap: anywhere;
  }
</style>
