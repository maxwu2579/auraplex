<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import core, { AccountRole, getCurrentAccount, type DocumentUpdate } from '@hcengineering/core'
  import departments, {
    singaporeClock,
    taskDayMs,
    type DepartmentAccess,
    type TvCard,
    type TvCardKind,
    type TvCardLine,
    type TvSettings
  } from '@hcengineering/departments'
  import hr from '@hcengineering/hr'
  import { getMetadata } from '@hcengineering/platform'
  import presentation, { createQuery, departmentModuleLevel, getClient } from '@hcengineering/presentation'
  import { Breadcrumb, Header, languageStore } from '@hcengineering/ui'

  const client = getClient()
  const me = getCurrentAccount()
  const owner = me.role === AccountRole.Owner
  $: L = (zhText: string, enText: string): string => ($languageStore === 'zh' ? zhText : enText)

  let depts: DepartmentAccess[] = []
  createQuery().query(hr.class.Department, {}, (docs) => {
    depts = docs.flatMap((it) => client.getHierarchy().asIf(it, departments.mixin.DepartmentAccess) ?? [])
  })
  $: canEdit =
    $departmentModuleLevel('orders') === 'edit' &&
    (owner || depts.some((it) => !it.archived && it.administrators.includes(me.uuid)))

  let settings: TvSettings | undefined
  let loaded = false
  let form = { welcome: '', subtitle: '', sideTitle: '', images: [] as string[], language: 'zh' as 'zh' | 'en' }
  let baseline = ''
  $: dirty = baseline !== '' && JSON.stringify(form) !== baseline
  let cards: TvCard[] = []
  let busy = false
  let error = ''
  let notice = ''
  let code = ''

  createQuery().query(departments.class.TvSettings, { _id: departments.ids.TvSettings }, (docs) => {
    settings = docs[0]
    loaded = true
    // Keep what is being typed when someone else saves.
    if (baseline === '' || JSON.stringify(form) === baseline) {
      form = {
        welcome: settings?.welcome ?? '',
        subtitle: settings?.subtitle ?? '',
        sideTitle: settings?.sideTitle ?? '',
        images: [...(settings?.images ?? [])],
        language: settings?.language ?? 'zh'
      }
      baseline = JSON.stringify(form)
    }
  })
  createQuery().query(departments.class.TvCard, {}, (docs) => {
    cards = docs
  })

  async function run (work: () => Promise<void>, done = ''): Promise<boolean> {
    if (busy) return false
    busy = true
    error = ''
    notice = ''
    try {
      await work()
      notice = done
      return true
    } catch {
      error = L('没有保存成功，请重试。', 'Could not save. Please try again.')
      return false
    } finally {
      busy = false
    }
  }
  async function saveSettings (values: DocumentUpdate<TvSettings>): Promise<void> {
    const ops = client.apply('tv-settings')
    if (settings === undefined) {
      // The key is only sent to super admins, so it is written on its own and the rest reaches everyone.
      const { key: secret, ...rest } = values as Partial<TvSettings>
      ops.notMatch(departments.class.TvSettings, { _id: departments.ids.TvSettings })
      await ops.createDoc(departments.class.TvSettings, core.space.Workspace, rest, departments.ids.TvSettings)
      if (secret !== undefined) {
        await ops.updateDoc(departments.class.TvSettings, core.space.Workspace, departments.ids.TvSettings, {
          key: secret
        })
      }
    } else await ops.update(settings, values)
    if (!(await ops.commit()).result) throw new Error('refused')
  }
  async function saveForm (): Promise<void> {
    const sent = JSON.stringify(form)
    if (
      await run(
        async () => {
          await saveSettings({ ...form })
        },
        L('已保存，电视会在 20 秒内更新。', 'Saved. The TV updates within 20 seconds.')
      )
    ) {
      baseline = sent
    }
  }

  // Pictures are shrunk here, so the TV needs no access to stored files.
  async function pickImage (event: Event, index: number): Promise<void> {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (file === undefined) return
    error = ''
    try {
      const bitmap = await createImageBitmap(file)
      let data = ''
      for (let height = 232; height >= 58; height = height / 2) {
        const scale = Math.min(1, height / bitmap.height, (height * 1.7) / bitmap.width)
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(bitmap.width * scale))
        canvas.height = Math.max(1, Math.round(bitmap.height * scale))
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        data = canvas.toDataURL('image/png')
        if (data.length <= 150_000) break
      }
      if (data.length > 150_000) throw new Error('too large')
      const next = [...form.images]
      next[Math.min(index, next.length)] = data
      form = { ...form, images: next }
    } catch {
      error = L('这张图片打不开，请换一张 PNG 或 JPG。', 'This picture cannot be opened. Please use a PNG or JPG.')
    }
  }

  // The link: super admins make, replace or switch it off.
  $: key = settings?.key ?? ''
  $: tvLink =
    key === '' ? '' : `${window.location.origin}/tv#${getMetadata(presentation.metadata.WorkspaceUuid) ?? ''}/${key}`
  const newKey = (): string =>
    Array.from(crypto.getRandomValues(new Uint8Array(24)), (it) => it.toString(16).padStart(2, '0')).join('')
  async function setKey (value: string): Promise<void> {
    if (
      key !== '' &&
      !window.confirm(L('现在连着的电视都会断开，要继续吗？', 'All connected TVs will be disconnected. Continue?'))
    ) {
      return
    }
    await run(
      async () => {
        await saveSettings({ key: value })
      },
      value === '' ? L('电视链接已停用。', 'The TV link is off.') : L('电视链接已生成。', 'The TV link is ready.')
    )
  }
  async function connectTv (): Promise<void> {
    if (busy || !/^\d{6}$/.test(code)) return
    busy = true
    error = ''
    notice = ''
    try {
      const res = await fetch('/tv-api/claim', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + (getMetadata(presentation.metadata.Token) ?? ''),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ code, key })
      })
      if (res.ok) {
        notice = L('电视已连接。', 'The TV is connected.')
        code = ''
      } else if (res.status === 429) {
        error = L('试了太多次，请 10 分钟后再试。', 'Too many tries. Please wait 10 minutes.')
      } else if (res.status === 404) {
        error = L(
          '号码不对或已经过期，请看电视上现在的号码。',
          'Wrong or expired code. Please check the code on the TV.'
        )
      } else error = L('没有连接成功，请重试。', 'Could not connect. Please try again.')
    } catch {
      error = L('没有连接成功，请重试。', 'Could not connect. Please try again.')
    } finally {
      busy = false
    }
  }

  // Cards
  const kinds: TvCardKind[] = ['pickup', 'delivery', 'notice', 'custom']
  $: kindName = {
    pickup: L('来提货', 'Pickup'),
    delivery: L('来送货', 'Delivery'),
    notice: L('注意事项', 'Notice'),
    custom: L('自定义', 'Custom')
  }
  interface Draft {
    doc?: TvCard
    kind: TvCardKind
    title: string
    text: string
    lines: TvCardLine[]
    date: string
    time: string
  }
  let draft: Draft | undefined
  // Times are Singapore time, like the order countdowns.
  function edit (kind: TvCardKind, doc?: TvCard): void {
    const clock = doc?.at != null ? singaporeClock(doc.at) : undefined
    const truck = kind === 'pickup' || kind === 'delivery'
    draft = {
      doc,
      kind,
      title: doc?.title ?? (kind === 'notice' ? L('注意事项', 'Notice') : ''),
      text: doc?.text ?? '',
      // The usual rows of a truck to start with; every row can be renamed, removed or added to.
      lines:
        doc?.lines?.map((it) => ({ ...it })) ??
        (doc === undefined && truck
          ? [kindName[kind], L('负责人', 'In charge'), L('车牌', 'Plate')].map((label) => ({ label, value: '' }))
          : []),
      date: clock?.date ?? (doc === undefined && truck ? singaporeClock(Date.now()).date : ''),
      time: clock?.time ?? ''
    }
    error = ''
    notice = ''
  }
  $: draftTruck = draft?.kind === 'pickup' || draft?.kind === 'delivery'
  async function saveCard (): Promise<void> {
    if (draft === undefined) return
    const { doc, kind, date, time } = draft
    if (draft.title.trim() === '') {
      error = draftTruck ? L('请填公司名字。', 'Please enter the company.') : L('请填标题。', 'Please enter a title.')
      return
    }
    if ((date === '') !== (time === '') || (draftTruck && time === '')) {
      error = L('请把日期和时间都填上。', 'Please enter both the date and the time.')
      return
    }
    const at = date === '' ? undefined : Date.parse(`${date}T${time}:00+08:00`)
    // A row without a value is not shown, so it is not stored either.
    const lines = draft.lines
      .map((it) => ({ label: it.label.trim(), value: it.value.trim() }))
      .filter((it) => it.value !== '')
    const values = { kind, title: draft.title.trim(), text: draft.text.trim(), lines }
    const saved = await run(
      async () => {
        if (doc === undefined) {
          await client.createDoc(departments.class.TvCard, core.space.Workspace, {
            ...values,
            ...(at !== undefined ? { at } : {}),
            status: 'waiting'
          })
        } else {
          // A new time means it is expected again.
          await client.update(doc, {
            ...values,
            at: (at ?? null) as any,
            ...(at !== doc.at ? { status: 'waiting' } : {})
          })
        }
      },
      L('已保存，电视会在 20 秒内更新。', 'Saved. The TV updates within 20 seconds.')
    )
    if (saved) draft = undefined
  }
  async function setStatus (card: TvCard, status: TvCard['status']): Promise<void> {
    await run(async () => {
      await client.update(card, { status })
    })
  }
  async function removeCard (card: TvCard): Promise<void> {
    if (!window.confirm(L(`删除"${card.title}"？`, `Delete "${card.title}"?`))) return
    if (
      (await run(async () => {
        await client.remove(card)
      })) &&
      draft?.doc?._id === card._id
    ) {
      draft = undefined
    }
  }
  $: sorted = [...cards].sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
  $: today = singaporeClock(Date.now()).end
  function place (card: TvCard, end: number, text: typeof L): string {
    if (card.status === 'left') return text('已离开，不显示', 'Left, hidden')
    if (card.at == null) return text('一直显示', 'Always shown')
    const day = singaporeClock(card.at).end
    if (day < end) return text('已过去，不显示', 'Past, hidden')
    if (day > end) {
      return day - end === taskDayMs ? text('明天显示', 'Shown tomorrow') : text('到那天才显示', 'Shown on that day')
    }
    return card.status === 'arrived' ? text('已到', 'Arrived') : text('正在显示', 'On screen')
  }
