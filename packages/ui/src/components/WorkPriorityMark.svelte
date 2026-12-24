<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { WorkPriority } from '@hcengineering/core'
  import { languageStore } from '@hcengineering/theme'
  export let value: WorkPriority = 'normal'
  $: zh = $languageStore === 'zh'
  $: title =
    value === 'urgent'
      ? zh
        ? '紧急'
        : 'Urgent'
      : value === 'high'
        ? zh
          ? '高优先级'
          : 'High priority'
        : zh
          ? '低优先级'
          : 'Low priority'
</script>

{#if value !== 'normal'}
  <span class={value} role="img" aria-label={title} {title}
    >{value === 'urgent' ? '⇈' : value === 'high' ? '↑' : '↓'}</span
  >
{/if}

<style>
  span {
    margin-inline-end: 0.2rem;
    font-family: 'Segoe UI Symbol', sans-serif;
    font-weight: 700;
  }
  .urgent {
    color: var(--theme-error-color);
  }
  .high {
    color: var(--theme-warning-color);
  }
  .low {
    color: var(--theme-content-color);
  }
</style>
