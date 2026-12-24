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
  import WahaControls from './WahaControls.svelte'
  import { WorkSurface, Button, Label, languageStore } from '@hcengineering/ui'
  import { createEventDispatcher, onDestroy } from 'svelte'
  import type { IntlString } from '@hcengineering/platform'
  import type { Integration } from '@hcengineering/account-client'
  import whatsapp from '@hcengineering/whatsapp'
  import {
    request,
    ConnectionError,
    getConnection,
    getWahaQr,
    saveConnection,
    startWahaConnection,
    type ConnectionState
  } from '../api'

  export let standalone = false
  export let integration: Integration | undefined = undefined
  let phoneNumberId = integration?.data?.phoneNumberId ?? ''
  let wabaId = integration?.data?.wabaId ?? ''
  let token = ''
  let webhook = ''
  let connected = integration !== undefined
  // Auraplex: poll the owner's QR while the pairing dialog is open.
  let state: ConnectionState | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  onDestroy(() => {
    disposed = true
    if (timer !== undefined) clearTimeout(timer)
  })
  const poll = async (): Promise<void> => {
    let retry = true
    try {
      const current = await getWahaQr()
      if (disposed) return
      state = current
      retry = !current.connected && !['CONFLICT', 'FAILED', 'STOPPED', 'UNCONFIGURED'].includes(current.status ?? '')
    } catch (err) {
      if (disposed) return
      error = err instanceof ConnectionError ? err.label : whatsapp.string.Failed
      retry = false
    } finally {
      if (!disposed && retry) {
        timer = setTimeout(() => {
          void poll()
        }, 3000)
      }
    }
  }

  let screenshot: string | undefined
  let screenshotBusy = false
  let screenshotFailure = false
  let screenshotUnsupported = false
  let pair = false
  let number = ''
  let pairCode = ''
  let pairFailure = false
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)
  $: if (state?.connected || state?.screenshotAvailable === undefined) {
    screenshot = undefined
    screenshotFailure = false
  }

  async function viewScreenshot (): Promise<void> {
    if (screenshotBusy || state?.connected || state?.screenshotAvailable !== true || screenshotUnsupported) return
    if (screenshot !== undefined) {
      screenshot = undefined
      return
    }
    screenshotFailure = false
    screenshotBusy = true
    try {
      screenshot = (await request<{ image: string }>('waha-screenshot')).image
    } catch (err) {
      if (err instanceof ConnectionError && err.code === 'Unsupported') screenshotUnsupported = true
      else screenshotFailure = true
    } finally {
      screenshotBusy = false
    }
  }
  async function requestCode (): Promise<void> {
    busy = true
    pairFailure = false
    pairCode = ''
    try {
      if (state?.status !== 'SCAN_QR_CODE') {
        if (timer !== undefined) clearTimeout(timer)
        state = await startWahaConnection()
        void poll()
      }
      pairCode = (await request<{ code: string }>('pair-code', 'POST', { phone: number })).code
    } catch {
      pairFailure = true
    } finally {
      busy = false
    }
  }

  let busy = true
  let error: IntlString | undefined
  const dispatch = createEventDispatcher()

  async function init (): Promise<void> {
    try {
      state = await getConnection()
      connected = state.connected
      phoneNumberId = state.phoneNumberId ?? ''
      wabaId = state.wabaId ?? ''
      webhook = state.webhook ?? ''
      if (state.provider === 'waha' && ['STARTING', 'SCAN_QR_CODE'].includes(state.status ?? '')) void poll()
    } catch (err) {
      error = err instanceof ConnectionError ? err.label : whatsapp.string.Failed
    } finally {
      busy = false
    }
  }

  async function save (): Promise<void> {
    busy = true
    error = undefined
    try {
      if (state?.provider === 'waha') {
        if (timer !== undefined) clearTimeout(timer)
        state = await startWahaConnection()
        void poll()
        return
      }
      const saving = saveConnection(phoneNumberId.trim(), wabaId.trim(), token)
      token = ''
      await saving
      dispatch('close', { connected: true })
    } catch (err) {
      error = err instanceof ConnectionError ? err.label : whatsapp.string.Failed
    } finally {
      busy = false
    }
  }

  void init()
