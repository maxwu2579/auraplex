<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { ensureEmployeeForPerson } from '@hcengineering/contact'
  import { AccountRole, getCurrentAccount, type AccountUuid } from '@hcengineering/core'
  import platform, { PlatformError } from '@hcengineering/platform'
  import { getClient, uiContext } from '@hcengineering/presentation'
  import { languageStore } from '@hcengineering/ui'
  import { createEventDispatcher } from 'svelte'
  import { getAccountClient } from '../utils'

  /** Super admins open accounts for employees here: name, sign-in name and first password. No email is needed. */
  export let teams: Array<{ id: string, name: string }>
  export let addEmployee: (uuid: AccountUuid, id: string) => Promise<void>
  /** Someone who needs a new password. */
  export let reset: { uuid: AccountUuid, name: string, loginName: string } | undefined

  const accounts = getAccountClient()
  const workspace = getClient()
  const me = getCurrentAccount()
  const dispatch = createEventDispatcher<{ created: { uuid: AccountUuid, role: AccountRole } }>()
  $: L = (zh: string, en: string): string => ($languageStore === 'zh' ? zh : en)

  let open = false
  let name = ''
  let loginName = ''
  let password = ''
  let role: AccountRole.User | AccountRole.Maintainer = AccountRole.User
  let team = ''
  let busy = false
  let error = ''
  /** Shown once, so it can be given to the employee. */
  let made: { name: string, loginName: string, password: string, warning: string } | undefined
  let copied = false

  $: if (reset !== undefined) startReset()
  function startReset (): void {
    open = false
    made = undefined
    error = ''
    password = ''
  }
  $: cleanName = loginName.trim().toLowerCase()
  $: nameOk = /^[a-z0-9][a-z0-9._-]{2,31}$/.test(cleanName)
  $: ready = password.length >= 8 && (reset !== undefined || (name.trim() !== '' && nameOk))

  /** Easy to read aloud: no letters or digits that look alike. */
  function suggest (): void {
    const signs = 'abcdefghjkmnpqrstuvwxyz23456789'
    const pick: string[] = []
    while (pick.length < 10) {
      const value = crypto.getRandomValues(new Uint8Array(1))[0]
      if (value < signs.length * 8) pick.push(signs[value % signs.length])
    }
    password = pick.join('')
  }
  function close (): void {
    open = false
    reset = undefined
    made = undefined
    error = ''
    copied = false
    name = loginName = password = team = ''
    role = AccountRole.User
  }
  function explain (err: unknown): string {
    const code = err instanceof PlatformError ? err.status.code : undefined
    if (code === platform.status.AccountAlreadyExists) {
      return L('这个登录账号已经有人用了，请换一个。', 'This username is taken, please choose another.')
    }
    if (code === platform.status.Forbidden) {
      return L('只有超级管理员可以做这个操作。', 'Only a super admin can do this.')
    }
    return L('没有成功，请检查内容再试。', 'That did not work. Check the details and try again.')
  }
  async function save (): Promise<void> {
    if (busy || !ready) return
    busy = true
    error = ''
    copied = false
    try {
      if (reset !== undefined) {
        await accounts.resetStaffPassword(reset.uuid, password)
        made = { name: reset.name, loginName: reset.loginName, password, warning: '' }
        return
      }
      const {
        person,
        email,
        role: given
      } = await accounts.createStaffAccount({ loginName: cleanName, password, name: name.trim(), role })
      const uuid = person.uuid as AccountUuid
      let warning = ''
      try {
        const account = {
          uuid,
          role: given,
          primarySocialId: email._id,
          socialIds: [email._id],
          fullSocialIds: [email]
        }
        const employee = await ensureEmployeeForPerson(uiContext, me, account, workspace, [email], person)
        if (!employee) throw new Error('Employee unavailable')
        if (team !== '') await addEmployee(uuid, team)
      } catch {
        warning = L(
          '账号已经开好，但是部门没有设置成功，请在下面的名单里设置。',
          'The account is ready, but the department was not set. Please set it in the list below.'
        )
      }
      dispatch('created', { uuid, role: given })
      made = { name: name.trim(), loginName: cleanName, password, warning }
    } catch (err) {
      error = explain(err)
    } finally {
      busy = false
    }
  }
  async function copy (): Promise<void> {
    if (made === undefined) return
    const text = `${window.location.origin}\n${L('账号', 'Username')}: ${made.loginName}\n${L('密码', 'Password')}: ${made.password}`
    try {
      await navigator.clipboard.writeText(text)
      copied = true
    } catch {
      error = L('这个浏览器不能自动复制，请手动抄下来。', 'This browser cannot copy, please write it down.')
    }
  }
</script>

