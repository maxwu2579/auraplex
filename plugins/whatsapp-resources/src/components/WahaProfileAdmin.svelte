<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { WorkSurface, languageStore } from '@hcengineering/ui'
  import { onMount } from 'svelte'
  import { ConnectionError, request } from '../api'
  import { confirmAction } from '../confirm'
  import WahaControls from './WahaControls.svelte'

  type Picture = { mimetype: string, data: string } | 'remove' | null
  interface Template {
    name: string
    about: string
    picture: Picture
  }
  interface Job {
    done: boolean
    total: number
    results: Array<{ phone?: string, outcome: 'ok' | 'failed' | 'unsupported' }>
  }
  let name = ''
  let about = ''
  let picture: Picture = null
  let count = 0
  let saved = false
  let available = false
  let busy = false
  let failed = false
  let job: Job | undefined
  let active = false
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  async function load (): Promise<void> {
    try {
      const result = await request<{ template?: Template, count: number, available: boolean }>('waha-profile-template')
      if (!active) return
      name = result.template?.name ?? ''
      about = result.template?.about ?? ''
      picture = result.template?.picture ?? null
      saved = result.template !== undefined
      count = result.count
      available = result.available
    } catch {
      if (active) failed = true
    }
  }
  async function poll (): Promise<void> {
    const result = await request<{ job?: Job }>('waha-profile-bulk').catch(() => undefined)
    if (active && result !== undefined) job = result.job
  }
  onMount(() => {
    active = true
    void load()
    void poll()
    const timer = setInterval(() => {
      if (job?.done === false) void poll()
    }, 2000)
    return () => {
      active = false
      clearInterval(timer)
    }
  })
  async function upload (file?: File): Promise<void> {
    if (!file) return
    failed = false
    if (file.size > 1024 * 1024 || !['image/jpeg', 'image/png'].includes(file.type)) {
      failed = true
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (active && typeof reader.result === 'string') {
        picture = { mimetype: file.type, data: reader.result.split(',')[1] }
      }
    }
    reader.onerror = () => {
      failed = true
    }
    reader.readAsDataURL(file)
  }
  async function save (): Promise<void> {
    busy = true
    failed = false
    try {
      await request('waha-profile-template', 'POST', { name, about, picture })
      saved = true
    } catch {
      failed = true
    } finally {
      busy = false
    }
  }
  async function applyAll (): Promise<void> {
    if (busy || !available || !saved) return
    try {
      count = (await request<{ count: number }>('waha-profile-template')).count
      if (
        !count ||
        !(await confirmAction(
          L(
            '套用到本工作区的 ' + count + ' 个号码？',
            'Apply the saved template to ' + count + ' numbers in this workspace?'
          )
        ))
      ) {
        return
      }
      busy = true
      failed = false
      job = (await request<{ job: Job }>('waha-profile-bulk', 'POST', { count })).job
    } catch (err) {
      if (err instanceof ConnectionError && err.code === 'Unsupported') available = false
      else failed = true
    } finally {
      busy = false
    }
  }
</script>

<WorkSurface
  ><WahaControls>
    <section class="work-surface-card profile">
      <h3>{L('公司资料模板', 'Company profile template')}</h3>
      <form on:submit|preventDefault={save}>
        <label
          >{L('显示名字（可用 {员工名}）', 'Display name (use {employee} for the employee name)')}
          <input class="waha-field" bind:value={name} maxlength="100" required />
        </label>
        <label>{L('简介', 'About')}<textarea class="waha-field" bind:value={about} maxlength="139" /></label>
        <label
          >{L('头像（JPG / PNG，最多 1 MB）', 'Picture (JPG / PNG, up to 1 MB)')}
          <input
            type="file"
            accept="image/jpeg,image/png"
            on:change={(event) => upload(event.currentTarget.files?.[0])}
          />
        </label>
        {#if picture && picture !== 'remove'}<img
            alt=""
            src={'data:' + picture.mimetype + ';base64,' + picture.data}
          />{/if}
        <div class="actions">
          <button
            type="button"
            class="work-surface-button"
            aria-pressed={picture === null}
            on:click={() => {
              picture = null
            }}>{L('保留现有头像', 'Keep existing pictures')}</button
          >
          <button
            type="button"
            class="work-surface-button"
            aria-pressed={picture === 'remove'}
            on:click={() => {
              picture = 'remove'
            }}>{L('移除头像', 'Remove pictures')}</button
          >
          <button type="submit" class="work-surface-button work-surface-primary" disabled={busy || !name.trim()}
            >{L('保存模板', 'Save template')}</button
          >
        </div>
      </form>
      <button
        type="button"
        class="work-surface-button"
        disabled={busy || !saved || !available || !count || job?.done === false}
        title={!available ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service') : undefined}
        on:click={applyAll}>{L('套用到全部号', 'Apply to all numbers')}</button
      >
      {#if job}
        <p role="status">{job.results.length} / {job.total}</p>
        <ul>
          {#each job.results as row}<li>
              {row.phone ?? '—'} · {row.outcome === 'ok'
                ? L('成功', 'Success')
                : row.outcome === 'unsupported'
                  ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')
                  : L('失败', 'Failed')}
            </li>{/each}
        </ul>
      {/if}
      {#if failed}<p role="alert">
          {L(
            '无法保存或应用模板，请检查资料后重试。',
            'Could not save or apply the template. Check the details and retry.'
          )}
        </p>{/if}
    </section>
  </WahaControls></WorkSurface
>

<style>
  .profile {
    padding: var(--theme-card-padding);
    margin-block: 0.6rem;
  }
  form,
  label {
    display: grid;
    gap: 0.4rem;
  }
  form {
    margin-block-end: 0.7rem;
    max-width: 34rem;
  }
  img {
    width: 3rem;
    height: 3rem;
    border-radius: 50%;
    object-fit: cover;
  }
  .actions {
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
  }
  [role='alert'] {
    color: var(--theme-danger);
  }
</style>
