<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { languageStore, Notification as PlatformNotification, NotificationToast } from '@hcengineering/ui'
  import { askPopups } from '../utils'

  export let notification: PlatformNotification
  export let onRemove: () => void
  $: zh = $languageStore === 'zh'

  async function allow (): Promise<void> {
    await askPopups()
    onRemove()
  }
</script>

<NotificationToast title={notification.title} severity={notification.severity} onClose={onRemove}>
  <svelte:fragment slot="content">{notification.subTitle}</svelte:fragment>
  <svelte:fragment slot="buttons">
    <button type="button" class="main" on:click={allow}>{zh ? '打开提醒' : 'Turn on'}</button>
    <button type="button" on:click={onRemove}>{zh ? '不用' : 'Not now'}</button>
  </svelte:fragment>
</NotificationToast>

<style>
  button {
    min-height: 2.1rem;
    padding: 0.25rem 0.8rem;
    border: 1px solid var(--theme-line);
    border-radius: 0.4rem;
    background: var(--theme-surface);
    color: var(--theme-heading);
    cursor: pointer;
  }
  .main {
    background: var(--theme-accent);
    border-color: var(--theme-accent);
    color: #fff;
  }
</style>
