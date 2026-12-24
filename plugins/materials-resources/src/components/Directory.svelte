<!--
//
// Copyright © 2026 Auraplex
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
//
// See the License for the specific language governing permissions and
// limitations under the License.
//

-->
<script lang="ts">
  import { chinese, t } from '../trStore'
  import attachment, { type Photo } from '@hcengineering/attachment'
  import core, { generateId, isOwnerOrMaintainer, type Ref } from '@hcengineering/core'
  import { type IntlString } from '@hcengineering/platform'
  import {
    compressPicture,
    createQuery,
    departmentModuleLevel,
    getBlobRef,
    getClient,
    referencePicture,
    uploadFile
  } from '@hcengineering/presentation'
  import { Label, WorkMenu, languageStore } from '@hcengineering/ui'
  import materials, {
    formatQuantity,
    isLowStock,
    normalizeCode,
    type Material,
    type MovementKind
  } from '@hcengineering/materials'
  import ImportDialog from './ImportDialog.svelte'
  import HistoryDialog from './HistoryDialog.svelte'
  import PurchaseTrendDialog from './PurchaseTrendDialog.svelte'
  import ReferencePriceDialog from './ReferencePriceDialog.svelte'
  import ReferencePriceHistory from './ReferencePriceHistory.svelte'
  import { materialManagers } from '../materialManagers'
  import PhotoDialog from './PhotoDialog.svelte'
  import StockDialog from './StockDialog.svelte'
  import CompressPhotosDialog from './CompressPhotosDialog.svelte'
  import LowStockSettingsDialog from './LowStockSettingsDialog.svelte'
  import { createWorkbook, datedFilename, downloadWorkbook, formatDateTime } from '../xlsx'
  import { recordExport } from '../audit'
  import { bomProductCounts, deleteMaterials, type DeletionResult } from '../materialDeletion'

  type Draft = Pick<
  Material,
  'code' | 'name' | 'model' | 'brand' | 'category' | 'group' | 'rack' | 'level' | 'unit' | 'notes'
  >
  function emptyDraft (): Draft {
    return {
      code: '',
      name: '',
      model: '',
      brand: '',
      category: '',
      group: '',
      rack: '',
      level: '',
      unit: '',
      notes: ''
    }
  }
  const client = getClient()
  const query = createQuery()
  const photoQuery = createQuery()
  const movementQuery = createQuery()
  const managers = materialManagers()
  $: mayDelete = $managers.supervisor && $departmentModuleLevel('materials') === 'edit'
  $: canDeleteWithActivity = mayDelete && $managers.administrator
  let activity = new Set<Ref<Material>>()
  let activityLoaded = false
  $: if (mayDelete && !canDeleteWithActivity) {
    movementQuery.query(
      materials.class.StockMovement,
      { kind: { $ne: 'opening' } },
      (docs) => {
        activity = new Set(docs.map((row) => row.attachedTo))
        activityLoaded = true
      },
      { projection: { attachedTo: 1 } }
    )
  } else {
    movementQuery.unsubscribe()
    activityLoaded = false
  }
  let priceTargets: Material[] | undefined
  $: liveSelected = selected === undefined ? undefined : (all.find((item) => item._id === selected?._id) ?? selected)

  let checked = new Set<Ref<Material>>()
  let selectedRows: Material[] = []
  let allChecked = false
  let selectAll: HTMLInputElement | undefined
  let preparingDeletion = false
  let deleting = false
  let deletionLoadFailed = false
  let deletion:
  { items: Material[], realCounts: Map<Ref<Material>, number>, references: Map<string, number> } | undefined
  let blocked = new Set<Ref<Material>>()
  let deletionResult: DeletionResult<Material> | undefined
  let deletedCount = 0
  let deletable: Material[] = []
  let skipped: Material[] = []
  $: selectedRows = filtered.filter((item) => checked.has(item._id))
  $: allChecked = filtered.length > 0 && selectedRows.length === filtered.length
  $: if (selectAll !== undefined) selectAll.indeterminate = selectedRows.length > 0 && !allChecked
  $: blocked = canDeleteWithActivity ? new Set() : new Set(deletion?.realCounts.keys())
  $: deletable = deletion?.items.filter((item) => !blocked.has(item._id)) ?? []
  $: skipped = deletionResult?.skipped ?? deletion?.items.filter((item) => blocked.has(item._id)) ?? []

  function setChecked (items: Material[], value: boolean): void {
    const next = new Set(checked)
    for (const item of items) {
      if (value) next.add(item._id)
      else next.delete(item._id)
    }
    checked = next
  }

  async function prepareDeletion (items: Material[]): Promise<void> {
    if (!mayDelete || preparingDeletion || deletion !== undefined || items.length === 0) return
    preparingDeletion = true
    deletionLoadFailed = false
    try {
      const [movements, lines] = await Promise.all([
        client.findAll(
          materials.class.StockMovement,
          {
            attachedTo: { $in: items.map((item) => item._id) },
            kind: { $ne: 'opening' }
          },
          {
            projection: { attachedTo: 1 }
          }
        ),
        client.findAll(
          materials.class.BomLine,
          { code: { $in: [...new Set(items.map((item) => normalizeCode(item.code)))] } },
          {
            projection: { attachedTo: 1, code: 1, codeProblem: 1 }
          }
        )
      ])
      const realCounts = new Map<Ref<Material>, number>()
      for (const { attachedTo } of movements) realCounts.set(attachedTo, (realCounts.get(attachedTo) ?? 0) + 1)
      deletedCount = 0
      deletionResult = undefined
      deletion = { items, realCounts, references: bomProductCounts(lines) }
    } catch {
      deletionLoadFailed = true
    } finally {
      preparingDeletion = false
    }
  }

  async function confirmDeletion (): Promise<void> {
    const plan = deletion
    if (plan === undefined || !mayDelete || deleting || deletionResult !== undefined || deletable.length === 0) return
    deleting = true
    try {
      const skippedAtConfirmation = blocked
      deletionResult = await deleteMaterials(
        plan.items,
        (item) => skippedAtConfirmation.has(item._id),
        async (item) => {
          const ops = client.apply('materials-stock')
          ops.match(materials.class.Material, { _id: item._id, code: item.code, modifiedOn: item.modifiedOn })
          // The server checks current activity and writes the audit and child deletions together.
          await ops.remove(item)
          if (!(await ops.commit()).result) throw new Error('Material changed')
          setChecked([item], false)
          deletedCount++
        }
      )
      if (deletionResult.failed === undefined) setChecked(deletionResult.skipped, false)
    } finally {
      deleting = false
    }
  }
  let all: Material[] = []
  let photos: Photo[] = []
  let search = ''
  let category = ''
  let rack = ''
  // '' = all, 'missed' = not saved by the latest stock Excel import (or never imported)
  let importFilter: '' | 'missed' = ''
  let latestImport: number | undefined
  let importing = false
  let editingRecipients = false
  let compressing = false
  let editing = false
  let selected: Material | undefined
  let draft: Draft = emptyDraft()
  let minimum = ''
  // Fields shown in the editor, as they were when it opened. Photos and stock changes do not count as edits.
  let original = ''
  function editableFields (material: Material): string {
    const keys = ['code', 'name', 'model', 'brand', 'category', 'group', 'rack', 'level', 'unit', 'notes'] as const
    return JSON.stringify([...keys.map((key) => material[key] ?? ''), material.minimumStock ?? null])
  }
  let error: IntlString | undefined
  let busy = false
  let uploading = false
  let fileInput: HTMLInputElement
  let nameFilter = ''
  let categories: string[] = []
  let racks: string[] = []
  let filtered: Material[] = []
  type SortKey = 'code' | 'name' | 'category' | 'rack' | 'stock' | 'modifiedOn'
  let sortKey: SortKey = 'code'
  let ascending = true
  let stockTarget: { material: Material, kind: Exclude<MovementKind, 'opening'> } | undefined
  let historyTarget: Material | undefined
  let trendTarget: Material | undefined
  let photoTarget: Material | undefined

  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  function sorted (list: Material[], key: SortKey, up: boolean): Material[] {
    const compare = (a: Material, b: Material): number => {
      let result: number
      if (key === 'stock') result = a.stock - b.stock
      else if (key === 'modifiedOn') result = a.modifiedOn - b.modifiedOn
      else if (key === 'rack') {
        result = collator.compare(a.rack ?? '', b.rack ?? '')
        if (result === 0) result = collator.compare(a.level ?? '', b.level ?? '')
      } else result = collator.compare(a[key] ?? '', b[key] ?? '')
      if (result === 0) result = collator.compare(a.code, b.code)
      return up ? result : -result
    }
    return list.sort(compare)
  }
  function sortBy (key: SortKey): void {
    if (sortKey === key) ascending = !ascending
    else {
      sortKey = key
      // Newest first when sorting by update time.
      ascending = key !== 'modifiedOn'
    }
  }
  $: timeFormat = new Intl.DateTimeFormat($languageStore || undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
  $: formatTime = (value: number): string => timeFormat.format(new Date(value))
  function arrow (key: SortKey, current: SortKey, up: boolean): string {
    return key === current ? (up ? ' ▲' : ' ▼') : ''
  }

  query.query(materials.class.Material, {}, (result) => {
    all = result
  })
  $: categories = Array.from(new Set(all.map((item) => item.category).filter(Boolean))).sort()
  $: racks = Array.from(new Set(all.map((item) => item.rack).filter(Boolean))).sort()
  $: nameFilter = search.normalize('NFKC').trim().toLocaleLowerCase()
  $: latestImport = all.reduce<number | undefined>(
    (latest, item) =>
      item.lastImportedOn !== undefined && (latest === undefined || item.lastImportedOn > latest)
        ? item.lastImportedOn
        : latest,
    undefined
  )
  $: filtered = sorted(
    all.filter((item) => {
      const text = [item.code, item.name, item.model, item.brand, item.category, item.group, item.rack, item.level]
        .join(' ')
        .normalize('NFKC')
        .toLocaleLowerCase()
      return (
        (nameFilter === '' || text.includes(nameFilter)) &&
        (category === '' || item.category === category) &&
        (rack === '' || item.rack === rack) &&
        (importFilter === '' || item.lastImportedOn !== latestImport)
      )
    }),
    sortKey,
    ascending
  )

  /** Exports the materials currently shown (search and filters applied), low stock rows in red. */
  function exportList (): void {
    const rows = filtered.map((m) => [
      m.code,
      m.name,
      m.model,
      m.brand,
      m.category,
      m.group,
      m.rack,
      m.level,
      m.stock,
      m.minimumStock ?? undefined,
      m.unit,
      isLowStock(m) ? $t('是') : '',
      formatDateTime(m.lastMovementOn),
      formatDateTime(m.modifiedOn),
      formatDateTime(m.lastImportedOn),
      m.notes
    ])
    downloadWorkbook(
      createWorkbook([
        {
          name: $t('物料库存'),
          rows: [
            [
              $t('编号'),
              $t('名称'),
              $t('型号'),
              $t('品牌'),
              $t('类别'),
              $t('组别'),
              $t('货架'),
              $t('层'),
              $t('当前库存'),
              $t('最低库存'),
              $t('单位'),
              $t('低于最低库存'),
              $t('最后变动时间'),
              $t('更新时间'),
              $t('上次导入时间'),
              $t('备注')
            ],
            ...rows
          ],
          styles: [undefined, ...filtered.map((m) => (isLowStock(m) ? 'red' : undefined))]
        }
      ]),
      datedFilename($t('物料库存'), '', new Date())
    )
    void recordExport($chinese ? `导出物料库存 Excel（${rows.length} 条）` : `Export stock Excel (${rows.length})`)
  }

  function edit (material?: Material): void {
    selected = material
    draft =
      material === undefined
        ? emptyDraft()
        : {
            code: material.code,
            name: material.name,
            model: material.model ?? '',
            brand: material.brand ?? '',
            category: material.category ?? '',
            group: material.group ?? '',
            rack: material.rack ?? '',
            level: material.level ?? '',
            unit: material.unit ?? '',
            notes: material.notes ?? ''
          }
    minimum = material?.minimumStock === undefined ? '' : String(material.minimumStock)
    original = material === undefined ? '' : editableFields(material)
    error = undefined
    editing = true
    photos = []
    if (material !== undefined) {
      photoQuery.query(attachment.class.Photo, { attachedTo: material._id }, (result) => {
        photos = result
      })
    }
  }
  function close (): void {
    editing = false
    selected = undefined
    photos = []
    error = undefined
    photoQuery.unsubscribe()
  }

  async function save (): Promise<void> {
    if (busy) return
    const code = draft.code.trim()
    const normalizedCode = normalizeCode(code)
    if (normalizedCode === '' || draft.name.trim() === '') {
      error = materials.string.Required
      return
    }
    const minimumStock = minimum.trim() === '' ? undefined : Number(minimum)
    if (minimumStock !== undefined && (!Number.isFinite(minimumStock) || minimumStock < 0)) {
      error = materials.string.InvalidMinimum
      return
    }
    busy = true
    error = undefined
    try {
      const current = selected
      const id = current?._id ?? generateId<Material>()
      const ops = client.apply('materials-code')
      ops.notMatch(materials.class.Material, { normalizedCode, ...(current === undefined ? {} : { _id: { $ne: id } }) })
      if (current === undefined) {
        await ops.createDoc(
          materials.class.Material,
          core.space.Workspace,
          {
            ...draft,
            code,
            normalizedCode,
            name: draft.name.trim(),
            stock: 0,
            photos: 0,
            ...(minimumStock === undefined ? {} : { minimumStock })
          },
          id
        )
      } else {
        // Only a change to the edited fields by someone else is a conflict.
        const latest = await client.findOne(materials.class.Material, { _id: id })
        if (latest === undefined || editableFields(latest) !== original) {
          error = materials.string.Conflict
          return
        }
        ops.match(materials.class.Material, { _id: id, modifiedOn: latest.modifiedOn })
        await ops.update(latest, {
          ...draft,
          code,
          normalizedCode,
          name: draft.name.trim(),
          ...(minimumStock === undefined ? { $unset: { minimumStock: true } } : { minimumStock })
        })
      }
      if (!(await ops.commit()).result) {
        const existing = await client.findOne(materials.class.Material, { normalizedCode })
        error =
          existing !== undefined && existing._id !== id
            ? materials.string.Duplicate
            : current !== undefined
              ? materials.string.Conflict
              : materials.string.Duplicate
        return
      }
      close()
    } catch {
      error = materials.string.SaveFailed
    } finally {
      busy = false
    }
  }

  async function removePhoto (photo: Photo): Promise<void> {
    const item = selected
    if (item === undefined || uploading) return
    uploading = true
    error = undefined
    try {
      await client.removeCollection(photo._class, photo.space, photo._id, item._id, item._class, 'photos')
      const updated = await client.findOne(materials.class.Material, { _id: item._id })
      if (updated !== undefined && selected?._id === item._id) selected = updated
    } catch {
      error = materials.string.PhotoFailed
    } finally {
      uploading = false
    }
  }

  async function addPhoto (): Promise<void> {
    const picked = fileInput.files?.item(0)
    const item = selected
    fileInput.value = ''
    if (picked === undefined || picked === null || item === undefined) return
    if (!picked.type.startsWith('image/')) {
      error = materials.string.SelectImage
      return
    }
    uploading = true
    error = undefined
    try {
      const file = await compressPicture(picked, referencePicture)
      const { uuid, metadata } = await uploadFile(file)
      const ops = client.apply('materials-stock')
      ops.match(materials.class.Material, { _id: item._id })
      await ops.addCollection(attachment.class.Photo, item.space, item._id, item._class, 'photos', {
        name: file.name,
        file: uuid,
        type: file.type,
        size: file.size,
        lastModified: file.lastModified,
        metadata
      })
      if (!(await ops.commit()).result) throw new Error('Photo not saved')
      const updated = await client.findOne(materials.class.Material, { _id: item._id })
      if (updated !== undefined && selected?._id === item._id) selected = updated
    } catch {
      error = materials.string.PhotoFailed
    } finally {
      uploading = false
    }
  }
</script>

<div class="directory work-page">
  <header>
    <h1><Label label={materials.string.Directory} /></h1>
    <div class="header-actions">
      <WorkMenu label={$t('导入/导出')} let:close>
        {#if isOwnerOrMaintainer()}
          <button
            on:click={() => {
              close()
              importing = true
            }}><Label label={materials.string.PageImportExcel} /></button
          >
        {/if}
        <button
          disabled={filtered.length === 0}
          on:click={() => {
            close()
            exportList()
          }}><Label label={materials.string.PageExportExcel} /></button
        >
      </WorkMenu>
      {#if isOwnerOrMaintainer()}
        <WorkMenu label={$t('管理')} let:close>
          <button
            on:click={() => {
              close()
              editingRecipients = true
            }}><Label label={materials.string.PageRecipients} /></button
          >
          <button
            on:click={() => {
              close()
              compressing = true
            }}>{$t('压缩旧图片')}</button
          >
        </WorkMenu>
      {/if}
      <button
        class="primary"
        on:click={() => {
          edit()
        }}><Label label={materials.string.Create} /></button
      >
    </div>
  </header>
  <div class="filters work-controls">
    <label><span><Label label={materials.string.Search} /></span><input bind:value={search} /></label>
    <label
      ><span><Label label={materials.string.Category} /></span><select bind:value={category}>
        <option value=""><Label label={materials.string.AllCategories} /></option>
        {#each categories as value}<option {value}>{value}</option>{/each}
      </select></label
    >
    <label
      ><span><Label label={materials.string.Rack} /></span><select bind:value={rack}>
        <option value=""><Label label={materials.string.AllRacks} /></option>
        {#each racks as value}<option {value}>{value}</option>{/each}
      </select></label
    >
    {#if latestImport !== undefined}
      <label
        ><span>{$t('导入情况')}</span><select bind:value={importFilter}>
          <option value=""><Label label={materials.string.PageAll} /></option>
          <option value="missed"><Label label={materials.string.PageMissedImport} /></option>
        </select></label
      >
      <small class="import-time">{$t('最近导入 {time}').replace('{time}', formatTime(latestImport))}</small>
    {/if}
  </div>
  {#if mayDelete && selectedRows.length > 0}
    <div class="selection-bar">
      <strong>{$t('已选 {count} 项').replace('{count}', String(selectedRows.length))}</strong>
      <button on:click={() => (priceTargets = selectedRows)}>{$t('设定默认价格')}</button>
      <button class="danger-text" disabled={preparingDeletion} on:click={() => prepareDeletion(selectedRows)}>
        {$t('删除所选')}
      </button>
    </div>
  {/if}
  {#if deletionLoadFailed}<p class="error" role="alert">{$t('无法读取删除检查结果，请重试')}</p>{/if}
  <div class="table-wrap work-panel">
    <table>
      <thead>
        <tr>
          {#if mayDelete}
            <th class="select-all">
              <input
                type="checkbox"
                bind:this={selectAll}
                checked={allChecked}
                disabled={filtered.length === 0}
                aria-label={$t('全选当前筛选结果')}
                title={$t('全选当前筛选结果')}
                on:change={(event) => {
                  setChecked(filtered, event.currentTarget.checked)
                }}
              />
            </th>
          {/if}
          <th
            ><button
              class="sort"
              on:click={() => {
                sortBy('code')
              }}><Label label={materials.string.Code} />{arrow('code', sortKey, ascending)}</button
            ></th
          >
          <th
            ><button
              class="sort"
              on:click={() => {
                sortBy('name')
              }}><Label label={materials.string.Name} />{arrow('name', sortKey, ascending)}</button
            ></th
          >
          <th class="number"
            ><button
              class="sort"
              on:click={() => {
                sortBy('stock')
              }}><Label label={materials.string.Stock} />{arrow('stock', sortKey, ascending)}</button
            ></th
          >
          <th class="number"><Label label={materials.string.MinimumStock} /></th>
          <th><Label label={materials.string.Model} /></th>
          <th
            ><button
              class="sort"
              on:click={() => {
                sortBy('category')
              }}><Label label={materials.string.Category} />{arrow('category', sortKey, ascending)}</button
            ></th
          >
          <th
            ><button
              class="sort"
              on:click={() => {
                sortBy('rack')
              }}><Label label={materials.string.Location} />{arrow('rack', sortKey, ascending)}</button
            ></th
          >
          <th
            ><button
              class="sort"
              on:click={() => {
                sortBy('modifiedOn')
              }}><Label label={materials.string.UpdatedOn} />{arrow('modifiedOn', sortKey, ascending)}</button
            ></th
          >
          <th class="actions-col"><Label label={materials.string.Actions} /></th>
        </tr>
      </thead>
      <tbody>
        {#each filtered as item (item._id)}
          {@const needsAdministrator = !canDeleteWithActivity && activity.has(item._id)}
          <tr>
            {#if mayDelete}
              <td class="selected-cell">
                <input
                  type="checkbox"
                  checked={checked.has(item._id)}
                  aria-label={$t('选择物料 {code}').replace('{code}', () => item.code)}
                  title={needsAdministrator ? $t('有出入库记录，只有管理员可以删除') : undefined}
                  on:change={(event) => {
                    setChecked([item], event.currentTarget.checked)
                  }}
                />
              </td>
            {/if}
            <td class="identity"
              ><button class="text-button" on:click={() => (photoTarget = item)}>{item.code}</button></td
            >
            <td class="identity"
              ><button class="text-button" on:click={() => (photoTarget = item)}>{item.name}</button></td
            >
            <td class="number" class:low={isLowStock(item)}>
              <span class="cell-caption"><Label label={materials.string.Stock} /></span>
              {formatQuantity(item.stock)}
              {#if isLowStock(item)}
                <small
                  >{$t('缺 {count}').replace('{count}', formatQuantity((item.minimumStock ?? 0) - item.stock))}</small
                >
              {/if}
            </td>
            <td class="number">
              <span class="cell-caption"><Label label={materials.string.MinimumStock} /></span>
              {item.minimumStock != null ? formatQuantity(item.minimumStock) : '—'}
            </td>
            <td><span class="cell-caption"><Label label={materials.string.Model} /></span>{item.model}</td>
            <td><span class="cell-caption"><Label label={materials.string.Category} /></span>{item.category}</td>
            <td
              ><span class="cell-caption"><Label label={materials.string.Location} /></span>{[item.rack, item.level]
                .filter((part) => part !== undefined && part !== '')
                .join(' / ')}</td
            >
            <td class="time"
              ><span class="cell-caption"><Label label={materials.string.UpdatedOn} /></span>{formatTime(
                item.modifiedOn
              )}</td
            >
            <td class="actions-col">
              <div class="row-actions">
                <button on:click={() => (stockTarget = { material: item, kind: 'in' })}
                  ><Label label={materials.string.StockIn} /></button
                >
                <button on:click={() => (stockTarget = { material: item, kind: 'out' })}
                  ><Label label={materials.string.StockOut} /></button
                >
                <WorkMenu compact label={$t('更多操作')} let:close>
                  <button
                    on:click={() => {
                      close()
                      stockTarget = { material: item, kind: 'adjust' }
                    }}><Label label={materials.string.Adjust} /></button
                  >
                  <button
                    on:click={() => {
                      close()
                      historyTarget = item
                    }}><Label label={materials.string.History} /></button
                  >
                  <button
                    on:click={() => {
                      close()
                      trendTarget = item
                    }}>{$t('采购趋势')}</button
                  >
                  <button
                    on:click={() => {
                      close()
                      edit(item)
                    }}><Label label={materials.string.Edit} /></button
                  >
                  {#if mayDelete}
                    <button
                      class="danger"
                      disabled={needsAdministrator || (!canDeleteWithActivity && !activityLoaded) || preparingDeletion}
                      on:click={() => {
                        close()
                        void prepareDeletion([item])
                      }}>{$t('删除')}</button
                    >
                    {#if needsAdministrator}<small>{$t('有出入库记录，只有管理员可以删除')}</small>{/if}
                  {/if}
                </WorkMenu>
              </div>
            </td>
          </tr>
        {:else}
          <tr
            ><td colspan={mayDelete ? 10 : 9} class="empty"
              ><Label label={all.length === 0 ? materials.string.EmptyDirectory : materials.string.NoResults} /></td
            ></tr
          >
        {/each}
      </tbody>
    </table>
  </div>
</div>
{#if deletion !== undefined}
  <div class="overlay" role="presentation">
    <section class="editor work-panel" role="dialog" aria-modal="true" aria-labelledby="materials-delete-title">
      <h2 id="materials-delete-title">{$t('删除 {count} 个物料').replace('{count}', String(deletable.length))}</h2>
      {#if deletable.length > 0}
        <ul>
          {#each deletable.slice(0, 10) as item (item._id)}
            <li>{item.code} · {item.name}</li>
          {/each}
        </ul>
        {#if deletable.length > 10}<p>{$t('等 {count} 个').replace('{count}', String(deletable.length))}</p>{/if}
        {#if deletion.references.size > 0}
          <div class="bom-warnings">
            {#each deletable as item (item._id)}
              {@const references = deletion.references.get(normalizeCode(item.code)) ?? 0}
              {#if references > 0}
                <div>{item.code} · {$t('有 {count} 个产品用到它').replace('{count}', String(references))}</div>
              {/if}
            {/each}
          </div>
        {/if}
        <div class="stock-warnings">
          {#each deletable as item (item._id)}
            {@const realCount = deletion.realCounts.get(item._id) ?? 0}
            {#if realCount > 0}
              <p class="error">
                {item.code} · {$t('该物料有 {count} 条出入库记录，当前库存 {stock}，删除后记录一起删除且无法恢复')
                  .replace('{count}', String(realCount))
                  .replace('{stock}', formatQuantity(item.stock))}
              </p>
            {/if}
          {/each}
        </div>
        <p>{$t('删除后无法恢复，库存记录和照片一起删除')}</p>
      {/if}
      {#if skipped.length > 0}
        <p>{$t('跳过以下需要管理员删除的物料')}</p>
        <ul class="skipped-materials">
          {#each skipped as item (item._id)}
            <li>{item.code} · {item.name}</li>
          {/each}
        </ul>
      {/if}
      {#if deleting || deletionResult !== undefined}
        <p role="status">
          {$t('已删除 {done} / {total}')
            .replace('{done}', String(deletedCount))
            .replace('{total}', String(deletable.length))}
        </p>
      {/if}
      {#if deletionResult?.failed !== undefined}
        <p class="error" role="alert">
          {deletionResult.failed.code} · {deletionResult.failed.name} · {$t('删除失败，已停止。关闭窗口后可重试。')}
        </p>
      {/if}
      <div class="actions">
        <button disabled={deleting} on:click={() => (deletion = undefined)}>
          {$t(deletionResult !== undefined || deletable.length === 0 ? '关闭' : '取消')}
        </button>
        {#if deletionResult === undefined && deletable.length > 0}
          <button class="primary" disabled={deleting || !mayDelete} on:click={confirmDeletion}>{$t('确认删除')}</button>
        {/if}
      </div>
    </section>
  </div>
{/if}
{#if priceTargets !== undefined}<ReferencePriceDialog
    items={priceTargets}
    on:close={() => (priceTargets = undefined)}
  />{/if}
{#if importing}<ImportDialog on:close={() => (importing = false)} />{/if}
{#if compressing}<CompressPhotosDialog on:close={() => (compressing = false)} />{/if}
{#if editingRecipients}<LowStockSettingsDialog on:close={() => (editingRecipients = false)} />{/if}
{#if stockTarget !== undefined}
  <StockDialog material={stockTarget.material} kind={stockTarget.kind} on:close={() => (stockTarget = undefined)} />
{/if}
{#if photoTarget !== undefined}
  <PhotoDialog material={photoTarget} on:close={() => (photoTarget = undefined)} />
{/if}
{#if trendTarget !== undefined}
  <PurchaseTrendDialog material={trendTarget} on:close={() => (trendTarget = undefined)} />
{/if}
{#if historyTarget !== undefined}
  <HistoryDialog material={historyTarget} on:close={() => (historyTarget = undefined)} />
{/if}
{#if editing}
  <div class="overlay" role="presentation">
    <section class="editor work-panel" role="dialog" aria-modal="true" aria-labelledby="materials-editor-title">
      <div class="editor-head">
        <h2 id="materials-editor-title">
          <Label label={selected === undefined ? materials.string.Create : materials.string.Edit} />
        </h2>
        <button on:click={close} disabled={busy || uploading} aria-label="Close">×</button>
      </div>
      <form on:submit|preventDefault={save}>
        <div class="fields">
          <label><span><Label label={materials.string.Code} /> *</span><input bind:value={draft.code} required /></label
          >
          <label><span><Label label={materials.string.Name} /> *</span><input bind:value={draft.name} required /></label
          >
          <label><span><Label label={materials.string.Model} /></span><input bind:value={draft.model} /></label>
          <label><span><Label label={materials.string.Brand} /></span><input bind:value={draft.brand} /></label>
          <label><span><Label label={materials.string.Category} /></span><input bind:value={draft.category} /></label>
          <label><span><Label label={materials.string.Group} /></span><input bind:value={draft.group} /></label>
          <label><span><Label label={materials.string.Rack} /></span><input bind:value={draft.rack} /></label>
          <label><span><Label label={materials.string.Level} /></span><input bind:value={draft.level} /></label>
          <label
            ><span><Label label={materials.string.MinimumStock} /></span><input
              type="text"
              inputmode="decimal"
              bind:value={minimum}
            /></label
          >
          <label><span><Label label={materials.string.Unit} /></span><input bind:value={draft.unit} /></label>
          <label class="wide"
            ><span><Label label={materials.string.Notes} /></span><textarea rows="2" bind:value={draft.notes}
            ></textarea></label
          >
        </div>
        {#if liveSelected !== undefined}
          <div class="photos">
            <ReferencePriceHistory material={liveSelected} />
            {#if mayDelete}
              <button
                type="button"
                on:click={() => {
                  if (liveSelected !== undefined) priceTargets = [liveSelected]
                }}
              >
                {$t('设定默认价格')}
              </button>
            {/if}
          </div>
        {/if}
        <div class="photos">
          <h3><Label label={materials.string.Photos} /></h3>
          {#if selected !== undefined}
            <div class="photo-list">
              {#each photos as photo (photo._id)}
                <div class="photo">
                  {#await getBlobRef(photo.file, photo.name) then image}<button
                      type="button"
                      class="thumb"
                      title={$t('点击看大图')}
                      on:click={() => (photoTarget = selected)}><img src={image.src} alt={photo.name} /></button
                    >{/await}
                  <button
                    type="button"
                    class="remove"
                    on:click={() => removePhoto(photo)}
                    disabled={uploading || busy}
                    aria-label="Delete photo"
                    title="Delete photo">×</button
                  >
                </div>
              {/each}
            </div>
            <input
              type="file"
              accept="image/*"
              bind:this={fileInput}
              on:change={addPhoto}
              aria-label="Upload photo"
              disabled={uploading || busy}
            />
          {:else}<p><Label label={materials.string.EditFirst} /></p>{/if}
        </div>
        {#if error !== undefined}<p class="error" role="alert"><Label label={error} /></p>{/if}
        <div class="actions">
          <button type="button" on:click={close} disabled={busy || uploading}
            ><Label label={materials.string.Cancel} /></button
          ><button class="primary" type="submit" disabled={busy || uploading}
            ><Label label={materials.string.Save} /></button
          >
        </div>
      </form>
    </section>
  </div>
{/if}

<style>
  .directory {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    min-height: 0;
    min-width: 0;
    box-sizing: border-box;
    overflow: auto;
    padding: var(--theme-work-gap-xl);
    color: var(--theme-content-color);
  }
  /* Dropdown options follow the dark theme instead of white on white. */
  select option {
    background: var(--theme-surface);
    color: var(--theme-content-color);
  }
  .header-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--theme-work-gap);
  }
  header,
  .editor-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  h1 {
    font-size: var(--theme-title-size);
    margin: 0;
  }
  h2 {
    font-size: 1.15rem;
    margin: 0;
  }
  h3 {
    font-size: 1rem;
    margin: 0 0 0.5rem;
  }
  button,
  input,
  select,
  textarea {
    color: var(--theme-content-color);
    font: inherit;
    border: 1px solid var(--theme-button-border);
    background: var(--theme-button-default);
    border-radius: 0.4rem;
    padding: 0.55rem 0.7rem;
  }
  button {
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .primary {
    min-height: var(--theme-control-height);
    background: var(--theme-accent);
    color: var(--theme-on-accent);
  }
  .filters {
    display: flex;
    gap: var(--theme-work-gap-md);
    margin: var(--theme-work-gap-lg) 0;
    flex-wrap: wrap;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 0;
  }
  label span {
    color: var(--theme-caption-color);
    font-size: 0.82rem;
  }
  .filters label:first-child {
    flex: 1;
    min-width: min(12rem, 100%);
  }
  .filters label:not(:first-child) {
    min-width: min(10rem, 100%);
  }
  .table-wrap {
    /* Huly hides every scrollbar site-wide; show this one so wide tables can be scrolled sideways. */
    scrollbar-width: auto;
    scrollbar-color: var(--theme-control-border) transparent;
    overflow: auto;
    min-width: 0;
    min-height: 0;
    flex: 0 1 auto;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.5rem;
  }
  table {
    border-collapse: collapse;
    width: 100%;
    text-align: left;
  }
  th,
  td {
    padding: var(--theme-work-gap);
    border-bottom: 1px solid var(--theme-line);
    overflow-wrap: break-word;
  }
  th {
    color: var(--theme-caption-color);
    font-size: 0.78rem;
  }
  .empty {
    text-align: center;
    padding: 2rem;
  }
  th .sort {
    border: none;
    background: none;
    padding: 0;
    color: inherit;
    font-size: inherit;
  }
  .number {
    text-align: right;
  }
  .time,
  .import-time {
    color: var(--theme-muted);
    font-size: var(--theme-section-size);
  }
  .import-time {
    align-self: flex-end;
    padding-block: var(--theme-work-gap);
  }
  .low {
    color: var(--theme-overdue);
    font-weight: 600;
  }
  .low small {
    display: block;
    font-size: var(--theme-section-size);
  }
  .row-actions,
  .selection-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--theme-work-gap-xs);
  }
  .selection-bar {
    padding-block: var(--theme-work-gap);
    gap: var(--theme-work-gap);
  }
  .row-actions {
    flex-wrap: nowrap;
    white-space: nowrap;
  }
  .danger-text {
    color: var(--theme-danger);
  }
  .row-actions button,
  .text-button {
    border: 0;
    background: transparent;
    padding: var(--theme-work-gap-xs);
    min-block-size: var(--theme-row-control-height);
  }
  .text-button {
    color: var(--theme-link-color);
    text-align: start;
    overflow-wrap: anywhere;
  }
  .row-actions button:hover,
  .text-button:hover {
    background: var(--theme-active-surface);
  }
  .cell-caption {
    display: none;
  }
  th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--theme-page-background);
  }
  .directory {
    container-type: inline-size;
  }
  @container (max-width: 53rem) {
    .table-wrap {
      flex-shrink: 0;
      overflow: visible;
    }
    table,
    thead,
    tbody {
      display: block;
    }
    thead tr {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      background: var(--theme-column-background);
    }
    thead th {
      display: none;
      position: static;
      border: 0;
      padding: var(--theme-work-gap);
    }
    thead th.select-all,
    thead th:has(.sort) {
      display: block;
    }
    tbody tr {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      padding: var(--theme-work-gap);
      border-top: 1px solid var(--theme-line);
    }
    tbody td {
      min-width: 0;
      border: 0;
      padding: var(--theme-work-gap-xs);
    }
    td.empty,
    td.actions-col {
      grid-column: 1 / -1;
    }
    .row-actions {
      flex-wrap: wrap;
    }
    .identity {
      grid-column: 1 / -1;
    }
    .number {
      text-align: start;
    }
    .cell-caption {
      display: block;
      color: var(--theme-muted);
      font-size: var(--theme-section-size);
    }
  }
  .bom-warnings,
  .stock-warnings,
  .skipped-materials {
    max-height: 9rem;
    overflow: auto;
  }
  .photo {
    position: relative;
  }
  .photo .remove {
    position: absolute;
    top: 0.15rem;
    right: 0.15rem;
    padding: 0 0.4rem;
    line-height: 1.4;
    background: var(--theme-overlay-color);
    color: white;
    border: none;
  }
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--theme-overlay-color);
  }
  .editor {
    background: var(--theme-surface);
    width: min(48rem, 95vw);
    max-height: 90vh;
    overflow: auto;
    border-radius: 0.7rem;
    padding: 1.25rem;
    box-shadow: var(--popup-shadow);
  }
  .fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.8rem;
    margin-top: 1.2rem;
  }
  .wide {
    grid-column: 1/-1;
  }
  textarea {
    resize: vertical;
  }
  .photos {
    margin-top: 1.1rem;
  }
  .photos p {
    color: var(--theme-caption-color);
  }
  .photo-list {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-bottom: 0.5rem;
  }
  .photo-list .thumb {
    padding: 0;
    border: none;
    background: none;
    cursor: zoom-in;
  }
  .photo-list img {
    width: 5rem;
    height: 5rem;
    object-fit: cover;
    border-radius: 0.4rem;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.7rem;
    margin-top: 1rem;
  }
  .error {
    color: var(--theme-error-color);
  }
  @media (max-width: 600px) {
    .fields {
      grid-template-columns: 1fr;
    }
    .wide {
      grid-column: auto;
    }
    .directory {
      padding: 0.8rem;
    }
    /* Auraplex: on phones the wide button column would cover the whole table, so let it scroll with the rest. */
    .actions-col {
      position: static;
      box-shadow: none;
    }
    th.actions-col {
      position: sticky;
      right: auto;
    }
  }
</style>
