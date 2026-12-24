<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import type { WhatsappMessageDisplay } from '@hcengineering/whatsapp'
  import { languageStore } from '@hcengineering/ui'

  export let message: WhatsappMessageDisplay
  export let show: 'quote' | 'badges'
</script>

{#if !message.revoked}
  {#if show === 'quote' && message.quote}
    <blockquote>
      <span>{$languageStore === 'zh' ? '引用消息' : 'Quoted message'}</span>
      {message.quote}
    </blockquote>
  {:else if show === 'badges' && (message.reaction || message.starred)}
    <div class="badges">
      {#if message.reaction}<span class="work-surface-tag">{message.reaction}</span>{/if}
      {#if message.starred}<span
          class="work-surface-tag"
          title={$languageStore === 'zh' ? '已加星标' : 'Starred'}
          aria-label={$languageStore === 'zh' ? '已加星标' : 'Starred'}>★</span
        >{/if}
    </div>
  {/if}
{/if}

<style>
  blockquote {
    display: grid;
    gap: 0.18rem;
    margin: 0 0 0.4rem;
    padding: 0.4rem 0.55rem;
    border-inline-start: 0.2rem solid var(--theme-accent);
    border-radius: 0.3rem;
    background: var(--theme-column-background);
    color: var(--theme-text);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  blockquote span {
    color: var(--theme-muted);
    font-size: var(--theme-section-size);
    font-weight: 600;
  }
  .badges {
    display: flex;
    justify-content: flex-end;
    gap: 0.25rem;
  }
</style>
