<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { languageStore, showPopup } from '@hcengineering/ui'
  import { createEventDispatcher, onMount } from 'svelte'
  import { canEditMessage, revokedPlaceholder, type MessageDraft, type MessageScope } from '../messageActions'
  import WahaMessageMenu from './WahaMessageMenu.svelte'

  export let scope: MessageScope
  export let id: string
  export let content: string
  export let outgoing = false
  export let sentOn = 0
  export let poll = false
  export let revoked = false
  export let engine = ''
  let trigger: HTMLButtonElement | undefined
  let popup: ReturnType<typeof showPopup> | undefined
  let opened = false
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type
  const dispatch = createEventDispatcher<{ compose: MessageDraft, applied: void }>()

  function open (): void {
    if (trigger === undefined || opened || revoked || content === revokedPlaceholder) return
    opened = true
    const now = Date.now()
    popup = showPopup(
      WahaMessageMenu,
      {
        scope,
        id,
        content,
        poll,
        engine,
        outgoing: outgoing && sentOn > 0 && now - sentOn >= 0 && now - sentOn <= 2 * 86_400_000,
        editable: canEditMessage(outgoing, sentOn, now)
      },
      trigger,
      (value?: MessageDraft | { changed: true }) => {
        opened = false
        popup = undefined
        if (value === undefined) return
        if ('changed' in value) dispatch('applied')
        else dispatch('compose', value)
      }
    )
  }

  onMount(() => {
    const bubble = trigger?.closest('article, li')
    let press: ReturnType<typeof setTimeout> | undefined
    let x = 0
    let y = 0
    const clear = (): void => {
      clearTimeout(press)
      press = undefined
    }
    const start = (event: Event): void => {
      const pointer = event as PointerEvent
      if (
        pointer.pointerType !== 'touch' ||
        (pointer.target instanceof Element && pointer.target.closest('button, a, input, video, audio'))
      ) {
        return
      }
      clear()
      x = pointer.clientX
      y = pointer.clientY
      press = setTimeout(open, 450)
    }
    const move = (event: Event): void => {
      const pointer = event as PointerEvent
      if (Math.hypot(pointer.clientX - x, pointer.clientY - y) > 10) clear()
    }
    bubble?.addEventListener('pointerdown', start)
    bubble?.addEventListener('pointermove', move)
    bubble?.addEventListener('pointerup', clear)
    bubble?.addEventListener('pointercancel', clear)
    return () => {
      clear()
      popup?.close()
      bubble?.removeEventListener('pointerdown', start)
      bubble?.removeEventListener('pointermove', move)
      bubble?.removeEventListener('pointerup', clear)
      bubble?.removeEventListener('pointercancel', clear)
    }
  })
</script>

{#if !revoked && content !== revokedPlaceholder}
  <button
    bind:this={trigger}
    class="work-surface-button waha-icon trigger"
    type="button"
    aria-label={$languageStore === 'zh' ? '消息操作' : 'Message actions'}
    aria-expanded={opened}
    on:click={open}>⋯</button
  >
{/if}

<style>
  .trigger {
    margin-inline-start: 0.25rem;
    min-height: 1.65rem;
    width: 1.8rem;
    font-weight: 700;
  }
  @media (hover: hover) {
    :global(article:not(:hover):not(:focus-within)) .trigger[aria-expanded='false'],
    :global(li:not(:hover):not(:focus-within)) .trigger[aria-expanded='false'] {
      opacity: 0;
    }
  }
</style>
