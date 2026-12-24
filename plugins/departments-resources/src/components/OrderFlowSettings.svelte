<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import { Breadcrumb, Button, Header, Label, languageStore } from '@hcengineering/ui'
  import { translate } from '@hcengineering/platform'
  import { departmentModuleLevel, createQuery, getClient } from '@hcengineering/presentation'
  $: moduleCanEdit = $departmentModuleLevel('orders') === 'edit'
  import contact, { type Employee } from '@hcengineering/contact'
  import FlowEditor from './FlowEditor.svelte'
  import { draftStages, flowLabels, validDraft, type DraftStage } from './flow'
  import core, { AccountRole, generateId, getCurrentAccount, type Ref } from '@hcengineering/core'
  import departments, {
    addedFlows,
    flowKeys,
    flowId,
    isPreset,
    type FlowKey,
    type DepartmentAccess,
    type OrderFlow
  } from '@hcengineering/departments'
  import hr from '@hcengineering/hr'

  /**
   * The order flow every new order copies. Super admins change the stages (add, rename, reorder,
   * which department); a department admin only adds sub-steps to their own department's stage.
   * Orders already running keep the flow they started with.
   */
  const client = getClient()
  const hierarchy = client.getHierarchy()
  const me = getCurrentAccount()
  const owner = me.role === AccountRole.Owner

  let flow: OrderFlow | undefined
  let flows: OrderFlow[] = []
  let key: FlowKey | Ref<OrderFlow> = 'standard'
  // A flow being added: it has an id but is only stored on save.
  let adding = false
  let name = ''
  let copyKey: FlowKey | Ref<OrderFlow> = 'standard'
  $: L = (zhText: string, enText: string): string => ($languageStore === 'zh' ? zhText : enText)
  $: added = addedFlows(flows)
  let stages: DraftStage[] = []
  let baseline = ''
  $: dirty = adding || JSON.stringify([name, stages]) !== baseline
  let depts: DepartmentAccess[] = []
  let busy = false
  let error = ''
  let notice = ''
  let openStage = ''
  let staff: Employee[] = []
  createQuery().query(contact.mixin.Employee, { active: true }, (items) => {
    staff = items
  })

  function load (next: FlowKey | Ref<OrderFlow>): void {
    key = next
    flow = flows.find((doc) => doc._id === flowId(key))
    stages = draftStages(key, flows, $languageStore)
    name = flow?.name ?? ''
    adding = false
    baseline = JSON.stringify([name, stages])
    openStage = ''
    error = ''
    notice = ''
  }

  async function mayLeave (): Promise<boolean> {
    return !dirty || window.confirm(await translate(departments.string.FlowDiscard, {}, $languageStore))
  }
  async function switchTab (next: FlowKey | Ref<OrderFlow>): Promise<void> {
    if (key === next || busy || !(await mayLeave())) return
    load(next)
  }
  async function addFlow (): Promise<void> {
    if (busy || adding || !(await mayLeave())) return
    key = generateId<OrderFlow>()
    flow = undefined
    adding = true
    name = ''
    // The salesperson who takes the order runs the first stage, so a new flow starts with it.
    stages = draftStages('standard', [], $languageStore).slice(0, 1)
    openStage = ''
    error = ''
    notice = ''
  }
  async function copyFlow (): Promise<void> {
    if (stages.length > 1 && !window.confirm(await translate(departments.string.FlowDiscard, {}, $languageStore))) {
      return
    }
    stages = draftStages(copyKey, flows, $languageStore)
    openStage = ''
  }
  async function removeFlow (): Promise<void> {
    if (busy || flow === undefined || isPreset(key)) return
    if (
      !window.confirm(
        L(
          `删除流程"${flow.name ?? ''}"？已经建好的订单不受影响。`,
          `Delete the flow "${flow.name ?? ''}"? Existing orders are not affected.`
        )
      )
    ) {
      return
    }
    busy = true
    error = ''
    try {
      const ops = client.apply('edit-order-flow')
      await ops.remove(flow)
      if (!(await ops.commit()).result) throw new Error('refused')
      flows = flows.filter((doc) => doc._id !== key)
      load('standard')
      notice = L('流程已删除。', 'The flow was deleted.')
    } catch {
      error = L('删除失败，请重试。', 'Could not delete the flow. Please try again.')
    } finally {
      busy = false
    }
  }

  createQuery().query(departments.class.OrderFlow, {}, (res) => {
    flows = res
    if (busy || adding || (baseline && JSON.stringify([name, stages]) !== baseline)) return
    // Someone else deleted the open flow.
    if (!isPreset(key) && !res.some((doc) => doc._id === key)) {
      load('standard')
      return
    }
    // A refresh after saving keeps the saved message and the open stage.
    const kept = { notice, openStage }
    load(key)
    notice = kept.notice
    openStage = kept.openStage
  })
  createQuery().query(hr.class.Department, {}, (res) => {
    depts = res
      .flatMap((it) => hierarchy.asIf(it, departments.mixin.DepartmentAccess) ?? [])
      .filter((it) => !it.archived)
  })

  async function save (): Promise<void> {
    if (busy || !moduleCanEdit) return
    busy = true
    error = ''
    notice = ''
    const clean = stages.map((it) => {
      if (!owner && !depts.some((team) => team._id === it.department && team.administrators.includes(me.uuid))) {
        return it
      }
      return {
        ...it,
        name: owner ? it.name.trim() : it.name,
        steps: it.steps.map((step) => ({ ...step, name: step.name.trim() }))
      }
    })
    const title = name.trim()
    try {
      if (!isPreset(key) && title === '') {
        error = L('请先给流程起个名字。', 'Give the flow a name first.')
        return
      }
      const labels = Object.values(flowLabels)
      const taken =
        owner && !isPreset(key)
          ? [
              ...added.flatMap((doc) => (doc._id !== key && doc.name !== undefined ? [doc.name] : [])),
              ...(await Promise.all([
                ...labels.map((it) => translate(it, {}, 'zh')),
                ...labels.map((it) => translate(it, {}, 'en')),
                ...labels.map((it) => translate(it, {}, $languageStore))
              ]))
            ].map((it) => it.toLowerCase())
          : []
      if (taken.includes(title.toLowerCase())) {
        error = L('已经有同名的流程了，请换个名字。', 'A flow with this name already exists.')
        return
      }
      if (!validDraft(clean, false)) throw new Error('stage-name')
      const ops = client.apply('edit-order-flow')
      if (flow === undefined) {
        ops.notMatch(departments.class.OrderFlow, { _id: flowId(key) })
        await ops.createDoc(
          departments.class.OrderFlow,
          core.space.Workspace,
          { ...(isPreset(key) ? {} : { name: title }), stages: clean },
          flowId(key)
        )
      } else {
        ops.match(departments.class.OrderFlow, { _id: flow._id, modifiedOn: flow.modifiedOn })
        await ops.update(flow, { ...(owner && !isPreset(key) ? { name: title } : {}), stages: clean })
      }
      if (!(await ops.commit()).result) throw new Error('Could not save order flow')
      flow = await client.findOne(departments.class.OrderFlow, { _id: flowId(key) })
      if (flow) flows = [...flows.filter((doc) => doc._id !== flowId(key)), flow]
      stages = clean
      name = title
      adding = false
      baseline = JSON.stringify([name, stages])
      notice = await translate(departments.string.FlowSaved, {}, $languageStore)
    } catch (e) {
      error = await translate(
        e instanceof Error && e.message === 'stage-name'
          ? departments.string.FlowStageNameRequired
          : departments.string.FlowSaveFailed,
        {},
        $languageStore
      )
    } finally {
      busy = false
    }
  }
