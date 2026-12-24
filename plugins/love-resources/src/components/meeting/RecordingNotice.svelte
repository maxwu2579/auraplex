<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import love from '@hcengineering/love'
  import { Label } from '@hcengineering/ui'
  import { lkSessionConnected } from '../../liveKitClient'
  import { isRecording } from '../../utils'
</script>

{#if $lkSessionConnected && $isRecording}
  <div class="recording-notice" role="status">
    <span aria-hidden="true"></span><Label label={love.string.RecordingInProgress} />
  </div>
{/if}

<style>
  .recording-notice {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 0.55rem;
    width: 100%;
    padding: 0.4rem 0.75rem;
    background: var(--theme-surface);
    border-bottom: 1px solid var(--theme-danger);
    color: var(--theme-danger);
    font-weight: 600;
  }
  span {
    width: 0.65rem;
    height: 0.65rem;
    border-radius: 50%;
    background: currentColor;
  }
</style>
