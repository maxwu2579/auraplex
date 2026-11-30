<script lang="ts">
  import { translate, translateCB, type IntlString } from '@hcengineering/platform'
  import { languageStore } from '@hcengineering/ui'
  import { Label } from '@hcengineering/ui'

  import prospects, { prospectStats, visibleProspectFields, type Prospect, type ProspectTemplate } from '@hcengineering/prospects'
  import { createQuery } from '@hcengineering/presentation'
  import { getCurrentLocation, navigate } from '@hcengineering/ui'
  import type { ProspectFilterField } from '../filter'
  import { prospectFieldLabel, watchProspectTemplate } from '../templateFields'

  const query = createQuery()
  let template: ProspectTemplate | undefined
  watchProspectTemplate((value) => { template = value })
  let records: Prospect[] = []
  query.query(prospects.class.Prospect, {}, (items) => {
    records = items
  })
  $: stats = prospectStats(records, new Date())
  function open (field?: ProspectFilterField, value?: string): void {
    const loc = getCurrentLocation()
    navigate({ path: [...loc.path.slice(0, 3), 'directory'],
      query: field !== undefined && value !== undefined ? { statsField: field, statsValue: value } : undefined })
  }
  function localizer (language: string): (id: IntlString) => string {
    return (id) => {
      let value = ''
      translateCB(id, {}, language, (text) => { value = text })
      return value
    }
  }
  let local = localizer('en')
  async function updateLanguage (language: string): Promise<void> {
    await translate(prospects.string.PageLibrary, {}, language)
    if (language === $languageStore) local = localizer(language)
  }
  $: void updateLanguage($languageStore)
  let statuses: Record<string, string>
  $: statuses = {
    new: local(prospects.string.PageNew),
    sent: local(prospects.string.PageSent),
    replied: local(prospects.string.PageReplied),
    'do-not-send': local(prospects.string.PageOptOut),
    bounced: local(prospects.string.PageBounced),
    converted: local(prospects.string.PageConverted)
  }
  let groups: Array<{ key: 'source' | 'country' | 'industry' | 'status', title: string }>
  $: groups = visibleProspectFields(template?.fields).flatMap((field) => {
    const { key } = field
    return key === 'source' || key === 'country' || key === 'industry'
      ? [{ key, title: prospectFieldLabel(field, local) }]
      : []
  })
  $: groupsWithStatus = [...groups, { key: 'status', title: local(prospects.string.PageStatus) } as const]
</script>

<div class="page work-page">
  <h1><Label label={prospects.string.PageStatistics} /></h1>
  <div class="summary">
    <button
      on:click={() => {
        open()
      }}><Label label={prospects.string.PageTotal} /> {stats.total}</button
    ><button
      on:click={() => {
        open('period', 'week')
      }}><Label label={prospects.string.PageWeek} /> {stats.week}</button
    ><button
      on:click={() => {
        open('period', 'month')
      }}><Label label={prospects.string.PageMonth} /> {stats.month}</button
    >
  </div>
  {#each groupsWithStatus as group}
    <h2>{group.title}</h2>
    <div class="summary">
      {#each Object.entries(stats[group.key]) as [key, count]}<button
          on:click={() => {
            open(group.key, key)
          }}>{statuses[key] ?? key}：{count}</button
        >{/each}
    </div>
  {/each}
</div>

<style>
  .page {
    padding: 1.5rem;
    overflow: auto;
    color: var(--theme-content-color);
  }
  .summary {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  button {
    color: var(--theme-content-color);
    background: var(--theme-button-default);
    border: 1px solid var(--theme-button-border);
    border-radius: 0.4rem;
    padding: 0.5rem;
    cursor: pointer;
  }

  .summary button { padding: var(--theme-card-padding); border: 1px solid var(--theme-line); border-radius: var(--theme-card-radius); background: var(--theme-surface); box-shadow: var(--theme-card-shadow); }

</style>
