<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { Class, Doc, Ref } from '@hcengineering/core'
  import type { WorkOrderPart } from '@hcengineering/departments'
  import { getClient, getFileUrl } from '@hcengineering/presentation'
  import { languageStore } from '@hcengineering/ui'
  import { tick } from 'svelte'
  import { tinyPicture } from '../pictures'

  /** The parts used for a job. They only name the material; the stock is never changed from here. */
  export let parts: WorkOrderPart[]
  export let showPhotos: boolean
  export let readonly = false

  type Material = Doc & { code: string, name: string, unit: string, photos?: number }
  type Photo = Doc & { attachedTo: string, file: string }
  const materialClass = 'materials:class:Material' as Ref<Class<Material>>
  const photoClass = 'attachment:class:Photo' as Ref<Class<Photo>>
  const client = getClient()
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  let materials: Material[] = []
  let loading = false
  let loaded = false
  let search = ''
  let open = false
  let list: HTMLElement | undefined
  let chosen = 0
  let pictures = new Map<string, string>()
  $: if (!readonly && !loaded && !loading) void load()
  async function load (): Promise<void> {
    loading = true
    try {
      if (client.getHierarchy().hasClass(materialClass)) materials = await client.findAll(materialClass, {})
    } catch {
    } finally {
      loaded = true
      loading = false
    }
  }
  const plain = (value: string): string => value.normalize('NFKC').trim().toLocaleLowerCase()
  $: words = plain(search)
    .split(/\s+/)
    .filter((it) => it !== '')
  $: matches =
    words.length === 0
      ? []
      : materials
        .filter((it) => {
          const text = plain(it.code + ' ' + it.name)
          return words.every((word) => text.includes(word))
        })
        .slice(0, 12)
  $: chosen = Math.min(chosen, Math.max(0, matches.length - 1))
  $: void loadPictures(matches)
  /** The results open under the field, which may be at the bottom of the screen. */
  async function showList (_matches: Material[]): Promise<void> {
    await tick()
    list?.scrollIntoView({ block: 'nearest' })
  }
  $: if (open) void showList(matches)
  async function photoOf (ids: string[]): Promise<Map<string, string>> {
    const found = await client.findAll(photoClass, { attachedTo: { $in: ids } } as any)
    return new Map(found.map((it) => [it.attachedTo, it.file]))
  }
  async function loadPictures (items: Material[]): Promise<void> {
    const missing = items.filter((it) => (it.photos ?? 0) > 0 && !pictures.has(it._id)).map((it) => it._id as string)
    if (missing.length === 0) return
    for (const id of missing) pictures.set(id, '')
    try {
      for (const [id, file] of await photoOf(missing)) pictures.set(id, getFileUrl(file))
      pictures = pictures
    } catch {}
  }

  async function add (item: Material): Promise<void> {
    search = ''
    open = false
    const at = parts.findIndex((it) => it.material === item._id)
    if (at >= 0) {
      parts = parts.map((it, index) => (index === at ? { ...it, quantity: it.quantity + 1 } : it))
      return
    }
    parts = [...parts, { material: item._id, code: item.code, name: item.name, quantity: 1, unit: item.unit }]
    if ((item.photos ?? 0) === 0) return
    try {
      const file = (await photoOf([item._id])).get(item._id)
      if (file === undefined) return
      const photo = await tinyPicture(getFileUrl(file))
      parts = parts.map((it) => (it.material === item._id ? { ...it, photo } : it))
    } catch {}
  }
  function addText (): void {
    const name = search.trim()
    search = ''
    open = false
    parts = [...parts, { code: '', name, quantity: 1, unit: '' }]
  }
  function keys (event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      open = true
      chosen = Math.max(0, Math.min(matches.length - 1, chosen + (event.key === 'ArrowDown' ? 1 : -1)))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (open && matches[chosen] !== undefined) void add(matches[chosen])
      else if (search.trim() !== '' && !loading) addText()
    } else if (event.key === 'Escape' && open) {
      event.stopPropagation()
      open = false
    }
  }
  function away (event: FocusEvent & { currentTarget: HTMLDivElement }): void {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) open = false
  }
  $: pictured = showPhotos && parts.some((it) => it.photo !== undefined)
  function setQuantity (index: number, value: string): void {
    parts = parts.map((it, i) => (i === index ? { ...it, quantity: Number(value) } : it))
  }
</script>

