<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { workPriorities, type WorkPriority } from '@hcengineering/core'
  import { createEventDispatcher } from 'svelte'
  import { languageStore } from '@hcengineering/theme'

  export let value: WorkPriority | '' = 'normal'
  export let allowAll = false
  export let label = ''
  const dispatch = createEventDispatcher<{ change: WorkPriority | '' }>()
  $: zh = $languageStore === 'zh'
  $: labels = zh
    ? { urgent: '紧急', high: '高', normal: '普通', low: '低' }
    : { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' }
  function change (event: Event): void {
    const select = event.currentTarget as HTMLSelectElement
    const next = select.value as WorkPriority | ''
    select.value = value
    dispatch('change', next)
  }
</script>

<select aria-label={label || (zh ? '优先级' : 'Priority')} {value} on:change={change}>
  {#if allowAll}<option value="">{zh ? '全部优先级' : 'All priorities'}</option>{/if}
  {#each workPriorities as priority (priority)}<option value={priority}>{labels[priority]}</option>{/each}
</select>

<style>
  select {
    color: var(--theme-caption-color);
    background: var(--theme-button-default);
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.3rem;
    padding: 0.35rem;
  }
</style>
