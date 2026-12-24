<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { createEventDispatcher } from 'svelte'
  import { getClient } from '@hcengineering/presentation'
  import contact, { formatName } from '@hcengineering/contact'
  import type { Class, Doc, Ref } from '@hcengineering/core'
  import { t } from '../trStore'

  interface Customer {
    id: string
    customer: string
    contact: string
    address: string
    phone: string
    fax: string
  }
  type Card = Doc & {
    name: string
    company?: string
    address?: string
    phone?: string
    mobile?: string
    fax?: string
    custom?: Record<string, unknown>
  }
  const cardClass = 'prospects:class:Prospect' as Ref<Class<Card>>
  const client = getClient()
  const dispatch = createEventDispatcher<{ select: Customer }>()
  const cardFax = (item: Card): string =>
    item.fax ?? String(Object.entries(item.custom ?? {}).find(([key]) => /^(fax|传真)$/i.test(key))?.[1] ?? '')
  let keyword = ''
  let found: Customer[] = []
  let error = false
  let busy = false

  async function select (item: Customer): Promise<void> {
    found = []
    let phone = item.phone
    if (phone === '') {
      try {
        const channel = await client.findOne(contact.class.Channel, {
          attachedTo: item.id as Ref<Doc>,
          provider: contact.channelProvider.Phone
        })
        phone = channel?.value ?? ''
      } catch {}
    }
    dispatch('select', { ...item, phone })
  }

  async function search (): Promise<void> {
    if (busy || keyword.trim() === '') return
    busy = true
    found = []
    error = false
    const search = { $like: '%' + keyword.trim() + '%' }
    try {
      const [cards, companies, people] = await Promise.all([
        client.getHierarchy().hasClass(cardClass)
          ? client.findAll(cardClass, { $or: [{ name: search }, { company: search }] }, { limit: 10 }).catch(() => [])
          : [],
        client.findAll(contact.class.Organization, { name: search }, { limit: 6 }),
        client.findAll(contact.class.Person, { name: search }, { limit: 6 })
      ])
      found = [
        ...cards.map((item) => ({
          id: item._id,
          customer: item.company || item.name,
          contact: item.name,
          address: item.address ?? '',
          phone: item.phone || item.mobile || '',
          fax: cardFax(item)
        })),
        ...companies.map((item) => ({
          id: item._id,
          customer: item.name,
          contact: '',
          address: '',
          phone: '',
          fax: ''
        })),
        ...people.map((item) => ({
          id: item._id,
          customer: formatName(item.name).trim(),
          contact: formatName(item.name).trim(),
          address: '',
          phone: '',
          fax: ''
        }))
      ]
    } catch {
      error = true
    } finally {
      busy = false
    }
  }
</script>

<div class="search-wrap">
  <div class="search">
    <input
      bind:value={keyword}
      aria-label={$t('搜索客户或名片')}
      placeholder={$t('搜索客户或名片')}
      on:keydown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          void search()
        }
      }}
    />
    <button class="material-button" type="button" disabled={busy || keyword.trim() === ''} on:click={search}
      >{$t('搜索')}</button
    >
  </div>
  {#if error}<p role="alert">{$t('无法读取客户，请重试')}</p>{/if}
  {#if found.length > 0}
    <ul aria-label={$t('搜索结果')}>
      {#each found as item (item.id)}
        <li>
          <button class="material-button" type="button" on:click={() => select(item)}>
            {item.customer}{item.contact && item.contact !== item.customer ? ' · ' + item.contact : ''}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .search {
    display: flex;
    gap: 0.45rem;
    margin-bottom: 0.55rem;
  }
  input {
    min-width: 0;
    padding: 0.4rem;
    font: inherit;
    color: inherit;
    border: 1px solid var(--theme-button-border);
    border-radius: 0.35rem;
    background: var(--theme-button-default);
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    list-style: none;
    padding: 0;
  }
</style>
