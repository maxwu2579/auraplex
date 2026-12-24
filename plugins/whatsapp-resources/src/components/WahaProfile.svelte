<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { languageStore } from '@hcengineering/ui'
  import { onMount } from 'svelte'
  import { ConnectionError, request } from '../api'

  let profile: { name?: string, about?: string, image?: string, hasTemplate?: boolean } | undefined
  let busy = false
  let unsupported = false
  let failed = false
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  async function run (apply = false): Promise<void> {
    if (busy || unsupported) return
    busy = true
    failed = false
    try {
      if (apply) await request('workspace-feature', 'POST', { op: 'applyProfile' })
      profile = (
        await request<{ profile: NonNullable<typeof profile> }>('workspace-feature', 'POST', { op: 'profile' })
      ).profile
    } catch (err) {
      if (err instanceof ConnectionError && err.code === 'Unsupported') unsupported = true
      else failed = true
    } finally {
      busy = false
    }
  }
  onMount(() => {
    void run()
  })
</script>

<section class="work-surface-card profile">
  <h3>{L('我的 WhatsApp 资料', 'My WhatsApp profile')}</h3>
  {#if profile?.image}<img src={profile.image} alt="" />{/if}
  {#if profile?.name}<p><strong>{profile.name}</strong></p>{/if}
  {#if profile?.about}<p>{profile.about}</p>{/if}
  <button
    class="work-surface-button"
    type="button"
    disabled={busy || unsupported || profile?.hasTemplate !== true}
    title={unsupported ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service') : undefined}
    on:click={() => run(true)}>{L('套用公司资料', 'Apply company profile')}</button
  >
  {#if unsupported}<p role="status">{L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')}</p>{/if}
  {#if failed}<p role="alert">{L('暂时无法更新 WhatsApp 资料', 'Could not update the WhatsApp profile')}</p>{/if}
</section>

<style>
  .profile {
    padding: var(--theme-card-padding);
    margin-block: 0.5rem;
  }
  img {
    width: 3rem;
    height: 3rem;
    border-radius: 50%;
    object-fit: cover;
  }
  [role='alert'] {
    color: var(--theme-danger);
  }
</style>
