<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import core, { SortingOrder, getCurrentAccount, type AccountUuid } from '@hcengineering/core'
  import departments, { type Order, type OrderPhoto } from '@hcengineering/departments'
  import { createQuery, getClient, uploadFile } from '@hcengineering/presentation'
  import { languageStore } from '@hcengineering/ui'
  import { openOrderPhoto } from '../orderPhotos'
  import { preparePhoto } from '../pictures'

  /** Photos of finished work. Every employee can add them at any time; the TV shows the newest one. */
  export let order: Order
  /** Super admins, company admins and department admins may delete photos. */
  export let admin: boolean
  export let person: (id: AccountUuid | undefined) => string
  /** Newest first; also shown in the history of the order. */
  export let photos: OrderPhoto[] = []
  /** Id of a stage that was just finished, to ask for its photo. */
  export let ask = ''

  const client = getClient()
  const query = createQuery()
  const me = getCurrentAccount()
  $: L = (zhText: string, enText: string): string => ($languageStore === 'zh' ? zhText : enText)

  let busy = false
  let progress = ''
  let error = ''
  let showAll = false
  $: query.query(
    departments.class.OrderPhoto,
    { order: order._id },
    (result) => {
      photos = result
    },
    { sort: { createdOn: SortingOrder.Descending } }
  )
  $: onTv = photos.find((it) => it.hidden !== true)?._id
  $: shown = showAll ? photos : photos.slice(0, 8)
  $: asked = order.stages.find((it) => it.id === ask)
  const stageName = (id: string): string => order.stages.find((it) => it.id === id)?.name ?? ''
  const mine = (photo: OrderPhoto): boolean => admin || photo.actor === me.uuid
  const time = (value: number | undefined, language: string): string =>
    value === undefined
      ? ''
      : new Date(value).toLocaleString(language === 'zh' ? 'zh-CN' : 'en-SG', {
        timeZone: 'Asia/Singapore',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      })

  async function add (event: Event, stage: string): Promise<void> {
    const input = event.currentTarget as HTMLInputElement
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (busy || files.length === 0) return
    busy = true
    error = ''
    let failed = 0
    for (const [index, file] of files.entries()) {
      progress = files.length > 1 ? ` ${index + 1}/${files.length}` : ''
      try {
        const { thumb, full } = await preparePhoto(file, `${order.number}.jpg`)
        const { uuid } = await uploadFile(full)
        await client.createDoc(departments.class.OrderPhoto, core.space.Workspace, {
          order: order._id,
          actor: me.uuid,
          stage,
          thumb,
          file: uuid
        })
        ask = ''
      } catch {
        failed++
      }
    }
    if (failed > 0) {
      error = L(
        `有 ${failed} 张没有上传成功。请检查网络，或换成 JPG、PNG 再试。`,
        `${failed} not uploaded. Check the connection, or try a JPG or PNG.`
      )
    }
    busy = false
    progress = ''
  }
  async function change (action: () => Promise<unknown>): Promise<void> {
    if (busy) return
    busy = true
    error = ''
    try {
      await action()
    } catch {
      error = L('没有保存成功，请重试。', 'Could not save. Please try again.')
    } finally {
      busy = false
    }
  }
  async function toggle (photo: OrderPhoto): Promise<void> {
    await change(async () => await client.update(photo, { hidden: photo.hidden !== true }))
  }
  async function remove (photo: OrderPhoto): Promise<void> {
    if (!window.confirm(L('删除这张照片？删除后不能恢复。', 'Delete this photo? This cannot be undone.'))) return
    await change(async () => await client.remove(photo))
  }
</script>

