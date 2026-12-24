<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { Component, type AnyComponent } from '@hcengineering/ui'
  import { hasResource as hasCustomerActions, createQuery } from '@hcengineering/presentation'
  const customerActions = 'departments:component:CustomerActions' as AnyComponent
  import type { Ref } from '@hcengineering/core'
  import prospects, { type Prospect } from '@hcengineering/prospects'
  import MailPanel from './MailPanel.svelte'

  export let _id: Ref<Prospect>
  let prospect: Prospect | undefined
  const query = createQuery()
  $: query.query(prospects.class.Prospect, { _id }, (docs) => {
    prospect = docs[0]
  })
</script>

{#if prospect !== undefined}
  <div class="prospect-panel work-page">
    <h2>{prospect.name}</h2>
    <p>{prospect.company}</p>
    {#if hasCustomerActions(customerActions)}<Component
        is={customerActions}
        props={{ customer: prospect._id, phone: prospect.mobile || prospect.phone, prospect: true }}
      />{/if}
    {#key prospect._id}<MailPanel value={prospect} />{/key}
  </div>
{/if}

<style>
  .prospect-panel {
    padding: 1rem;
    height: 100%;
    overflow-y: auto;
    color: var(--theme-caption-color);
  }
</style>