{#if !readonly}
  <div class="search" on:focusout={away}>
    <input
      bind:value={search}
      placeholder={L('快捷搜索物料：打编号或名称', 'Find a part by code or name')}
      aria-label={L('搜索物料', 'Find a part')}
      autocomplete="off"
      on:input={() => {
        open = true
        chosen = 0
      }}
      on:focus={() => {
        open = true
      }}
      on:keydown={keys}
    />
    {#if open && search.trim() !== ''}
      <ul bind:this={list}>
        {#each matches as item, index (item._id)}
          <li>
            <button type="button" class:chosen={index === chosen} on:click={() => add(item)}>
              <span class="picture"
                >{#if pictures.get(item._id)}<img src={pictures.get(item._id)} alt="" loading="lazy" />{/if}</span
              >
              <span class="name"><b>{item.code}</b><br />{item.name}</span>
            </button>
          </li>
        {/each}
        <li>
          <button type="button" on:click={addText}
            >{matches.length === 0
              ? loading
                ? L('正在读取物料', 'Loading parts') + ' · '
                : L('物料库里没有', 'Not in the parts list') + ' · '
              : ''}{L(`直接写“${search.trim()}”`, `Add "${search.trim()}" as text`)}</button
          >
        </li>
      </ul>
    {/if}
  </div>
{/if}
{#if parts.length === 0}
  <p>{L('没有用到物料。', 'No parts.')}</p>
{:else}
  <ul class="parts">
    {#each parts as part, index}
      <li>
        {#if pictured}<span class="picture"
            >{#if part.photo}<img src={part.photo} alt="" />{/if}</span
          >{/if}
        <span class="name"
          >{#if part.code !== ''}<b>{part.code}</b><br />{/if}{part.name}</span
        >
        {#if readonly}
          <span>{part.quantity} {part.unit}</span>
        {:else}
          <input
            class="quantity"
            type="number"
            inputmode="decimal"
            min="0"
            step="any"
            value={part.quantity}
            aria-label={L('数量', 'Quantity') + ' · ' + part.name}
            on:input={(event) => {
              setQuantity(index, event.currentTarget.value)
            }}
          />
          <span class="unit">{part.unit}</span>
          <button
            type="button"
            class="remove"
            aria-label={L('移除', 'Remove') + ' · ' + part.name}
            on:click={() => {
              parts = parts.filter((_, i) => i !== index)
            }}>×</button
          >
        {/if}
      </li>
    {/each}
  </ul>
{/if}
<p>{L('只做记录，不会扣库存。', 'A record only. The stock is not changed.')}</p>

<style>
  p {
    margin: 0;
    color: var(--theme-muted);
    font-size: 0.8125rem;
  }
  .search {
    position: relative;
  }
  input {
    width: 100%;
    min-height: 2.5rem;
    box-sizing: border-box;
    padding: 0.4rem 0.7rem;
    font: inherit;
    color: var(--theme-heading);
    background: var(--theme-surface);
    border: 1px solid var(--theme-control-border);
    border-radius: 0.4rem;
  }
  .search ul {
    position: absolute;
    z-index: 5;
    inset-inline: 0;
    top: 100%;
    max-height: min(22rem, 50vh);
    overflow: auto;
    margin: 0.2rem 0 0;
    padding: 0.25rem;
    list-style: none;
    background: var(--theme-surface);
    border: 1px solid var(--theme-line);
    border-radius: 0.4rem;
    box-shadow: var(--popup-shadow);
  }
  .search button {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    width: 100%;
    min-height: 2.75rem;
    padding: 0.3rem 0.5rem;
    border: 0;
    border-radius: 0.3rem;
    background: transparent;
    color: var(--theme-heading);
    text-align: start;
    cursor: pointer;
  }
  .search button:hover,
  .search button.chosen {
    background: var(--theme-active-surface);
  }
  .picture {
    flex: none;
    width: 2.75rem;
    height: 2.75rem;
    border-radius: 0.3rem;
    background: var(--theme-active-surface);
    overflow: hidden;
  }
  .picture img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    background: #fff;
  }
  .name {
    flex: 1 1 auto;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .parts {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .parts li {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--theme-line);
  }
  .quantity {
    flex: none;
    width: 5rem;
    text-align: end;
  }
  .unit {
    flex: none;
    min-width: 2rem;
  }
  .remove {
    flex: none;
    width: 2.5rem;
    height: 2.5rem;
    border: 0;
    background: transparent;
    color: var(--theme-overdue);
    font-size: 1.25rem;
    cursor: pointer;
  }
</style>
