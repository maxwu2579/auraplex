<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { Blob, Ref } from '@hcengineering/core'
  import { getBlobRef } from '@hcengineering/presentation'
  import { t } from '../trStore'

  export let file: string | null | undefined = undefined
  export let name = ''
  export let size = 320
  let broken: string | null | undefined
  const thumbnail = (id: string, label: string, width: number) => getBlobRef(id as Ref<Blob>, label, width)
</script>

{#if file && broken !== file}
  {#key file}
    {#await thumbnail(file, name, size) then image}
      <img
        src={image.src}
        srcset={image.srcset}
        alt={name}
        loading="lazy"
        decoding="async"
        on:error={() => (broken = file)}
      />
    {/await}
  {/key}
{:else}
  <span>{$t('无图片')}</span>
{/if}

<style>
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  span {
    color: var(--theme-caption-color);
    font-size: min(0.75rem, 1em);
    text-align: center;
  }
</style>