</script>

<WorkSurface>
  <WahaControls>
    <form class="whatsapp-connect" on:submit|preventDefault={save}>
      <h2><Label label={whatsapp.string.Whatsapp} /></h2>
      <p><Label label={whatsapp.string.SupervisionBindingHint} /></p>
      {#if state?.provider === 'waha'}
        <p><Label label={whatsapp.string.WahaRisk} /></p>
        {#if state.connected}
          <p><Label label={whatsapp.string.Connected} /> {state.displayPhone ?? ''}</p>
        {:else if state.status === 'UNCONFIGURED'}
          <p role="status"><Label label={whatsapp.string.Unavailable} /></p>
        {:else if state.status === 'CONFLICT'}
          <p role="alert"><Label label={whatsapp.string.Conflict} /></p>
        {:else if state.qr}
          <p><Label label={whatsapp.string.WahaScan} /></p>
          <img class="waha-qr" alt="" src={'data:image/png;base64,' + state.qr} />
        {:else if state.status === 'STARTING' || state.status === 'SCAN_QR_CODE'}
          <p role="status"><Label label={whatsapp.string.WahaWaiting} /></p>
        {:else if state.status}
          <p role="status"><Label label={whatsapp.string.WahaDisconnected} /></p>
        {/if}
        {#if standalone && !state.connected && state.screenshotAvailable !== undefined}
          <button
            type="button"
            class="work-surface-button"
            disabled={screenshotBusy || screenshotUnsupported || !state.screenshotAvailable}
            title={screenshotUnsupported || !state.screenshotAvailable
              ? L('当前 WhatsApp 服务不支持', 'Unavailable on this WhatsApp service')
              : undefined}
            aria-expanded={screenshot !== undefined}
            on:click={viewScreenshot}
          >
            {screenshot === undefined
              ? L('看 WhatsApp 那边的画面', 'View the WhatsApp session screen')
              : L('隐藏画面', 'Hide the screen')}
          </button>
          {#if screenshot}<img
              class="session-screen"
              src={screenshot}
              alt={L('自己的 WhatsApp 会话画面', 'Your WhatsApp session screen')}
            />{/if}
          {#if screenshotFailure}<p class="error" role="status">
              {L('暂时看不到画面，请稍后再试。', 'Could not view the screen. Try again later.')}
            </p>{/if}
        {/if}
        {#if standalone && !state.connected && state.status !== 'UNCONFIGURED'}
          <button
            class="work-surface-button"
            type="button"
            aria-expanded={pair}
            on:click={() => {
              pair = !pair
              pairCode = ''
            }}>{L('用验证码配对', 'Pair with a code')}</button
          >
          {#if pair}
            <label
              >{L('手机号（含国家区号）', 'Phone number with country code')}<input
                class="waha-field"
                type="tel"
                bind:value={number}
              /></label
            >
            <button class="work-surface-button" type="button" disabled={busy || !number.trim()} on:click={requestCode}
              >{L('取得验证码', 'Get pairing code')}</button
            >
            {#if pairCode}
              <p role="status">
                <strong class="pair-code">{pairCode.slice(0, 4)}-{pairCode.slice(4)}</strong>
                {L(
                  '手机打开「已连接的设备」→「用电话号码连接」，输入此码。',
                  'Open Linked devices → Link with phone number on your phone and enter this code.'
                )}
              </p>
            {/if}
            {#if pairFailure}<p role="alert">
                {L(
                  '暂时取不到验证码，请等候后重试或用二维码。',
                  'Could not get a code. Wait and retry or use the QR code.'
                )}
              </p>{/if}
          {/if}
        {/if}
        {#if error !== undefined}<p class="error" role="alert"><Label label={error} /></p>{/if}
        <div class="buttons">
          <Button
            label={state.connected ? whatsapp.string.Save : whatsapp.string.Cancel}
            on:click={() => dispatch('close', { connected: state?.connected })}
          />
          {#if !state.connected && state.status !== 'UNCONFIGURED'}
            <Button
              label={state.status === 'FAILED' ? whatsapp.string.WahaRefreshQr : whatsapp.string.Connect}
              kind="primary"
              disabled={busy}
              on:click={save}
            />
          {/if}
        </div>
      {:else if state !== undefined}
        <label>
          <span><Label label={whatsapp.string.PhoneNumberId} /></span>
          <input
            class="waha-field"
            name="phoneNumberId"
            bind:value={phoneNumberId}
            inputmode="numeric"
            pattern="[0-9]+"
            required
            disabled={busy || error === whatsapp.string.Unavailable || connected}
          />
        </label>
        <label>
          <span><Label label={whatsapp.string.WabaId} /></span>
          <input
            class="waha-field"
            name="wabaId"
            bind:value={wabaId}
            inputmode="numeric"
            pattern="[0-9]+"
            required
            disabled={busy || error === whatsapp.string.Unavailable || connected}
          />
        </label>
        <label>
          <span><Label label={whatsapp.string.AccessToken} /></span>
          <input
            class="waha-field"
            name="accessToken"
            type="password"
            bind:value={token}
            autocomplete="off"
            spellcheck="false"
            required={!connected}
            disabled={busy}
          />
        </label>
        {#if connected}<small><Label label={whatsapp.string.TokenHint} /></small>{/if}
        {#if webhook !== ''}
          <label>
            <span><Label label={whatsapp.string.Webhook} /></span>
            <input class="waha-field" aria-label="Webhook" value={webhook} readonly />
          </label>
        {/if}
        {#if error !== undefined}<p class="error" role="alert"><Label label={error} /></p>{/if}
        <div class="buttons">
          <Button label={whatsapp.string.Cancel} disabled={busy} on:click={() => dispatch('close')} />
          <Button
            label={connected ? whatsapp.string.Save : whatsapp.string.Connect}
            kind="primary"
            loading={busy}
            disabled={busy ||
              error === whatsapp.string.Unavailable ||
              !/^[0-9]+$/.test(phoneNumberId) ||
              !/^[0-9]+$/.test(wabaId) ||
              (!connected && token.trim() === '')}
            on:click={save}
          />
        </div>
      {:else if error !== undefined}
        <p role="alert"><Label label={error} /></p>
        <Button label={whatsapp.string.Cancel} on:click={() => dispatch('close')} />
      {/if}
    </form>
  </WahaControls>
</WorkSurface>

<style>
  .pair-code {
    display: block;
    margin-block: 0.6rem;
    font-size: 1.8rem;
    letter-spacing: 0.14em;
    color: var(--theme-heading);
  }
  .session-screen {
    display: block;
    max-width: 100%;
    max-height: 24rem;
    object-fit: contain;
    margin-top: 0.6rem;
  }
  .waha-qr {
    width: min(16rem, 100%);
    height: auto;
  }
  .whatsapp-connect {
    width: min(28rem, 90vw);
    padding: 1.5rem;
    border-radius: 0.75rem;
    background: var(--popup-bg-color);
    box-shadow: var(--popup-shadow);
  }
  h2 {
    margin: 0 0 1.5rem;
    font-size: 1.2rem;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-top: 1rem;
  }
  input {
    width: 100%;
    min-width: 0;
    padding: 0.6rem;
    border: 1px solid var(--theme-button-border);
    border-radius: 0.4rem;
    background: var(--theme-button-default);
    color: var(--theme-content-color);
  }
  small {
    display: block;
    margin-top: 0.5rem;
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 1rem;
    margin-top: 1.5rem;
  }
  .error {
    color: var(--theme-error-color);
    margin-top: 1rem;
  }
</style>
