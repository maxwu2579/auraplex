<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { createEventDispatcher, onDestroy, onMount } from 'svelte'
  import type { Photo } from '@hcengineering/attachment'
  import { getClient } from '@hcengineering/presentation'
  import { compressAll, compressStoredPhoto, findBigPhotos, type CompressTotals } from '../compressPhotos'
  import { t } from '../trStore'
  import MaterialsDialog from './MaterialsDialog.svelte'

  const dispatch = createEventDispatcher()
  const client = getClient()
  let files: Photo[][] | undefined
  let totals: CompressTotals | undefined
  let running = false
  let stop = false
  let error = ''

  const megabytes = (bytes: number): string => (bytes / 1024 / 1024).toFixed(1) + ' MB'
  const words = (text: string, values: Record<string, string | number>): string =>
    Object.entries(values).reduce((result, [key, value]) => result.replace(`{${key}}`, String(value)), text)

  async function look (): Promise<void> {
    error = ''
    try {
      files = await findBigPhotos(client)
    } catch {
      error = '图片读取失败，请重试'
    }
  }

  async function start (): Promise<void> {
    if (files === undefined || running) return
    running = true
    stop = false
    totals = undefined
    try {
      totals = await compressAll(
        files,
        async (photos) => await compressStoredPhoto(client, photos),
        (it) => {
          totals = it
        },
        () => stop
      )
    } finally {
      running = false
      await look()
    }
  }

  onMount(() => {
    void look()
  })
  onDestroy(() => {
    stop = true
  })
</script>

<MaterialsDialog title={$t('压缩旧图片')} busy={running} on:close={() => dispatch('close')}>
  <p>{$t('把以前上传的物料图片缩到大约 20 KB，打开会快很多。原图会另外留一份，报价单里的图片不受影响。')}</p>
  {#if error !== ''}<p class="error" role="alert">{$t(error)}</p>{/if}
  {#if running && files !== undefined}
    <progress max={files.length} value={totals?.done ?? 0}></progress>
    <p>{words($t('已处理 {done} / {all} 张，请不要关闭这一页'), { done: totals?.done ?? 0, all: files.length })}</p>
  {:else if files === undefined}
    {#if error === ''}<p>{$t('加载中')}</p>{/if}
  {:else if files.length === 0}
    <p>{$t('没有需要压缩的图片')}</p>
  {:else}
    <p>
      {words($t('还有 {count} 张大图，共 {size}'), {
        count: files.length,
        size: megabytes(files.reduce((sum, it) => sum + it[0].size, 0))
      })}
    </p>
  {/if}
  {#if totals !== undefined && !running}
    <p class="result" role="status">
      {words($t('缩小了 {count} 张：{before} 变成 {after}'), {
        count: totals.smaller,
        before: megabytes(totals.before),
        after: megabytes(totals.after)
      })}
    </p>
    {#if totals.kept > 0}<p>{words($t('{count} 张不能再缩小，保持原样'), { count: totals.kept })}</p>{/if}
    {#if totals.failed > 0}<p class="error">
        {words($t('{count} 张没有成功，可以再按一次'), { count: totals.failed })}
      </p>{/if}
  {/if}
  <div class="actions">
    {#if running}
      <button
        class="material-button"
        disabled={stop}
        on:click={() => {
          stop = true
        }}>{$t(stop ? '正在停止' : '停止')}</button
      >
    {:else}
      <button class="material-button" on:click={() => dispatch('close')}>{$t('关闭')}</button>
      {#if files !== undefined && files.length > 0}
        <button class="material-button material-primary" on:click={start}>{$t('开始压缩')}</button>
      {/if}
    {/if}
  </div>
</MaterialsDialog>

<style>
  progress {
    width: 100%;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1rem;
  }
  .error {
    color: var(--theme-error-color);
  }
</style>
