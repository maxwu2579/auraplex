<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { createEventDispatcher } from 'svelte'
  import { languageStore } from '@hcengineering/theme'
  import ui from '../plugin'
  import { showPopup } from '../popups'
  import DatePopup from './calendar/DatePopup.svelte'
  import Label from './Label.svelte'

  /** A date-only ISO string, independent of the browser's display language. */
  export let value = ''
  export let name: string
  export let clearName = ''
  export let allowClear = true
  const dispatch = createEventDispatcher<{ change: string }>()

  $: date = value === '' ? null : new Date(value + 'T12:00:00')
  $: formatted =
    date === null ? '' : new Intl.DateTimeFormat($languageStore || undefined, { dateStyle: 'medium' }).format(date)

  function update (selected: Date | null): void {
    if (selected === null && !allowClear) return
    value =
      selected === null
        ? ''
        : [
            String(selected.getFullYear()).padStart(4, '0'),
            String(selected.getMonth() + 1).padStart(2, '0'),
            String(selected.getDate()).padStart(2, '0')
          ].join('-')
    dispatch('change', value)
  }

  function open (event: MouseEvent & { currentTarget: HTMLButtonElement }): void {
    showPopup(
      DatePopup,
      { currentDate: date, noShift: true },
      event.currentTarget,
      undefined,
      (selected?: Date | null) => {
        if (selected !== undefined) update(selected)
      }
    )
  }
</script>

<div class="date-control">
  <button type="button" aria-label={formatted === '' ? name : name + ' · ' + formatted} on:click={open}>
    {#if formatted === ''}<Label label={ui.string.NoDate} />{:else}{formatted}{/if}
  </button>
  {#if allowClear && value !== ''}<button
      type="button"
      class="clear"
      aria-label={clearName + ' · ' + name}
      on:click={() => {
        update(null)
      }}>×</button
    >{/if}
</div>

<style>
  .date-control {
    display: flex;
    gap: var(--theme-work-gap-xs);
    min-width: 0;
  }
  button {
    min-block-size: var(--theme-control-height);
    padding: var(--theme-work-gap-xs) var(--theme-work-gap);
    background: var(--theme-surface);
    color: var(--theme-text);
    border: 1px solid var(--theme-control-border);
    border-radius: var(--theme-card-radius);
    font: inherit;
    cursor: pointer;
    text-align: start;
    overflow-wrap: anywhere;
  }
  button:hover {
    background: var(--theme-active-surface);
  }
  .clear {
    padding-inline: var(--theme-work-gap-xs);
  }
</style>
