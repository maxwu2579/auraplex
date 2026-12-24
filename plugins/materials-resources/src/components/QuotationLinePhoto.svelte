<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { Photo } from '@hcengineering/attachment'
  import { createEventDispatcher } from 'svelte'
  import { t } from '../trStore'
  import QuotationThumbnail from './QuotationThumbnail.svelte'

  export let pictures: Photo[]
  export let photo: string | null | undefined
  export let name: string
  const dispatch = createEventDispatcher<{ change: string | null | undefined }>()
  $: displayed = photo === undefined ? pictures[0]?.file : photo
</script>

<div class="choice">
  <div class="thumb"><QuotationThumbnail file={displayed} {name} size={180} /></div>
  <select
    aria-label={$t('报价图片')}
    value={photo === undefined ? 'first' : (photo ?? '')}
    on:change={(event) => {
      const value = event.currentTarget.value
      dispatch('change', value === 'first' ? undefined : value === '' ? null : value)
    }}
  >
    <option value="first">{$t('第一张图片')}</option>
    <option value="">{$t('不显示图片')}</option>
    {#if photo && !pictures.some((item) => item.file === photo)}<option value={photo}>{$t('已保存图片')}</option>{/if}
    {#each pictures as item, index (item._id)}<option value={item.file}
        >{$t('图片 {n}').replace('{n}', String(index + 1))}</option
      >{/each}
  </select>
</div>

<style>
  .choice {
    display: grid;
    gap: 0.3rem;
    align-items: start;
    min-width: 0;
  }
  .thumb {
    width: 100%;
    height: 4.3rem;
    display: grid;
    place-items: center;
    overflow: hidden;
    background: var(--theme-button-default);
    border-radius: 0.4rem;
  }
  select {
    min-width: 0;
    font: inherit;
    color: inherit;
    background: var(--theme-button-default);
    padding: 0.25rem;
    border: 1px solid var(--theme-button-border);
    border-radius: 0.35rem;
  }
</style>
