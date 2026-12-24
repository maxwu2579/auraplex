<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { getCurrentResolvedLocation, Icon, Label, navigate } from '@hcengineering/ui'
  import setting from '../plugin'
  import { requests } from '../joinRequests'

  function open (): void {
    navigate({ path: [...getCurrentResolvedLocation().path.slice(0, 2), 'setting', 'setting', 'owners'] })
  }
</script>

{#if $requests.rows.length}
  <button on:click={open}>
    <Icon icon={setting.icon.Setting} size="medium" />
    <span class="name"><Label label={setting.string.JoinHeader} /></span>
    <span class="count">{$requests.rows.length}</span>
  </button>
{/if}

<style>
  button {
    position: relative;
    display: grid;
    place-items: center;
    width: 2.5rem;
    height: 2.5rem;
    flex-shrink: 0;
    cursor: pointer;
    border: 0;
    border-radius: 0.5rem;
    background: transparent;
    color: var(--theme-content-color);
  }
  button:hover {
    background: var(--theme-button-hovered);
  }
  .name {
    position: absolute;
    clip-path: inset(50%);
  }
  .count {
    position: absolute;
    top: 0;
    right: 0;
    border-radius: 1rem;
    padding: 0.1rem 0.35rem;
    color: var(--theme-on-accent);
    background: var(--theme-accent);
    font-size: 0.75rem;
    font-weight: 700;
  }
</style>
