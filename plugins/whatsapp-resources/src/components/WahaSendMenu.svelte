<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { createEventDispatcher, onDestroy } from 'svelte'
  import { languageStore, showPopup } from '@hcengineering/ui'
  import type { MessageScope } from '../messageActions'
  import WahaSendPopup from './WahaSendPopup.svelte'

  export let scope: MessageScope
  export let engine: string
  let popup: ReturnType<typeof showPopup> | undefined
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type
  const dispatch = createEventDispatcher<{ applied: void }>()
  onDestroy(() => popup?.close())

  function open (): void {
    popup = showPopup(WahaSendPopup, { scope, engine }, 'float', (sent?: boolean) => {
      popup = undefined
      if (sent === true) dispatch('applied')
    })
  }
</script>

<button type="button" class="work-surface-button" aria-haspopup="dialog" on:click={open}>
  {$languageStore === 'zh' ? '更多发送方式' : 'More message types'}
</button>
