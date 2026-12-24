<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { Order } from '@hcengineering/departments'
  import { languageStore } from '@hcengineering/ui'

  /** Paid is green, a part payment shows its share, nothing yet is grey. Never shows an amount. */
  export let order: Order
  $: zh = $languageStore === 'zh'
</script>

{#if order.paidOn !== undefined}
  <span class="tag paid">{zh ? '已付款' : 'Paid'}</span>
{:else if order.paidPercent !== undefined}
  <span class="tag part" style:--share={order.paidPercent + '%'}
    ><span>{zh ? '已付' : 'Paid'} {order.paidPercent}%</span></span
  >
{:else}
  <span class="tag">{zh ? '未付款' : 'Unpaid'}</span>
{/if}

<style>
  .tag {
    display: inline-flex;
    align-items: center;
    padding: 0.1rem 0.55rem;
    border-radius: 0.35rem;
    border: 1px solid var(--theme-line);
    color: var(--theme-muted);
    font-size: 0.75rem;
    font-weight: 600;
    line-height: 1.4;
    white-space: nowrap;
  }
  .paid {
    background: #17803d;
    border-color: #17803d;
    color: #fff;
  }
  .part {
    border-color: #d97706;
    color: #5c3200;
    background: linear-gradient(to right, #fbbf24 var(--share), #fef3c7 var(--share));
  }
</style>
