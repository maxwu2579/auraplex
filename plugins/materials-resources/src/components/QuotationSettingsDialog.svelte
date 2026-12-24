<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { onMount, createEventDispatcher } from 'svelte'
  import { getBlobRef, getClient, uploadFile } from '@hcengineering/presentation'
  import type { Blob, OperationDomain, Ref } from '@hcengineering/core'
  import type { QuotationCompany, QuotationSigner } from '@hcengineering/materials'
  import { t } from '../trStore'
  import MaterialsDialog from './MaterialsDialog.svelte'

  export let administrator = false
  const dispatch = createEventDispatcher()
  const client = getClient()
  const domain = 'materials-quotation-settings' as OperationDomain
  const companyFields = [
    ['name', '公司名称'],
    ['registration', '公司注册号'],
    ['address', '公司地址'],
    ['phone', '电话'],
    ['fax', '传真'],
    ['email', '邮箱'],
    ['sstId', 'SST ID'],
    ['website', '网站'],
    ['opening', '报价开场白'],
    ['defaultNote', '默认备注'],
    ['footerText', '页尾链接文字'],
    ['footerUrl', '页尾链接网址']
  ] as const
  const signerFields = [
    ['initials', '做单人缩写'],
    ['phone', '电话'],
    ['title', '职位'],
    ['email', '邮箱']
  ] as const
  let company: QuotationCompany = {
    name: '',
    registration: '',
    address: '',
    phone: '',
    fax: '',
    email: '',
    footerText: '',
    footerUrl: '',
    logo: '',
    terms: [],
    sstId: '',
    website: '',
    opening: '',
    defaultNote: ''
  }
  let signer: QuotationSigner = { initials: '', phone: '', title: '', email: '', signature: '' }
  let termsText = ''
  let busy = true
  let ready = false
  let error = ''
  let saved = false
  onMount(() => {
    void load()
  })

  const preview = async (id: string) => await getBlobRef(id as Ref<Blob>, 'image')

  async function load (): Promise<void> {
    try {
      const { value } = await client.domainRequest<{ company?: QuotationCompany, signer?: QuotationSigner }>(domain, {
        op: 'read'
      })
      if (value.company !== undefined) company = { ...company, ...value.company }
      if (value.signer !== undefined) signer = value.signer
      termsText = company.terms.join('\n')
      ready = true
    } catch {
      error = '设置读取失败，请重试'
    } finally {
      busy = false
    }
  }

  async function upload (file: File | undefined, kind: 'logo' | 'signature'): Promise<void> {
    if (file === undefined) return
    error = ''
    saved = false
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      error = '请选择 PNG 或 JPG 图片'
      return
    }
    busy = true
    try {
      const { uuid } = await uploadFile(file)
      if (kind === 'logo') company.logo = uuid
      else signer.signature = uuid
    } catch {
      error = '图片上传失败，请重试'
    } finally {
      busy = false
    }
  }

  async function save (op: 'company' | 'signer'): Promise<void> {
    if (busy) return
    busy = true
    error = ''
    saved = false
    try {
      const value =
        op === 'company'
          ? {
              ...company,
              terms: termsText
                .split(/\r?\n/)
                .map((line) => line.trim())
                .filter(Boolean)
            }
          : signer
      const result = await client.domainRequest<{ error?: string }>(domain, { op, value })
      if (result.value.error !== undefined) error = '设置保存失败，请检查内容后重试'
      else saved = true
    } catch {
      error = '设置保存失败，请检查内容后重试'
    } finally {
      busy = false
    }
  }
</script>

<MaterialsDialog title={$t('报价单设置')} {busy} on:close={() => dispatch('close')}>
  {#if ready}
    {#if administrator}
      <form on:submit|preventDefault={() => save('company')}>
        <h3>{$t('公司信息')}</h3>
        <fieldset disabled={busy}>
          {#each companyFields as [key, label]}
            <label
              >{$t(label)}
              {#if key === 'address' || key === 'opening' || key === 'defaultNote'}<textarea
                  rows="3"
                  maxlength="1500"
                  bind:value={company[key]}
                ></textarea>
              {:else}<input maxlength="500" bind:value={company[key]} />{/if}
            </label>
          {/each}
          <label>{$t('默认条款（每行一条）')}<textarea rows="4" bind:value={termsText}></textarea></label>
          <label
            >{$t('公司 Logo')}<input
              type="file"
              accept="image/png,image/jpeg"
              on:change={(event) => {
                void upload(event.currentTarget.files?.[0], 'logo')
                event.currentTarget.value = ''
              }}
            /></label
          >
          {#if company.logo}
            <div>
              {#await preview(company.logo) then image}<img src={image.src} alt={$t('公司 Logo')} />{/await}
              <button class="material-button" type="button" on:click={() => (company.logo = '')}>{$t('移除')}</button>
            </div>
          {/if}
        </fieldset>
        <button class="material-button material-primary" disabled={busy} type="submit">{$t('保存公司信息')}</button>
      </form>
    {/if}
    <form on:submit|preventDefault={() => save('signer')}>
      <h3>{$t('我的签名信息')}</h3>
      <fieldset disabled={busy}>
        {#each signerFields as [key, label]}
          <label>{$t(label)}<input maxlength={key === 'initials' ? 8 : 500} bind:value={signer[key]} /></label>
        {/each}
        <label
          >{$t('签名图片')}<input
            type="file"
            accept="image/png,image/jpeg"
            on:change={(event) => {
              void upload(event.currentTarget.files?.[0], 'signature')
              event.currentTarget.value = ''
            }}
          /></label
        >
        {#if signer.signature}
          <div>
            {#await preview(signer.signature) then image}<img src={image.src} alt={$t('签名图片')} />{/await}
            <button class="material-button" type="button" on:click={() => (signer.signature = '')}>{$t('移除')}</button>
          </div>
        {/if}
      </fieldset>
      <button class="material-button material-primary" disabled={busy} type="submit">{$t('保存我的签名信息')}</button>
    </form>
  {:else if busy}<p>{$t('加载中')}</p>{/if}
  {#if saved}<p role="status">{$t('设置已保存')}</p>{/if}
  {#if error}<p role="alert" class="error">{$t(error)}</p>{/if}
</MaterialsDialog>

<style>
  h3 {
    margin: 0.7rem 0;
  }
  fieldset {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    gap: 0.6rem;
    padding: 0;
    border: 0;
    margin: 0 0 0.8rem;
  }
  label {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
  }
  input,
  textarea {
    color: inherit;
    background: var(--theme-button-default);
    border: 1px solid var(--theme-button-border);
    border-radius: 0.35rem;
    padding: 0.4rem;
    min-width: 0;
    font: inherit;
  }
  form + form {
    margin-top: 1.5rem;
  }
  img {
    display: block;
    max-width: 8rem;
    max-height: 4rem;
    object-fit: contain;
  }
  .error {
    color: var(--theme-error-color);
  }
</style>