</script>

<section class="flow">
  <Header adaptive="disabled"><Breadcrumb label={departments.string.OrderFlow} size="large" isCurrent /></Header>
  <p class="hint">
    <Label label={owner ? departments.string.FlowOwnerHint : departments.string.FlowAdminHint} />
    <Label label={departments.string.FlowNewOrdersOnly} />
  </p>
  <div class="row">
    {#each flowKeys as tab}
      <button aria-pressed={key === tab} disabled={busy} on:click={() => switchTab(tab)}
        ><Label label={flowLabels[tab]} /></button
      >
    {/each}
    {#each added as item (item._id)}
      <button aria-pressed={key === item._id} disabled={busy} on:click={() => switchTab(item._id)}>{item.name}</button>
    {/each}
    {#if owner && moduleCanEdit}
      <button class="add" aria-pressed={adding} disabled={busy} on:click={addFlow}
        >＋ {L('新建流程', 'New flow')}</button
      >
    {/if}
  </div>
  {#if owner && moduleCanEdit && !isPreset(key)}
    <div class="row">
      <label
        >{L('流程名称', 'Flow name')}
        <input
          bind:value={name}
          maxlength="40"
          disabled={busy}
          placeholder={L('例如：售后维修', 'For example: After-sales repair')}
        /></label
      >
      {#if adding}
        <select bind:value={copyKey} disabled={busy}>
          {#each flowKeys as tab}<option value={tab}><Label label={flowLabels[tab]} /></option>{/each}
          {#each added as item (item._id)}<option value={item._id}>{item.name}</option>{/each}
        </select>
        <button disabled={busy} on:click={copyFlow}><Label label={departments.string.FlowCopy} /></button>
        <button
          disabled={busy}
          on:click={() => {
            load('standard')
          }}><Label label={departments.string.OrderPage16} /></button
        >
      {:else}
        <button class="danger" disabled={busy} on:click={removeFlow}>{L('删除这个流程', 'Delete this flow')}</button>
      {/if}
    </div>
    {#if adding}<p class="hint">
        {L(
          '点下面的部门就会加一步，点圆圈可以改名和加小步骤。排好后点保存，新建订单时就能选。',
          'Click a department to add a stage, click a circle to rename it or add sub-steps. After saving, it can be picked for new orders.'
        )}
      </p>{/if}
  {/if}
  <fieldset disabled={busy}>
    <FlowEditor bind:stages bind:openStage {staff} {depts} {busy} {moduleCanEdit} {owner} />
  </fieldset>
  {#if owner || depts.some((dept) => dept.administrators.includes(me.uuid))}
    <Button
      kind="primary"
      disabled={busy || !moduleCanEdit}
      on:click={save}
      label={busy ? departments.string.FlowSaving : departments.string.OrderPage15}
    />
  {/if}
  {#if error}<p class="err" role="alert">{error}</p>{/if}{#if notice}<p class="ok">{notice}</p>{/if}
</section>

<style>
  .flow {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 1rem 1.25rem;
    overflow: auto;
    height: 100%;
  }
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    min-width: 0;
  }
  button[aria-pressed='true'] {
    color: var(--theme-accent);
    background: var(--theme-active-surface);
    border-color: var(--theme-accent);
  }
  .row {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
  }
  button,
  input,
  select {
    color: var(--theme-content-color);
    background: var(--theme-button-default);
    border: 1px solid var(--theme-button-border);
    padding: 0.35rem 0.6rem;
    border-radius: 0.3rem;
    font: inherit;
  }
  button.add {
    border-style: dashed;
  }
  button.danger {
    color: var(--theme-error-color);
  }
  label {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  button {
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .hint {
    color: var(--theme-dark-color);
    margin: 0;
  }
  .err {
    color: var(--theme-error-color);
    margin: 0;
  }
  .ok {
    color: var(--theme-success-color);
    margin: 0;
  }
</style>
