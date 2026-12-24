<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { createEventDispatcher } from 'svelte'
  import { type Material } from '@hcengineering/materials'
  import type { Ref } from '@hcengineering/core'
  import { t } from '../trStore'

  export let items: Material[]
  export let value = ''
  export let linked: Ref<Material> | undefined = undefined
  export let required = false
  const dispatch = createEventDispatcher<{ change: string, select: Material }>()
  let open = false
  $: search = value.normalize('NFKC').trim().toLocaleLowerCase()
  $: matches =
    search === ''
      ? []
      : items
        .filter((item) => (item.code + ' ' + item.name).normalize('NFKC').toLocaleLowerCase().includes(search))
        .slice(0, 12)
  $: material = items.find((item) => item._id === linked)
  function choose (item: Material): void {
    open = false
    dispatch('select', item)
  }
  function focusOut (event: FocusEvent & { currentTarget: HTMLDivElement }): void {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) open = false
  }
  function keys (event: KeyboardEvent): void {
    if (event.key === 'Enter' && open && matches.length > 0) {
      event.preventDefault()
      choose(matches[0])
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      open = false
    }
  }
</script>

<div class="picker" on:focusout={focusOut}>
  <input
    {value}
    {required}
    aria-label={$t('物料名称或编号')}
    placeholder={$t('物料名称或编号')}
    on:input={(event) => {
      open = true
      dispatch('change', event.currentTarget.value)
    }}
    on:focus={() => (open = true)}
    on:keydown={keys}
  />
  {#if material !== undefined}<small>{$t('已关联')} · {material.code}</small>{/if}
  {#if open && matches.length > 0}
    <ul aria-label={$t('搜索结果')}>
      {#each matches as item (item._id)}
        <li>
          <button
            type="button"
            on:click={() => {
              choose(item)
            }}>{item.code} · {item.name}</button
          >
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .picker {
    position: relative;
    min-width: 0;
  }
  input,
  button {
    font: inherit;
    color: inherit;
    border: 1px solid var(--theme-button-border);
    border-radius: 0.35rem;
    padding: 0.4rem 0.55rem;
    background: var(--theme-button-default);
  }
  input {
    box-sizing: border-box;
    width: 100%;
  }
  small {
    display: block;
    color: var(--theme-caption-color);
  }
  ul {
    position: absolute;
    z-index: 3;
    top: 100%;
    left: 0;
    width: max(100%, 11rem);
    max-height: 14rem;
    overflow: auto;
    list-style: none;
    padding: 0.25rem;
    margin: 0;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.35rem;
    background: var(--theme-surface);
    box-shadow: var(--popup-shadow);
  }
  li button {
    display: block;
    width: 100%;
    border: 0;
    text-align: left;
    cursor: pointer;
  }
  li button:hover {
    background: var(--theme-button-hovered);
  }
</style>
