<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import departments from '@hcengineering/departments'
  import { Label } from '@hcengineering/ui'

  export let note = ''
  export let next = ''
  const s = departments.string
</script>

<label><Label label={s.CustomerCallNote} /><textarea bind:value={note} maxlength="2000" /></label>
<label><Label label={s.CustomerNextDate} /><input type="date" bind:value={next} /></label>

<style>
  label {
    display: grid;
    gap: 0.4rem;
  }
  textarea,
  input {
    color: var(--theme-caption-color);
    background: var(--theme-button-default);
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.35rem;
    padding: 0.4rem;
  }
</style>
