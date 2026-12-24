<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import type { DashboardCardId, DashboardTile, OperationDomain } from '@hcengineering/core'
  import departments from '@hcengineering/departments'
  import { getClient } from '@hcengineering/presentation'
  import { Label } from '@hcengineering/ui'

  export let department: string
  const s = departments.string
  const client = getClient()
  const domain = 'dashboard' as OperationDomain
  let allowed: DashboardCardId[] = []
  let tiles: DashboardTile[] = []
  let error = false
  let ready = false
  let saved = false

  async function load (): Promise<void> {
    try {
      const { value } = await client.domainRequest<{ allowed: DashboardCardId[], tiles: DashboardTile[] }>(domain, {
        op: 'defaults',
        department
      })
      allowed = value.allowed
      tiles = value.tiles
      ready = true
    } catch {
      error = true
    }
  }

  async function save (): Promise<void> {
    error = false
    saved = false
    try {
      const { value } = await client.domainRequest<{ success?: boolean }>(domain, {
        op: 'setDefault',
        department,
        tiles
      })
      if (value?.success === false) throw new Error('Layout changed')
      saved = true
    } catch {
      error = true
    }
  }

  function toggle (id: DashboardCardId, checked: boolean): void {
    saved = false
    tiles = checked ? [...tiles, { id, size: 'small' }] : tiles.filter((item) => item.id !== id)
  }

  onMount(() => {
    void load()
  })
</script>

<details class="defaults">
  <summary><Label label={s.DashboardDefaultCards} /></summary>
  {#if ready}
    <div class="items">
      {#each allowed as id (id)}
        <label
          ><input
            type="checkbox"
            checked={tiles.some((item) => item.id === id)}
            on:change={(ev) => {
              toggle(id, ev.currentTarget.checked)
            }}
          />
          <Label label={s[`Dashboard_${id}`]} /></label
        >
      {/each}
    </div>
    <button on:click={save}><Label label={s.DashboardSave} /></button>
  {/if}
  {#if saved}<p role="status"><Label label={s.DashboardSaved} /></p>{/if}
  {#if error}<p role="alert"><Label label={s.DashboardError} /></p>{/if}
</details>

<style>
  .defaults {
    border-top: 1px solid var(--theme-divider-color);
    margin: 0.75rem 0;
    padding: 0.75rem 0;
  }
  .items {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
    gap: 0.5rem;
    margin-block: 0.6rem;
  }
  summary {
    cursor: pointer;
  }
  button {
    color: var(--theme-link-color);
    padding: 0.35rem 0.65rem;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.35rem;
  }
</style>
