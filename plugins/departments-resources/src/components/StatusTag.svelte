<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { IntlString } from '@hcengineering/platform'
  import { Label } from '@hcengineering/ui'

  /** Small coloured label for an order or stage state. */
  export let status: 'active' | 'approval' | 'late' | 'done' | 'waiting' | 'muted'
  export let label: IntlString | undefined = undefined
  export let text: string | undefined = undefined
</script>

<span class="tag {status}"
  >{#if label !== undefined}<Label {label} />{:else}{text ?? ''}{/if}</span
>

<style>
  .tag {
    display: inline-flex;
    align-items: center;
    padding: 0.05rem 0.45rem;
    border-radius: calc(var(--theme-card-radius) / 2);
    background: var(--theme-surface);
    font-size: 0.75rem;
    font-weight: 500;
    line-height: 1.4;
    white-space: normal;
    overflow-wrap: anywhere;
    max-width: 100%;
    border: 1px solid currentColor;
  }
  .active {
    color: var(--theme-accent);
  }
  .approval {
    color: var(--theme-warn);
  }
  .late {
    color: var(--theme-overdue);
  }
  .done {
    color: var(--theme-success-text);
  }
  .muted,
  .waiting {
    color: var(--theme-muted);
  }
</style>