</script>

<Header adaptive={'disabled'}><Breadcrumb label={departments.string.TvScreen} size={'large'} isCurrent /></Header>
<div class="tv">
  {#if notice !== ''}<p class="ok" role="status">{notice}</p>{/if}
  {#if error !== ''}<p class="err" role="alert">{error}</p>{/if}

  <section>
    <h2>{L('连接电视', 'Connect a TV')}</h2>
    {#if !loaded}
      <p class="hint">…</p>
    {:else if !owner}
      <p class="hint">
        {L(
          '电视由超级管理员连接。这里可以改电视上显示的内容。',
          'A super admin connects the TV. What it shows can be changed below.'
        )}
      </p>
    {:else if key === ''}
      <p class="hint">
        {L(
          '还没有电视链接。生成以后，电视不用登录就能看，只能看不能改。',
          'There is no TV link yet. With a link, a TV shows the screen without signing in. It can only show, not change anything.'
        )}
      </p>
      {#if canEdit}<div class="row">
          <button class="main" disabled={busy} on:click={() => setKey(newKey())}
            >{L('生成电视链接', 'Create the TV link')}</button
          >
        </div>{/if}
    {:else}
      <p class="hint">
        {L(
          '在电视的浏览器打开下面的网址，电视会显示 6 位号码，填到这里就连上了。',
          'Open this address in the browser of the TV. It shows a 6-digit code; enter it here.'
        )}
      </p>
      <div class="row">
        <code>{window.location.origin}/tv</code>
        {#if canEdit}
          <input
            class="code"
            bind:value={code}
            inputmode="numeric"
            maxlength="6"
            placeholder="000000"
            aria-label={L('电视上的号码', 'Code on the TV')}
          />
          <button class="main" disabled={busy || !/^\d{6}$/.test(code)} on:click={connectTv}
            >{L('连接', 'Connect')}</button
          >
        {/if}
        <a href={tvLink} target="_blank" rel="noopener noreferrer">{L('在这台电脑打开', 'Open on this computer')}</a>
      </div>
      {#if canEdit}
        <div class="row">
          <button disabled={busy} on:click={() => setKey(newKey())}>{L('换新链接', 'Replace the link')}</button>
          <button class="danger" disabled={busy} on:click={() => setKey('')}
            >{L('停用链接', 'Switch off the link')}</button
          >
        </div>
      {/if}
      <p class="hint">
        {L(
          '电视上不显示客户名字和价钱。但订单名称会显示，所以不要把客户名字写在订单名称里。',
          'Customers and prices are not shown. Order titles are, so keep customer names out of them.'
        )}
      </p>
    {/if}
  </section>

  <section>
    <h2>{L('欢迎标语', 'Welcome line')}</h2>
    <fieldset disabled={!canEdit || busy}>
      <label
        >{L('大标语', 'Main line')}<input
          bind:value={form.welcome}
          maxlength="80"
          placeholder={L('例如：欢迎 ABC 公司莅临参观', 'For example: Welcome, ABC Company')}
        /></label
      >
      <label>{L('小字', 'Small line')}<input bind:value={form.subtitle} maxlength="120" /></label>
      <label
        >{L('右边的标题', 'Heading on the right')}<input
          bind:value={form.sideTitle}
          maxlength="40"
          placeholder={L('今日安排', 'Today')}
        /></label
      >
      <label
        >{L('电视语言', 'TV language')}<select bind:value={form.language}
          ><option value="zh">中文</option><option value="en">English</option></select
        ></label
      >
      <div class="row">
        <span>{L('小图片（最多 2 张，在标语两边）', 'Small pictures (up to 2, beside the line)')}</span>
        {#each form.images as image, i (i)}
          <span class="pic"
            ><img src={image} alt="" />
            {#if canEdit}<button
                aria-label={L('删除图片', 'Remove picture')}
                on:click={() => {
                  form = { ...form, images: form.images.filter((_, k) => k !== i) }
                }}>×</button
              >{/if}</span
          >
        {/each}
        {#if canEdit && form.images.length < 2}
          <label class="file"
            >＋ {L('加图片', 'Add picture')}<input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              on:change={(event) => pickImage(event, form.images.length)}
            /></label
          >
        {/if}
      </div>
      {#if canEdit}<button class="main" disabled={busy || !dirty} on:click={saveForm}>{L('保存', 'Save')}</button>{/if}
    </fieldset>
  </section>

  <section>
    <h2>{L('右边的卡片', 'Cards on the right')}</h2>
    {#if canEdit}
      <div class="row">
        {#each kinds as kind}<button
            disabled={busy}
            on:click={() => {
              edit(kind)
            }}>＋ {kindName[kind]}</button
          >{/each}
      </div>
    {/if}
    {#if draft !== undefined && canEdit}
      <div class="draft">
        <strong>{kindName[draft.kind]}</strong>
        <label
          >{draftTruck ? L('公司', 'Company') : L('标题', 'Title')}<input
            bind:value={draft.title}
            maxlength="60"
          /></label
        >
        {#if !draftTruck || draft.text !== ''}<label
            >{L('内容', 'Text')}<textarea bind:value={draft.text} maxlength="300" rows="2" /></label
          >{/if}
        {#each draft.lines as line, i (i)}
          <div class="line">
            <input
              bind:value={line.label}
              maxlength="20"
              placeholder={L('左边，例如：负责人', 'Left, e.g. In charge')}
              aria-label={L('左边的字', 'Left text')}
            />
            <input
              bind:value={line.value}
              maxlength="120"
              placeholder={L('右边，例如：小王', 'Right, e.g. Ann')}
              aria-label={L('右边的字', 'Right text')}
            />
            <button
              aria-label={L('删除这一行', 'Remove this row')}
              on:click={() => {
                if (draft !== undefined) draft = { ...draft, lines: draft.lines.filter((_, k) => k !== i) }
              }}>×</button
            >
          </div>
        {/each}
        <div class="row">
          <button
            disabled={busy || draft.lines.length >= 10}
            on:click={() => {
              if (draft !== undefined) draft = { ...draft, lines: [...draft.lines, { label: '', value: '' }] }
            }}>＋ {L('加一行', 'Add a row')}</button
          >
        </div>
        <label
          >{draftTruck ? L('几点到', 'Arrives at') : L('时间（可不填）', 'Time (optional)')}
          <span class="row"
            ><input type="date" bind:value={draft.date} /><input type="time" bind:value={draft.time} /></span
          ></label
        >
        {#if !draftTruck}<p class="hint">
            {L(
              '填了时间：只在那天显示，并且倒计时。不填：一直显示，直到删除。',
              'With a time it shows on that day only, with a countdown. Without one it stays until deleted.'
            )}
          </p>{/if}
        <div class="row">
          <button class="main" disabled={busy} on:click={saveCard}>{L('保存', 'Save')}</button>
          <button
            disabled={busy}
            on:click={() => {
              draft = undefined
            }}>{L('取消', 'Cancel')}</button
          >
        </div>
      </div>
    {/if}
    {#each sorted as card (card._id)}
      <div class="card">
        <div>
          <strong>{card.title}</strong>
          <span class="hint"
            >{kindName[card.kind]}{#if card.at != null}
              · {singaporeClock(card.at).date} {singaporeClock(card.at).time}{/if} · {place(card, today, L)}</span
          >
          {#if card.text}<p>{card.text}</p>{/if}
          {#each card.lines ?? [] as line}<p class="hint">
              {line.label}{line.label !== '' ? L('：', ': ') : ''}{line.value}
            </p>{/each}
        </div>
        {#if canEdit}
          <div class="row">
            {#if card.kind === 'pickup' || card.kind === 'delivery'}
              {#if card.status !== 'arrived' && card.status !== 'left'}<button
                  disabled={busy}
                  on:click={() => setStatus(card, 'arrived')}>{L('已到', 'Arrived')}</button
                >{/if}
              {#if card.status === 'arrived'}<button disabled={busy} on:click={() => setStatus(card, 'left')}
                  >{L('已离开', 'Left')}</button
                >{/if}
              {#if card.status === 'arrived' || card.status === 'left'}<button
                  disabled={busy}
                  on:click={() => setStatus(card, 'waiting')}>{L('还没到', 'Not here yet')}</button
                >{/if}
            {/if}
            <button
              disabled={busy}
              on:click={() => {
                edit(card.kind, card)
              }}>{L('编辑', 'Edit')}</button
            >
            <button class="danger" disabled={busy} on:click={() => removeCard(card)}>{L('删除', 'Delete')}</button>
          </div>
        {/if}
      </div>
    {:else}
      <p class="hint">{L('还没有卡片。', 'No cards yet.')}</p>
    {/each}
  </section>
</div>

<style>
  .tv {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1rem 1.25rem;
    overflow: auto;
    height: 100%;
  }
  section {
    display: grid;
    gap: 0.75rem;
    padding: 1rem;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.5rem;
    flex: none;
  }
  h2 {
    margin: 0;
    font-size: 1rem;
    color: var(--theme-caption-color);
  }
  p {
    margin: 0;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  fieldset {
    display: grid;
    gap: 0.75rem;
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
    justify-items: start;
  }
  label {
    display: grid;
    grid-template-columns: 9rem minmax(0, 1fr);
    gap: 0.5rem;
    align-items: center;
    width: 100%;
    max-width: 44rem;
  }
  label.file {
    display: inline-block;
    width: auto;
    padding: 0.35rem 0.6rem;
    border: 1px dashed var(--theme-button-border);
    border-radius: 0.3rem;
    cursor: pointer;
  }
  label.file input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .line {
    display: grid;
    grid-template-columns: 9rem minmax(0, 1fr) auto;
    gap: 0.5rem;
    width: 100%;
    max-width: 44rem;
  }
  .draft {
    display: grid;
    gap: 0.6rem;
    padding: 0.8rem;
    border: 1px solid var(--theme-accent);
    border-radius: 0.5rem;
  }
  .card {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    justify-content: space-between;
    align-items: center;
    padding-top: 0.75rem;
    border-top: 1px solid var(--theme-divider-color);
  }
  .card > div:first-child {
    flex: 1 1 16rem;
    min-width: 0;
  }
  .pic {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }
  .pic img {
    height: 3.5rem;
    max-width: 7rem;
    background: #fff;
    border-radius: 0.3rem;
    padding: 0.2rem;
  }
  code {
    padding: 0.35rem 0.6rem;
    border-radius: 0.3rem;
    background: var(--theme-button-default);
    user-select: all;
  }
  .code {
    width: 7rem;
    letter-spacing: 0.2rem;
  }
  a {
    color: var(--theme-accent);
    text-decoration: none;
  }
  button,
  input,
  select,
  textarea {
    color: var(--theme-content-color);
    background: var(--theme-button-default);
    border: 1px solid var(--theme-button-border);
    padding: 0.35rem 0.6rem;
    border-radius: 0.3rem;
    font: inherit;
  }
  button {
    cursor: pointer;
  }
  button.main {
    background: var(--theme-accent);
    border-color: var(--theme-accent);
    color: var(--theme-on-accent, #fff);
  }
  button.danger {
    color: var(--theme-error-color);
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .hint {
    color: var(--theme-dark-color);
  }
  .err {
    color: var(--theme-error-color);
  }
  .ok {
    color: var(--theme-success-color);
  }
</style>
