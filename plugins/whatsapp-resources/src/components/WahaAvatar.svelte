<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { request } from '../api'
  import { onMount } from 'svelte'
  export let channel: string
  export let name: string
  export let large = false
  let image: string | undefined
  let container: HTMLElement
  onMount(() => {
    let active = true
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      void request<{ image?: string }>('workspace-feature', 'POST', { op: 'avatar', channel })
        .then((value) => {
          if (active) image = value.image
        })
        .catch(() => {})
    })
    observer.observe(container)
    return () => {
      active = false
      observer.disconnect()
    }
  })
</script>

<span bind:this={container} class:large>
  {#if image}<img src={image} alt="" />{:else}{name.trim().slice(0, 1).toUpperCase() || '·'}{/if}
</span>

<style>
  span {
    display: inline-grid;
    place-items: center;
    border-radius: 50%;
    background: var(--theme-active-surface);
    color: var(--theme-accent);
    width: 1.8rem;
    height: 1.8rem;
    flex: none;
    overflow: hidden;
  }
  .large {
    width: 3rem;
    height: 3rem;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