<div class="staff">
  {#if !open && reset === undefined}
    <button
      type="button"
      class="main"
      on:click={() => {
        open = true
      }}>{L('＋ 开员工账号', '＋ New staff account')}</button
    >
  {:else}
    <form on:submit|preventDefault={save} autocomplete="off">
      <h3>
        {reset !== undefined
          ? L(`重设 ${reset.name} 的密码`, `Reset the password of ${reset.name}`)
          : L('开员工账号', 'New staff account')}
      </h3>
      {#if made !== undefined}
        <p>
          {L(
            '可以了。密码只显示这一次，请现在交给员工，之后员工可以在设置里自己改。',
            'Done. The password is shown only this once. Give it to the employee now; they can change it in their settings.'
          )}
        </p>
        <dl>
          <dt>{L('姓名', 'Name')}</dt>
          <dd>{made.name}</dd>
          <dt>{L('登录账号', 'Username')}</dt>
          <dd>{made.loginName}</dd>
          <dt>{L('密码', 'Password')}</dt>
          <dd>{made.password}</dd>
        </dl>
        {#if made.warning !== ''}<p class="error">{made.warning}</p>{/if}
        {#if error !== ''}<p class="error" role="alert">{error}</p>{/if}
        <div class="buttons">
          <button type="button" class="main" on:click={copy}
            >{copied ? L('已复制', 'Copied') : L('复制账号和密码', 'Copy username and password')}</button
          >
          <button type="button" on:click={close}>{L('完成', 'Done')}</button>
        </div>
      {:else}
        <div class="fields">
          {#if reset === undefined}
            <label>{L('姓名', 'Name')}<input bind:value={name} maxlength="80" disabled={busy} /></label>
            <label
              >{L('登录账号', 'Username')}<input
                bind:value={loginName}
                maxlength="32"
                autocapitalize="none"
                spellcheck="false"
                autocomplete="off"
                placeholder="xiaoli"
                disabled={busy}
              /></label
            >
          {/if}
          <label
            >{L('密码（至少 8 位）', 'Password (8 or more characters)')}
            <span class="password"
              ><input
                bind:value={password}
                maxlength="200"
                autocapitalize="none"
                spellcheck="false"
                autocomplete="off"
                disabled={busy}
              />
              <button type="button" disabled={busy} on:click={suggest}>{L('随机', 'Random')}</button></span
            ></label
          >
          {#if reset === undefined}
            <label
              >{L('公司角色', 'Company role')}<select bind:value={role} disabled={busy}>
                <option value={AccountRole.User}>{L('员工', 'Staff')}</option><option value={AccountRole.Maintainer}
                  >{L('公司管理员', 'Company admin')}</option
                ></select
              ></label
            >
            <label
              >{L('部门（可以以后再设）', 'Department (optional)')}<select bind:value={team} disabled={busy}>
                <option value="">{L('先不设', 'None yet')}</option>{#each teams as it (it.id)}<option value={it.id}
                    >{it.name}</option
                  >{/each}</select
              ></label
            >
          {/if}
        </div>
        {#if reset === undefined && cleanName !== '' && !nameOk}<p class="error">
            {L(
              '登录账号用 3 到 32 个小写英文字母、数字、点、横线或下划线，开头要是字母或数字。',
              'Use 3 to 32 lowercase letters, digits, dots, hyphens or underscores, starting with a letter or digit.'
            )}
          </p>{/if}
        {#if error !== ''}<p class="error" role="alert">{error}</p>{/if}
        <div class="buttons">
          <button type="submit" class="main" disabled={busy || !ready}
            >{busy
              ? L('请稍等', 'Please wait')
              : reset !== undefined
                ? L('重设密码', 'Reset password')
                : L('开账号', 'Create account')}</button
          >
          <button type="button" disabled={busy} on:click={close}>{L('取消', 'Cancel')}</button>
        </div>
      {/if}
    </form>
  {/if}
</div>

<style>
  .staff {
    flex-shrink: 0;
    padding: 0.75rem 0.75rem 0;
    color: var(--theme-text);
  }
  form {
    display: grid;
    gap: 0.75rem;
    max-width: 60rem;
    max-height: 60vh;
    overflow: auto;
    padding: 1rem;
    background: var(--theme-surface);
    border: 1px solid var(--theme-line);
    border-radius: 0.75rem;
  }
  h3,
  p,
  dl {
    margin: 0;
  }
  h3 {
    color: var(--theme-heading);
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(15rem, 100%), 1fr));
    gap: 0.75rem;
  }
  label {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
    color: var(--theme-muted);
  }
  .password {
    display: flex;
    gap: 0.4rem;
  }
  input,
  select,
  button {
    min-height: 2.5rem;
    box-sizing: border-box;
    padding: 0.4rem 0.7rem;
    color: var(--theme-heading);
    background: var(--theme-surface);
    border: 1px solid var(--theme-control-border);
    border-radius: 0.4rem;
  }
  input,
  select {
    width: 100%;
    min-width: 0;
  }
  dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.4rem 1rem;
  }
  dt {
    color: var(--theme-muted);
  }
  dd {
    margin: 0;
    color: var(--theme-heading);
    font-weight: 600;
    overflow-wrap: anywhere;
    user-select: text;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  button {
    flex: none;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .main {
    background: var(--theme-accent);
    border-color: var(--theme-accent);
    color: var(--theme-on-accent);
  }
  .error {
    color: var(--theme-overdue);
  }
</style>
