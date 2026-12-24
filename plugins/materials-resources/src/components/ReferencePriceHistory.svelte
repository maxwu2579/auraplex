<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import contact, { formatName } from '@hcengineering/contact'
  import { priceDateLabel, type Material, type ReferencePrice } from '@hcengineering/materials'
  import { createQuery } from '@hcengineering/presentation'
  import { t } from '../trStore'
  export let material: Material
  const peopleQuery = createQuery()
  let names = new Map<string, string>()
  $: history = material.referencePriceHistory ?? []
  $: if (history.length > 0) {
    peopleQuery.query(
      contact.class.Person,
      { personUuid: { $in: [...new Set(history.map((event) => event.actor))] } },
      (people) => {
        names = new Map(
          people.flatMap((person) =>
            person.personUuid === undefined ? [] : [[String(person.personUuid), formatName(person.name)]]
          )
        )
      }
    )
  }
  const price = ({ amount, currency, year, month }: ReferencePrice): string =>
    currency + ' ' + amount.toFixed(2) + ' (' + priceDateLabel(year, month) + ')'
</script>

{#if material.referencePrice !== undefined}
  <p>
    <strong>{$t('默认价格')}</strong> · {material.referenceCurrency ?? 'MYR'}
    {material.referencePrice.toFixed(2)}
    {#if material.referenceYear !== undefined}
      ({priceDateLabel(material.referenceYear, material.referenceMonth)}){/if}
  </p>
{:else}<p>{$t('还没有默认价格')}</p>{/if}
{#if history.length > 0}
  <details>
    <summary>{$t('默认价格历史')}</summary>
    <ul>
      {#each history.slice().reverse() as event}
        <li>
          {new Date(event.time).toLocaleString()} · {names.get(event.actor) ?? event.actor}
          · {$t('旧价')}
          {event.previous === undefined ? '—' : price(event.previous)}
          · {$t('新价')}
          {price(event.next)}
        </li>
      {/each}
    </ul>
  </details>
{/if}

<style>
  p {
    margin: 0.45rem 0;
  }
  ul {
    max-height: 9rem;
    overflow: auto;
  }
</style>
