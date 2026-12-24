<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { languageStore } from '@hcengineering/ui'
  import { createEventDispatcher } from 'svelte'
  import { ConnectionError, request } from '../api'

  export let engine: string
  const dispatch = createEventDispatcher<{ joined: string | undefined }>()
  let open = false
  let busy = false
  let unavailable = false
  let link = ''
  let preview: { name?: string, size?: number, image?: string, joined?: string } | undefined
  let status = ''
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: disabled = unavailable || !['MOCK', 'WEBJS', 'WPP', 'NOWEB', 'GOWS'].includes(engine)

  async function run (joining: boolean): Promise<void> {
    if (busy || disabled) return
    busy = true
    status = ''
    try {
      const result = (
        await request<{ invite: NonNullable<typeof preview> }>('workspace-feature', 'POST', {
          op: joining ? 'joinInvite' : 'inviteInfo',
          link
        })
      ).invite
      if (joining) {
        dispatch('joined', result.joined)
        preview = undefined
        link = ''
        open = false
      } else preview = result
    } catch (err) {
      if (err instanceof ConnectionError && err.code === 'Unsupported') unavailable = true
      else if (err instanceof ConnectionError && err.code === 'TooFast') {
        status = L(
          '每分钟最多三次，请稍后再试。',
          'Try again in a minute. Each number allows three requests per minute.'
        )
      } else status = L('无法完成，请检查邀请链接或重新预览。', 'Check the invitation link or preview it again.')
    } finally {
      busy = false
    }
  }
</script>

<button
  type="button"
  class="work-surface-button"
  aria-expanded={open}
  {disabled}
  title={disabled ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service') : undefined}
  on:click={() => {
    open = !open
  }}>{L('用链接进群', 'Join a group by link')}</button
>
{#if open}
  <section class="work-surface-card invite">
    <form on:submit|preventDefault={() => run(false)}>
      <label
        >{L('WhatsApp 邀请链接', 'WhatsApp invitation link')}
        <input
          class="waha-field"
          type="url"
          value={link}
          maxlength="150"
          required
          on:input={(event) => {
            link = event.currentTarget.value
            preview = undefined
          }}
          disabled={busy}
        />
      </label>
      <button type="submit" class="work-surface-button" disabled={busy || disabled}>{L('预览', 'Preview')}</button>
    </form>
    {#if preview}
      <div class="details">
        {#if preview.image}<img alt="" src={preview.image} />{/if}
        <div>
          <strong>{preview.name || L('WhatsApp 群', 'WhatsApp group')}</strong>
          {#if preview.size !== undefined}<p>{L('人数', 'Members')} · {preview.size}</p>{/if}
        </div>
        <button
          class="work-surface-button work-surface-primary"
          type="button"
          disabled={busy || disabled}
          on:click={() => run(true)}>{L('加入', 'Join')}</button
        >
      </div>
    {/if}
    {#if disabled}<p role="status">{L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')}</p>{/if}
    {#if status}<p role="alert">{status}</p>{/if}
  </section>
{/if}

<style>
  .invite {
    margin-block: 0.4rem;
    padding: var(--theme-card-padding);
  }
  form,
  .details {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.5rem;
  }
  label {
    display: grid;
    flex: 1 1 14rem;
    min-width: 0;
    gap: 0.3rem;
  }
  .details {
    align-items: center;
    margin-top: 0.6rem;
  }
  .details img {
    width: 2.5rem;
    height: 2.5rem;
    object-fit: cover;
    border-radius: 50%;
  }
  .details button {
    margin-inline-start: auto;
  }
</style>