<div class="photos">
  <div class="title">
    <h4>{L('进展照片', 'Progress photos')}{photos.length > 0 ? ` (${photos.length})` : ''}</h4>
    {#if order.state !== 'cancelled'}
      <label class="add" class:disabled={busy}>
        {busy ? L('正在上传', 'Uploading') + progress : L('＋ 上传照片', '＋ Add photos')}
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          on:change={(event) => add(event, order.stages[order.current]?.id ?? order.stages[order.stages.length - 1].id)}
        />
      </label>
    {/if}
  </div>
  {#if asked !== undefined}
    <div class="ask">
      <span
        >{L(`“${asked.name}”交出去了，要不要放一张照片？`, `"${asked.name}" is handed off. Add a photo of it?`)}</span
      >
      <label class="add" class:disabled={busy}
        >{L('放照片', 'Add photo')}
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          on:change={(event) => add(event, ask)}
        /></label
      >
      <button
        type="button"
        on:click={() => {
          ask = ''
        }}>{L('不用', 'No')}</button
      >
    </div>
  {/if}
  {#if error !== ''}<p class="error" role="alert">{error}</p>{/if}
  {#if photos.length === 0}
    <p class="hint">
      {L(
        '还没有照片。上传的每一张都会留在这个订单里，最新一张会显示在电视上，访客扫码也看得到，请不要拍到价钱和客户资料。',
        'No photos yet. Every photo stays with this order, the newest one shows on the TV and visitors with the QR code see them, so keep prices and customer details out of the picture.'
      )}
    </p>
  {:else}
    <ul>
      {#each shown as photo (photo._id)}
        <li class:off={photo.hidden === true}>
          <button
            type="button"
            class="open"
            aria-label={L('看大图', 'Open photo')}
            on:click={() => {
              openOrderPhoto(photo, order.number)
            }}
          >
            <img src={photo.thumb} alt={stageName(photo.stage)} />
            {#if photo._id === onTv}<span class="badge">{L('电视显示中', 'On the TV')}</span>{/if}
          </button>
          <span class="info"
            ><b>{person(photo.actor)}</b><br />{stageName(photo.stage)} · {time(photo.createdOn, $languageStore)}</span
          >
          {#if mine(photo)}
            <span class="tools">
              <button
                type="button"
                disabled={busy}
                title={L(
                  '不公开的照片不上电视，访客扫码也看不到',
                  'Private photos are not shown on the TV or to visitors'
                )}
                on:click={() => toggle(photo)}
                >{photo.hidden === true ? L('可以公开', 'Allow in public') : L('不公开', 'Keep private')}</button
              >
              {#if admin}<button type="button" class="danger" disabled={busy} on:click={() => remove(photo)}
                  >{L('删除', 'Delete')}</button
                >{/if}
            </span>
          {/if}
        </li>
      {/each}
    </ul>
    {#if photos.length > 8}
      <button
        type="button"
        class="more"
        aria-expanded={showAll}
        on:click={() => {
          showAll = !showAll
        }}>{showAll ? L('收起', 'Show less') : L(`看全部 ${photos.length} 张`, `Show all ${photos.length}`)}</button
      >
    {/if}
  {/if}
</div>

<style>
  .photos {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
  }
  .title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  h4,
  p {
    margin: 0;
  }
  .hint,
  .info {
    color: var(--theme-muted);
  }
  .error,
  .danger {
    color: var(--theme-overdue);
  }
  .add,
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2.25rem;
    padding: 0.3rem 0.8rem;
    box-sizing: border-box;
    border: 1px solid var(--theme-line);
    border-radius: 0.4rem;
    background: var(--theme-surface);
    color: var(--theme-heading);
    cursor: pointer;
  }
  .add {
    position: relative;
    overflow: hidden;
    border-color: var(--theme-accent);
  }
  .add:focus-within,
  button:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }
  .add.disabled,
  button:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .add input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
  .ask {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    flex-wrap: wrap;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--theme-line);
    border-radius: 0.5rem;
    background: var(--theme-active-surface);
  }
  .ask span {
    flex: 1 1 12rem;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(11rem, 100%), 1fr));
    gap: 0.75rem;
  }
  li {
    display: grid;
    gap: 0.35rem;
    align-content: start;
    min-width: 0;
  }
  .open {
    position: relative;
    padding: 0;
    overflow: hidden;
    width: 100%;
    aspect-ratio: 16 / 9;
  }
  .open img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .info b {
    color: var(--theme-heading);
  }
  .off img {
    opacity: 0.45;
  }
  .badge {
    position: absolute;
    left: 0.4rem;
    top: 0.4rem;
    padding: 0.1rem 0.5rem;
    border-radius: 0.3rem;
    background: #14265c;
    color: #fff;
    font-size: 0.75rem;
  }
  .info {
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
  }
  .tools {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .tools button {
    min-height: 2rem;
    padding: 0.2rem 0.55rem;
    font-size: 0.8125rem;
  }
  .danger {
    color: var(--theme-overdue);
  }
  .more {
    justify-self: start;
  }
</style>
