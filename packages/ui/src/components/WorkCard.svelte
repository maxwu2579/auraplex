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

<div class="work-card">
  <svelte:element
    this={href === undefined ? 'button' : 'a'}
    {href}
    type={href === undefined ? 'button' : undefined}
    class="work-card-content"
    {draggable}
    on:click
    on:dragstart
    on:dragend
  >
    {#if label}<span class="tag work-surface-tag">{label}</span>{/if}
    {#if $$slots.leading}<slot name="leading" />{:else if code}<small>{code}</small>{/if}
    <strong><WorkPriorityMark value={priority} />{title}</strong>
    {#if subtitle}<span>{subtitle}</span>{/if}
    {#if $$slots.default}<slot />{/if}
    {#if due || assignee}
      <div class="metadata">
        {#if due}<span class:late>{late ? '⚠ ' : ''}{due}</span>{/if}
        {#if assignee}<span class="avatar" title={assignee} aria-label={assignee}
            >{assignee
              .trim()
              .split(/\s+/)
              .map((part) => part[0])
              .join('')
              .slice(0, 2)}</span
          >{/if}
      </div>
    {/if}
  </svelte:element>
  {#if $$slots.footer}<div class="footer"><slot name="footer" /></div>{/if}
</div>

<style>
  .work-card {
    width: 100%;
    margin-bottom: 0.5rem;
    border-radius: var(--theme-card-radius);
    border: 1px solid var(--theme-line);
    background: var(--theme-surface);
    box-shadow: var(--theme-card-shadow);
    color: var(--theme-text);
  }
  .work-card-content {
    display: grid;
    gap: 0.35rem;
    width: 100%;
    text-align: start;
    padding: var(--theme-card-padding);
    border-radius: inherit;
    box-sizing: border-box;
    color: inherit;
    cursor: pointer;
    text-decoration: none;
  }
  .footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0.75rem 0.65rem;
    border-top: 1px solid var(--theme-divider-color);
  }
  .work-card:hover,
  .work-card:focus-within {
    border-color: var(--theme-link-color);
  }
  strong {
    color: var(--theme-caption-color);
    overflow-wrap: anywhere;
  }
  .tag {
    width: fit-content;
    padding: 0.15rem 0.4rem;
    border-radius: 0.25rem;
    font-size: 0.76rem;
    background: var(--theme-bg-accent-color);
    color: var(--theme-link-color);
  }
  .metadata {
    display: flex;
    gap: 0.5rem;
    justify-content: space-between;
    align-items: center;
  }
  .late {
    color: var(--theme-overdue);
  }
  .avatar {
    display: inline-grid;
    place-items: center;
    margin-inline-start: auto;
    min-width: 1.7rem;
    height: 1.7rem;
    border-radius: 50%;
    color: var(--theme-caption-color);
    background: var(--theme-bg-accent-color);
    font-size: 0.75rem;
  }
</style>
