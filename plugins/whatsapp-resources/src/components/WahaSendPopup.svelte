<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { WorkSurface, languageStore } from '@hcengineering/ui'
  import { createEventDispatcher } from 'svelte'
  import type { MessageScope } from '../messageActions'
  import WahaActions from './WahaActions.svelte'

  export let scope: MessageScope
  export let engine: string
  const dispatch = createEventDispatcher<{ close: boolean }>()
</script>

<WorkSurface>
  <div class="work-surface-card popup" role="dialog" aria-labelledby="waha-send-title">
    <h3 id="waha-send-title">{$languageStore === 'zh' ? '更多发送方式' : 'More message types'}</h3>
    <WahaActions {scope} {engine} on:close={(event) => dispatch('close', event.detail)} />
    <button type="button" class="work-surface-button close" on:click={() => dispatch('close', false)}>
      {$languageStore === 'zh' ? '取消' : 'Cancel'}
    </button>
  </div>
</WorkSurface>

<style>
  .popup {
    width: min(28rem, 90vw);
    box-sizing: border-box;
    max-height: 80vh;
    overflow: auto;
    padding: var(--theme-card-padding);
  }
  h3 {
    margin: 0 0 0.45rem;
    color: var(--theme-heading);
  }
  .close {
    margin-top: 0.65rem;
  }
</style>
