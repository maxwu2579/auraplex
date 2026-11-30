<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { WorkPriority } from '@hcengineering/core'
  import WorkPriorityMark from './WorkPriorityMark.svelte'
  export let priority: WorkPriority = 'normal'
  export let title: string
  export let subtitle = ''
  export let code = ''
  export let label = ''
  export let due = ''
  export let assignee = ''
  export let late = false
  export let draggable = false
  export let href: string | undefined = undefined
</script>

<svelte:element this={href === undefined ? 'button' : 'a'} {href} type={href === undefined ? 'button' : undefined}
  class="work-card" {draggable} on:click on:dragstart on:dragend>
  {#if label}<span class="tag">{label}</span>{/if}
  {#if code}<small>{code}</small>{/if}
  <strong><WorkPriorityMark value={priority} />{title}</strong>
  {#if subtitle}<span>{subtitle}</span>{/if}
  {#if $$slots.default}<slot />{/if}
  {#if due || assignee}
    <div class="metadata">
      {#if due}<span class:late>{late ? '⚠ ' : ''}{due}</span>{/if}
      {#if assignee}<span class="avatar" title={assignee} aria-label={assignee}>{assignee.trim().split(/\s+/).map((part) => part[0]).join('').slice(0, 2)}</span>{/if}
    </div>
  {/if}
</svelte:element>

<style>
  .work-card {
    display: grid; gap: .35rem; width: 100%; text-align: start; padding: .75rem; margin-bottom: .5rem;
    border-radius: 8px; border: 1px solid var(--theme-divider-color); background: var(--theme-popup-color);
    box-shadow: var(--theme-popup-shadow); color: var(--theme-content-color); cursor: pointer; text-decoration: none;
  }
  .work-card:hover, .work-card:focus-visible { border-color: var(--theme-link-color); }
  strong { color: var(--theme-caption-color); overflow-wrap: anywhere; }
  .tag { width: fit-content; padding: .15rem .4rem; border-radius: .25rem; font-size: .76rem;
    background: var(--theme-bg-accent-color); color: var(--theme-link-color); }
  .metadata { display: flex; gap: .5rem; justify-content: space-between; align-items: center; }
  .late { color: var(--theme-error-color); }
  .avatar { display: inline-grid; place-items: center; margin-inline-start: auto; min-width: 1.7rem; height: 1.7rem;
    border-radius: 50%; color: var(--theme-caption-color); background: var(--theme-bg-accent-color); font-size: .75rem; }
</style>
