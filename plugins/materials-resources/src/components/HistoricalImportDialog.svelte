<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { createEventDispatcher } from 'svelte'
  import { getClient } from '@hcengineering/presentation'
  import { type OperationDomain } from '@hcengineering/core'
  import materials, { normalizeCode } from '@hcengineering/materials'
  import { historicalFiles, readHistoricalWorkbook } from '../historicalWorkbook'
  import { t } from '../trStore'
  import MaterialsDialog from './MaterialsDialog.svelte'

  const dispatch = createEventDispatcher()
  const client = getClient()
  let files: File[] = []
  let accepted: number[] = []
  let issues: Array<{ path: string, message: string }> = []
  let missing: Array<{ path: string, code: string, count: number }> = []
  let rows = 0
  let linked = 0
  let fileNumber = 0
  let imported = 0
  let skipped = 0
  let mode: 'preview' | 'import' | undefined
  let error = ''
  let complete = false
  function chooseDirectory (input: HTMLInputElement): void {
    input.setAttribute('webkitdirectory', '')
  }
  const path = (file: File): string => file.webkitRelativePath || file.name
  const read = async (file: File): Promise<ReturnType<typeof readHistoricalWorkbook>> =>
    readHistoricalWorkbook(new Uint8Array(await file.arrayBuffer()))

  async function preview (chosen: FileList | null): Promise<void> {
    if (chosen === null || mode !== undefined) return
    files = historicalFiles(Array.from(chosen))
    accepted = []
    issues = []
    missing = []
    rows = linked = imported = skipped = fileNumber = 0
    complete = false
    error = ''
    if (files.length === 0) return
    mode = 'preview'
    try {
      const codes = new Set(
        (
          await client.findAll(
            materials.class.Material,
            {},
            {
              projection: { normalizedCode: 1 }
            }
          )
        ).map((item) => item.normalizedCode)
      )
      const valid: number[] = []
      const failures: typeof issues = []
      const unmatched: typeof missing = []
      for (const [index, file] of files.entries()) {
        fileNumber = index + 1
        try {
          const parsed = await read(file)
          rows += parsed.rows.length
          if (codes.has(normalizeCode(parsed.code))) linked += parsed.rows.length
          else unmatched.push({ path: path(file), code: parsed.code, count: parsed.rows.length })
          if (parsed.rows.length > 0) valid.push(index)
          if (parsed.invalidRows.length > 0) {
            failures.push({ path: path(file), message: $t('跳过无效行') + ' ' + parsed.invalidRows.join(', ') })
          }
        } catch (err) {
          failures.push({
            path: path(file),
            message: err instanceof Error ? $t(err.message) : $t('Excel 文件格式有误')
          })
        }
      }
      accepted = valid
      issues = failures
      missing = unmatched
    } catch {
      error = '无法读取物料目录，请重试'
    } finally {
      mode = undefined
    }
  }

  async function commit (): Promise<void> {
    if (mode !== undefined || accepted.length === 0 || complete) return
    mode = 'import'
    imported = skipped = fileNumber = 0
    error = ''
    try {
      const valid = new Set(accepted)
      for (const [index, file] of files.entries()) {
        fileNumber = index + 1
        if (!valid.has(index)) continue
        const { rows } = await read(file)
        for (let offset = 0; offset < rows.length; offset += 50) {
          const { value } = await client.domainRequest<{ imported?: number, skipped?: number, error?: string }>(
            'materials-history-import' as OperationDomain,
            { rows: rows.slice(offset, offset + 50) }
          )
          if (value.error !== undefined) throw new Error(path(file))
          imported += value.imported ?? 0
          skipped += value.skipped ?? 0
        }
      }
      complete = true
    } catch {
      error = '导入中断，可重新选择同一文件夹继续'
    } finally {
      mode = undefined
    }
  }
</script>

<MaterialsDialog title={$t('导入历史采购记录')} busy={mode !== undefined} on:close={() => dispatch('close')}>
  <input
    type="file"
    use:chooseDirectory
    multiple
    disabled={mode !== undefined}
    aria-label={$t('选择 Excel 文件夹')}
    on:change={(event) => {
      void preview(event.currentTarget.files)
      event.currentTarget.value = ''
    }}
  />
  <p>{$t('原始 Excel 留在浏览器，只保存解析出的采购记录。')}</p>
  {#if mode === 'preview'}<p role="status">
      {$t('正在读取第 {current} / {total} 个文件')
        .replace('{current}', String(fileNumber))
        .replace('{total}', String(files.length))}
    </p>{/if}
  {#if files.length > 0 && mode !== 'preview'}
    <p>
      {$t('已读 {files} 个文件，{rows} 笔记录，匹配 {linked} 笔，未匹配 {missing} 笔')
        .replace('{files}', String(files.length))
        .replace('{rows}', String(rows))
        .replace('{linked}', String(linked))
        .replace('{missing}', String(rows - linked))}
    </p>
    {#if missing.length > 0}
      <details>
        <summary>{$t('没有匹配物料的文件')} ({missing.length})</summary>
        <ul>
          {#each missing as item}<li>{item.path} · {item.code} · {item.count}</li>{/each}
        </ul>
      </details>
    {/if}
    {#if issues.length > 0}
      <details>
        <summary>{$t('格式错误或有无效行的文件')} ({issues.length})</summary>
        <ul>
          {#each issues as item}<li>{item.path} · {item.message}</li>{/each}
        </ul>
      </details>
    {/if}
  {/if}
  {#if mode === 'import' || complete || (error !== '' && fileNumber > 0)}
    <p role="status">
      {$t('第 {current} / {total} 个文件，已导入 {count} 笔')
        .replace('{current}', String(fileNumber))
        .replace('{total}', String(files.length))
        .replace('{count}', String(imported))}
      · {$t('跳过重复记录')}
      {skipped}
    </p>
  {/if}
  {#if error}<p class="error" role="alert">
      {$t(error)}{mode === undefined && fileNumber > 0 ? ' · ' + path(files[fileNumber - 1]) : ''}
    </p>{/if}
  <button
    class="material-button material-primary"
    disabled={mode !== undefined || complete || accepted.length === 0}
    on:click={commit}>{$t('确认导入历史采购')}</button
  >
</MaterialsDialog>

<style>
  ul {
    max-height: 10rem;
    overflow: auto;
    overflow-wrap: anywhere;
  }
  details {
    margin: 0.5rem 0;
  }
  .error {
    color: var(--theme-error-color);
  }
</style>
