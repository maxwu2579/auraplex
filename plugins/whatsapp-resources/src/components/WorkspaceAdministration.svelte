<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import WahaProfileAdmin from './WahaProfileAdmin.svelte'
  import { languageStore, Button, Label, ModernCheckbox, SearchInput, SettingTile } from '@hcengineering/ui'
  import { AccountRole, getCurrentAccount, type Class, type Doc, type Ref } from '@hcengineering/core'
  import contact, { formatName } from '@hcengineering/contact'
  import { getClient } from '@hcengineering/presentation'
  import whatsapp from '@hcengineering/whatsapp'
  import { onMount } from 'svelte'
  import AutomaticReplySettings from './AutomaticReplySettings.svelte'
  import Groups from './Groups.svelte'
  import WahaSessionControls from './WahaSessionControls.svelte'
  import WahaServiceStatus from './WahaServiceStatus.svelte'
  import WahaAttachment from './WahaAttachment.svelte'
  import { request } from '../api'

  interface Employee {
    id: string
    name: string
  }
  interface Settings {
    warning?: boolean
    wahaAddressConfigured?: boolean
    wahaKeyConfigured?: boolean
    webhookConfigured?: boolean
    blockPolicy?: 'owner' | 'staff'
    mediaLimitMb: number
    historyDays: number
    supervisors: string[]
    aiUrl?: string
    aiModel?: string
    aiKey?: string
    mailAddress?: string
    mailPassword?: string
    mailSmtpHost?: string
    mailSmtpPort?: number
    mailImapHost?: string
    mailImapPort?: number
    members?: Array<{ person: string, role: AccountRole }>
  }
  interface Conversation {
    channel: string
    name: string
    phone: string
    sendOn: number
  }
  interface Message extends Conversation {
    id: string
    direction: string
    content: string
    mediaId?: string
    mediaDeferred?: boolean
  }

  const owner = getCurrentAccount().role === AccountRole.Owner
  const s = whatsapp.string
  let serviceStatusVersion = 0
  let settings: Settings | undefined
  let section: 'settings' | 'supervision' | undefined
  let allowed = false
  let busy = false
  let error = false
  let saved = false
  let url = ''
  let blockPolicy: 'owner' | 'staff' = 'owner'
  let key = ''
  let aiUrl = ''
  let aiModel = ''
  let aiKey = ''
  let address = ''
  let password = ''
  let smtp = ''
  let smtpPort: number | undefined
  let imap = ''
  let imapPort: number | undefined
  let limit = 20
  let days = 0
  let supervisors = new Set<string>()
  let names = new Map<string, string>()
  let employees: Employee[] = []
  let employee = ''
  let conversations: Conversation[] = []
  let messages: Message[] = []
  let search: string | undefined
  let date = ''
  let chatName = ''

  onMount(() => {
    void request<{ allowed: boolean }>('supervision')
      .then((status) => {
        allowed = status.allowed
      })
      .catch(() => {})
  })

  // Each part opens from its own card on the integrations page.
  async function open (value: 'settings' | 'supervision'): Promise<void> {
    key = ''
    aiKey = ''
    password = ''
    saved = false
    section = value
    busy = true
    error = false
    try {
      if (value === 'settings') {
        settings = await request<Settings>('service-settings')
        url = ''
        blockPolicy = settings.blockPolicy ?? 'owner'
        aiUrl = settings.aiUrl ?? ''
        aiModel = settings.aiModel ?? ''
        address = settings.mailAddress ?? ''
        smtp = settings.mailSmtpHost ?? ''
        smtpPort = settings.mailSmtpPort
        imap = settings.mailImapHost ?? ''
        imapPort = settings.mailImapPort
        limit = settings.mediaLimitMb
        days = settings.historyDays
        supervisors = new Set(settings.supervisors)
        const people = await getClient().findAll(contact.mixin.Employee, {})
        names = new Map(
          people.flatMap((person) =>
            person.personUuid === undefined ? [] : [[person.personUuid, formatName(person.name)]]
          )
        )
        departments = await loadDepartments()
      } else {
        employees = await request<Employee[]>('supervision/employees')
      }
    } catch {
      error = true
    } finally {
      busy = false
    }
  }

  async function save (patch: object): Promise<void> {
    busy = true
    error = false
    saved = false
    try {
      settings = { ...(await request<Settings>('service-settings', 'POST', patch)), members: settings?.members }
      allowed = (await request<{ allowed: boolean }>('supervision')).allowed
      saved = true
    } catch {
      error = true
    } finally {
      key = ''
      aiKey = ''
      password = ''
      busy = false
    }
  }

  async function loadChat (channel?: string): Promise<void> {
    if (!employee) return
    error = false
    busy = true
    const params = new URLSearchParams({ employee })
    if (channel) params.set('channel', channel)
    if (date) {
      const day = new Date(date + 'T00:00:00').getTime()
      params.set('after', String(day))
      params.set('before', String(day + 86400000 - 1))
    }
    try {
      if (channel === undefined) {
        messages = []
        chatName = ''
        conversations = await request<Conversation[]>('supervision/messages?' + params.toString())
      } else {
        chatName = conversations.find((item) => item.channel === channel)?.name ?? ''
        messages = await request<Message[]>('supervision/messages?' + params.toString())
      }
    } catch {
      error = true
    } finally {
      busy = false
    }
  }

  // Departments live in the departments plugin (a mixin on hr departments); referenced by id to avoid a package cycle.
  const departmentAccess = 'departments:mixin:DepartmentAccess' as Ref<Class<Doc>>
  interface DepartmentRow {
    name: string
    archived?: boolean
    administrators?: string[]
    supervisors?: string[]
    employees?: string[]
    readers?: string[]
  }
  async function loadDepartments (): Promise<Array<{ name: string, members: string[] }>> {
    try {
      const rows = (await getClient().findAll(departmentAccess, {})) as unknown as DepartmentRow[]
      return rows
        .filter((row) => row.archived !== true)
        .map((row) => ({
          name: row.name,
          members: [
            ...new Set([
              ...(row.administrators ?? []),
              ...(row.supervisors ?? []),
              ...(row.employees ?? []),
              ...(row.readers ?? [])
            ])
          ]
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      return []
    }
  }
  let departments: Array<{ name: string, members: string[] }> = []
  let expanded = new Set<string>()
  const noDepartment = '\u0000none'
  $: roster = settings?.members?.map((member) => member.person) ?? []
  $: groups = [
    ...departments
      .map((group) => ({
        key: group.name,
        name: group.name,
        people: roster.filter((id) => group.members.includes(id))
      }))
      .filter((group) => group.people.length > 0),
    {
      key: noDepartment,
      name: '',
      people: roster.filter((id) => !departments.some((group) => group.members.includes(id)))
    }
  ]
    .filter((group) => group.people.length > 0)
    .map((group) => ({
      ...group,
      people: [...group.people].sort((a, b) => (names.get(a) ?? a).localeCompare(names.get(b) ?? b))
    }))
  function expand (key: string): void {
    if (expanded.has(key)) expanded.delete(key)
    else expanded.add(key)
    expanded = new Set(expanded)
  }

  // Service settings: each block (WhatsApp, card AI, mail) opens on click; all start closed.
  let openParts = new Set<string>()
  function part (name: string): void {
    if (openParts.has(name)) openParts.delete(name)
    else openParts.add(name)
    openParts = new Set(openParts)
  }

  function toggle (id: string): void {
    if (supervisors.has(id)) supervisors.delete(id)
    else supervisors.add(id)
    supervisors = new Set(supervisors)
  }
  $: zh = $languageStore === 'zh'
  $: term = search?.trim().toLocaleLowerCase() ?? ''
  $: matches = conversations.filter((row) => row.name.toLocaleLowerCase().includes(term) || row.phone.includes(term))
</script>

<SettingTile
  glyph="#"
  color="#25A35A"
  title={zh ? 'WhatsApp 群聊' : 'WhatsApp groups'}
  description={zh
    ? '查看 WhatsApp 群里的聊天记录，也可以在群里回复。主管还能查看员工所在的群。'
    : "Read and reply in WhatsApp groups. Supervisors can also see their staff's groups."}
>
  <Groups supervisor={allowed} expanded />
</SettingTile>
{#if owner}
  <SettingTile
    glyph="◷"
    color="#F2994A"
    title={zh ? 'WhatsApp 上班时间' : 'WhatsApp working hours'}
    description={zh
      ? '设定公司上班时间（周一到周五，新加坡时间）。下班后客户发来消息，系统按员工的设置自动回复。'
      : 'Company working hours (Monday to Friday, Singapore time). After hours, customers get the staff automatic reply.'}
  >
    <AutomaticReplySettings company />
  </SettingTile>
  <SettingTile
    glyph="⚙"
    color="#6B7280"
    title={zh ? '服务设置' : 'Service settings'}
    open={section === 'settings'}
    description={zh
      ? '连接 WhatsApp 服务、名片 AI 识别和公司邮箱，设置密钥和监督名单。一般只要设置一次。'
      : 'Connect the WhatsApp service, business card AI and company mailbox; keys and the supervision list. Usually set once.'}
    on:open={() => {
      void open('settings')
    }}
    on:close={() => {
      section = undefined
    }}
  >
    <section class="administration work-page work-controls">
      {#if settings === undefined}
        {#if busy}<p>{zh ? '正在读取…' : 'Loading…'}</p>{/if}
      {:else}
        {#key serviceStatusVersion}<WahaServiceStatus />{/key}
        <WahaSessionControls
          on:changed={() => {
            serviceStatusVersion++
          }}
        />
        <WahaProfileAdmin />
        <button
          type="button"
          class="part"
          on:click={() => {
            part('waha')
          }}><span>{openParts.has('waha') ? '▾' : '▸'}</span> WhatsApp (WAHA)</button
        >
        {#if openParts.has('waha')}<form
            class="work-panel"
            on:submit|preventDefault={() =>
              save({
                ...(url.trim() ? { wahaUrl: url.trim() } : {}),
                blockPolicy,
                mediaLimitMb: limit,
                historyDays: days,
                supervisors: [...supervisors],
                ...(key === '' ? {} : { wahaApiKey: key })
              })}
          >
            <label
              ><Label label={s.WahaAddress} /><input
                type="url"
                bind:value={url}
                placeholder={settings.wahaAddressConfigured
                  ? $languageStore === 'zh'
                    ? '已配置，留空保留'
                    : 'Configured. Leave blank to keep.'
                  : undefined}
              /></label
            >
            <label
              >{$languageStore === 'zh' ? '谁能拉黑' : 'Who can block contacts'}
              <select bind:value={blockPolicy}>
                <option value="owner"
                  >{$languageStore === 'zh' ? '仅 WhatsApp 管理员' : 'WhatsApp administrators only'}</option
                >
                <option value="staff">{$languageStore === 'zh' ? '所有员工' : 'All employees'}</option>
              </select>
            </label>
            <label
              ><Label label={s.WahaAdminKey} />
              <span
                >{#if settings.wahaKeyConfigured}••••{:else}<Label label={s.SecretUnset} />{/if}</span
              >
              <input type="password" bind:value={key} autocomplete="new-password" />
            </label>
            <Button label={s.ClearServiceKey} disabled={busy} on:click={() => save({ wahaApiKey: null })} />
            <label
              ><Label label={s.WahaWebhookKey} />
              {#if settings.webhookConfigured}••••{:else}<Label label={s.SecretUnset} />{/if}</label
            >
            <Button label={s.RotateWebhookKey} disabled={busy} on:click={() => save({ regenerateWebhook: true })} />
            <label><Label label={s.WahaMediaLimit} /><input type="number" min="1" max="100" bind:value={limit} /></label
            >
            <label><Label label={s.WahaHistoryDays} /><input type="number" min="0" max="90" bind:value={days} /></label>
            <h3><Label label={s.Supervision} /></h3>
            <div class="roster">
              {#each groups as group (group.key)}
                {@const chosen = group.people.filter((id) => supervisors.has(id)).length}
                <button
                  type="button"
                  class="group"
                  on:click={() => {
                    expand(group.key)
                  }}
                >
                  <span>{expanded.has(group.key) ? '▾' : '▸'}</span>
                  {#if group.key === noDepartment}<Label label={s.SupervisionNoDepartment} />{:else}{group.name}{/if}
                  <span class="count">{chosen} / {group.people.length}</span>
                </button>
                {#if expanded.has(group.key)}
                  <div class="people">
                    {#each group.people as person (person)}
                      <ModernCheckbox
                        label={names.get(person) ?? person}
                        checked={supervisors.has(person)}
                        disabled={busy}
                        on:change={() => {
                          toggle(person)
                        }}
                      />
                    {/each}
                  </div>
                {/if}
              {/each}
            </div>
            <Button
              label={s.Save}
              kind="primary"
              disabled={busy}
              on:click={() =>
                save({
                  ...(url.trim() ? { wahaUrl: url.trim() } : {}),
                  blockPolicy,
                  mediaLimitMb: limit,
                  historyDays: days,
                  supervisors: [...supervisors],
                  ...(key === '' ? {} : { wahaApiKey: key })
                })}
            />
          </form>{/if}
        <button
          type="button"
          class="part"
          on:click={() => {
            part('ai')
          }}><span>{openParts.has('ai') ? '▾' : '▸'}</span> <Label label={s.RecognizerService} /></button
        >
        {#if openParts.has('ai')}<form
            class="work-panel"
            on:submit|preventDefault={() =>
              save({ aiUrl: aiUrl || null, aiModel: aiModel || null, ...(aiKey === '' ? {} : { aiKey }) })}
          >
            <label><Label label={s.ServiceAddress} /><input type="url" bind:value={aiUrl} /></label>
            <label><Label label={s.ServiceModel} /><input bind:value={aiModel} /></label>
            <label
              ><Label label={s.ServiceSecret} />
              {#if settings.aiKey}{settings.aiKey}{:else}<Label label={s.SecretUnset} />{/if}
              <input type="password" bind:value={aiKey} autocomplete="new-password" />
            </label>
            <Button label={s.ClearServiceKey} disabled={busy} on:click={() => save({ aiKey: null })} />
            <Button
              label={s.Save}
              kind="primary"
              disabled={busy}
              on:click={() =>
                save({ aiUrl: aiUrl || null, aiModel: aiModel || null, ...(aiKey === '' ? {} : { aiKey }) })}
            />
          </form>{/if}
        <button
          type="button"
          class="part"
          on:click={() => {
            part('mail')
          }}><span>{openParts.has('mail') ? '▾' : '▸'}</span> <Label label={s.MailService} /></button
        >
        {#if openParts.has('mail')}<form class="work-panel" on:submit|preventDefault={() => save({})}>
            <label><Label label={s.MailAccount} /><input type="email" bind:value={address} /></label>
            <label
              ><Label label={s.MailPassword} />
              {#if settings.mailPassword}{settings.mailPassword}{:else}<Label label={s.SecretUnset} />{/if}
              <input type="password" bind:value={password} autocomplete="new-password" />
            </label>
            <Button label={s.ClearServiceKey} disabled={busy} on:click={() => save({ mailPassword: null })} />
            <label><Label label={s.SmtpHost} /><input bind:value={smtp} /></label>
            <label><Label label={s.SmtpPort} /><input type="number" min="1" max="65535" bind:value={smtpPort} /></label>
            <label><Label label={s.ImapHost} /><input bind:value={imap} /></label>
            <label><Label label={s.ImapPort} /><input type="number" min="1" max="65535" bind:value={imapPort} /></label>
            <Button
              label={s.Save}
              kind="primary"
              disabled={busy}
              on:click={() =>
                save({
                  mailAddress: address || null,
                  mailSmtpHost: smtp || null,
                  mailSmtpPort: smtpPort ?? null,
                  mailImapHost: imap || null,
                  mailImapPort: imapPort ?? null,
                  ...(password === '' ? {} : { mailPassword: password })
                })}
            />
          </form>{/if}
        {#if saved}<p role="status"><Label label={settings.warning ? s.ServiceSavedWarning : s.ServiceSaved} /></p>{/if}
      {/if}
      {#if error}<p role="alert"><Label label={s.Failed} /></p>{/if}
    </section>
  </SettingTile>
{/if}
{#if allowed}
  <SettingTile
    glyph="◉"
    color="#9B51E0"
    title={zh ? 'WhatsApp 监督' : 'WhatsApp supervision'}
    open={section === 'supervision'}
    description={zh
      ? '选一个员工和日期，查看这位员工和客户的 WhatsApp 聊天记录。'
      : 'Pick an employee and a date to read their WhatsApp chats with customers.'}
    on:open={() => {
      void open('supervision')
    }}
    on:close={() => {
      section = undefined
    }}
  >
    <section class="administration work-page work-controls">
      {#if section === 'supervision'}
        <label
          ><Label label={s.ChooseEmployee} />
          <select bind:value={employee} on:change={() => loadChat()}>
            <option value="">—</option>
            {#each employees as person (person.id)}<option value={person.id}>{person.name}</option>{/each}
          </select>
        </label>
        <label
          ><Label label={s.SupervisionDate} /><input
            type="date"
            bind:value={date}
            on:change={() => loadChat()}
          /></label
        >
        <SearchInput bind:value={search} placeholder={s.SupervisionSearch} />
        <div class="conversations">
          {#each matches as conversation (conversation.channel)}
            <Button disabled={busy} on:click={() => loadChat(conversation.channel)}>
              <span slot="content">{conversation.name} · {conversation.phone}</span>
            </Button>
          {/each}
        </div>
        {#if chatName}<h3>{chatName}</h3>{/if}
        {#each messages as message (message.id)}
          <article>
            <Label label={message.direction === 'outgoing' ? s.Sent : s.Messages} />
            · <time>{new Date(message.sendOn).toLocaleString()}</time>
            <p>{message.content}</p>
            {#if message.mediaId && employee}
              <WahaAttachment
                mediaId={message.mediaId}
                deferred={message.mediaDeferred ?? false}
                scope={{ employee, channel: message.channel }}
              />
            {/if}
          </article>
        {/each}
      {/if}
      {#if error}<p role="alert"><Label label={s.Failed} /></p>{/if}
    </section>
  </SettingTile>
{/if}

<style>
  .administration {
    padding: var(--spacing-1);
    color: var(--theme-content-color);
  }
  form {
    padding: var(--theme-card-padding);
  }
  form,
  .roster,
  label {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--spacing-1);
  }
  .conversations {
    display: flex;
    flex-wrap: wrap;
    gap: var(--spacing-1);
  }
  input,
  select {
    max-width: 100%;
    color: var(--theme-content-color);
    background: var(--theme-popup-color);
    border: 1px solid var(--theme-divider-color);
  }
  .roster {
    width: 100%;
  }
  .group {
    display: flex;
    align-items: center;
    gap: var(--spacing-1);
    padding: 0.3rem 0;
    background: none;
    border: none;
    color: inherit;
    cursor: pointer;
    font-weight: 500;
  }
  .count {
    opacity: 0.6;
    font-weight: 400;
  }
  .part {
    display: flex;
    align-items: center;
    gap: var(--spacing-1);
    width: 100%;
    margin-top: var(--spacing-2);
    padding: 0.5rem 0;
    background: none;
    border: none;
    border-bottom: 1px solid var(--theme-divider-color);
    color: var(--theme-caption-color);
    cursor: pointer;
    font-size: 1rem;
    font-weight: 600;
    text-align: left;
  }
  .people {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(10rem, 100%), 1fr));
    gap: var(--spacing-1) var(--spacing-2);
    width: 100%;
    padding: 0 0 var(--spacing-1) 1.2rem;
  }
  article {
    border-bottom: 1px solid var(--theme-divider-color);
    padding-block: var(--spacing-1);
    overflow-wrap: anywhere;
  }
</style>
