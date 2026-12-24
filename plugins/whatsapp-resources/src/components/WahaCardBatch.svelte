<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { languageStore } from '@hcengineering/ui'
  import { SortingOrder, type Class, type Doc, type Ref } from '@hcengineering/core'
  import { createQuery } from '@hcengineering/presentation'
  import { onDestroy } from 'svelte'
  import { request } from '../api'
  export let initialCard = ''
  type Card = Doc & {
    name: string
    whatsappExists?: boolean
    whatsappCheckedOn?: number
    phone: string
    mobile: string
  }
  const query = createQuery()
  let cards: Card[] = []
  let selected = new Set<string>()
  let search = ''
  let checked = 0
  let failed = 0
  let busy = false
  let stopped = false
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: if (initialCard) selected = new Set(initialCard.split(',').filter(Boolean).slice(0, 50))
  $: query.query(
    'prospects:class:Prospect' as Ref<Class<Card>>,
    search === '' ? {} : { $search: search },
    (rows) => {
      cards = rows
    },
    { limit: 100, sort: { name: SortingOrder.Ascending } }
  )
  onDestroy(() => {
    stopped = true
  })
  function select (id: string, value: boolean): void {
    if (value && selected.size < 100) selected.add(id)
    else if (!value) selected.delete(id)
    selected = new Set(selected)
  }
  async function run (): Promise<void> {
    if (busy) return
    busy = true
    checked = failed = 0
    try {
      for (const card of selected) {
        if (stopped) break
        try {
          await request('workspace-feature', 'POST', { op: 'checkCard', card })
          checked++
        } catch {
          failed++
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 1050))
      }
    } finally {
      busy = false
    }
  }
</script>

<section class="work-surface-card batch">
  <h2>{L('名片批量查号码', 'Check business card numbers')}</h2>
  <label>{L('搜索名片', 'Search cards')} <input class="waha-field" type="search" bind:value={search} /></label>
  <button class="work-surface-button work-surface-primary" disabled={busy || selected.size === 0} on:click={run}>
    {L('查 WhatsApp', 'Check WhatsApp')} · {selected.size}
  </button>
  <p role="status">{L('成功', 'Checked')} {checked} · {L('失败', 'Failed')} {failed}</p>
  <ul>
    {#each cards as card (card._id)}
      <li>
        <label
          ><input
            type="checkbox"
            disabled={busy || (!selected.has(card._id) && selected.size >= 100)}
            checked={selected.has(card._id)}
            on:change={(event) => {
              select(card._id, event.currentTarget.checked)
            }}
          />
          {card.name} · {card.mobile || card.phone || '—'} · {card.whatsappExists === undefined
            ? L('未查询', 'Unchecked')
            : card.whatsappExists
              ? L('有', 'Yes')
              : L('没有', 'No')}{#if card.whatsappCheckedOn}
            · {new Date(card.whatsappCheckedOn).toLocaleString()}{/if}
        </label>
      </li>
    {:else}<li>{L('没有可查看的名片', 'No visible business cards')}</li>{/each}
  </ul>
</section>

<style>
  .batch {
    padding: var(--theme-card-padding);
  }
  ul {
    display: grid;
    gap: 0.5rem;
  }
  input {
    max-width: 100%;
  }
</style>
