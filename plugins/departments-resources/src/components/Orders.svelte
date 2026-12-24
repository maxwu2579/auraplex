<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  import {
    Button,
    Component,
    DropdownLabels,
    EditBox,
    Label,
    languageStore,
    WorkPrioritySelect,
    WorkPriorityMark,
    WorkMenu,
    type AnyComponent
  } from '@hcengineering/ui'
  import {
    clearDashboardListFilter,
    dashboardListFilter,
    departmentModuleLevel,
    createQuery,
    getClient
  } from '@hcengineering/presentation'
  $: moduleCanEdit = $departmentModuleLevel('orders') === 'edit'
  import chunter from '@hcengineering/chunter'
  import contact, { formatName, type Channel, type Employee } from '@hcengineering/contact'
  import core, {
    AccountRole,
    SortingOrder,
    generateId,
    getCurrentAccount,
    type AccountUuid,
    type Ref,
    type WorkPriority,
    type StepFields as StepData,
    normalizeOrderStep
  } from '@hcengineering/core'
  import departments, {
    addedFlows,
    flowKeys,
    paymentCleared,
    stepCountdown,
    type FlowChoice,
    type FlowKey,
    type OrderFlow,
    type DepartmentAccess,
    type Order,
    type OrderAction,
    type OrderPhoto,
    type OrderActionKind,
    type OrderStage,
    type ProblemView
  } from '@hcengineering/departments'
  import hr, { type Department } from '@hcengineering/hr'
  import { getResource, translate, translateCB, type IntlString } from '@hcengineering/platform'
  import { displayOrder, flowLabels, presetLabel, draftStages, validDraft, validDays, type DraftStage } from './flow'
  import FlowEditor from './FlowEditor.svelte'
  import StepFields from './StepFields.svelte'
  import OrderStepper from './OrderStepper.svelte'
  import OrderFlowChart from './OrderFlowChart.svelte'
  import { onMount, tick } from 'svelte'
  import StatusTag from './StatusTag.svelte'
  import QrScanner from './QrScanner.svelte'
  import OrderLinks from './OrderLinks.svelte'
  import OrderPayment from './OrderPayment.svelte'
  import PaymentTag from './PaymentTag.svelte'
  import OrderPhotos from './OrderPhotos.svelte'
  import OrderShareBox from './OrderShareBox.svelte'
  import { openOrderPhoto } from '../orderPhotos'
  import QRCode from 'qrcode'
  import { getCurrentLocation } from '@hcengineering/ui'
  import { recordAudit } from '../audit'
  import { problemRequest } from '../problems'

  function localizer (language: string) {
    return (id: IntlString, params: Record<string, string | number> = {}): string => {
      let value = ''
      translateCB(id, params, language, (text) => {
        value = text
      })
      return value
    }
  }
  let local = localizer('en')
  async function updateLanguage (language: string): Promise<void> {
    await translate(departments.string.OrderWaitingOnMe, {}, language)
    if (language === $languageStore) local = localizer(language)
  }
  $: void updateLanguage($languageStore)

  /** Orders: one per customer order, moving 销售 → 设计 → 生产 → 工程 → 培训. The server checks every button. */
  const client = getClient()
  const hierarchy = client.getHierarchy()
  const dashboardList = dashboardListFilter('orders', 'orders')
  const me = getCurrentAccount()
  const owner = me.role === AccountRole.Owner
  // QR codes: an order's code opens it here; company admins, department admins and super admins may scan.
  $: L = (zhText: string, enText: string): string => ($languageStore === 'zh' ? zhText : enText)
  let startLater = false
  let showCreate = false
  let flows: OrderFlow[] = []
  let flow: FlowChoice = 'standard'
  let customStages: DraftStage[] = []
  let previewStage = ''
  let copyKey: FlowKey | Ref<OrderFlow> = 'standard'
  let editStep: number | undefined
  let draft: StepData<AccountUuid> = { name: '' }
  const stepLabels = {
    estimate: departments.string.StepExpected,
    done: departments.string.StepFinished,
    remaining: departments.string.OrderRemainingDays,
    overdue: departments.string.OrderOverdueDays
  }
  createQuery().query(departments.class.OrderFlow, {}, (docs) => {
    flows = docs
  })
  $: added = addedFlows(flows)
  // The stages of the picked template are being changed for this order only.
  let changing = false
  $: preview = flow === 'free' ? customStages : draftStages(flow, flows, $languageStore)
  $: previewItem = preview.find((it) => it.id === previewStage)
  // Sub-steps typed while creating an order from a template; added to that order only, right after it is created.
  let newSteps: Record<string, Array<StepData<AccountUuid>>> = {}
  $: canPrepareSteps = (stage: DraftStage): boolean => {
    const mine = roleOf(stage.department, me.uuid)
    return moduleCanEdit && (owner || mine === 'admin' || mine === 'supervisor')
  }
  function chooseFlow (value: FlowChoice): void {
    if (flow === value) return
    const typed = customStages.length > 0 || Object.values(newSteps).some((steps) => steps.length > 0)
    if (typed && !window.confirm(local(departments.string.FlowDiscard))) return
    newSteps = {}
    customStages = []
    changing = false
    flow = value
    previewStage = ''
  }
  function changeStages (): void {
    // Keep the sub-steps typed so far.
    customStages = preview.map((stage) => ({ ...stage, steps: [...stage.steps, ...(newSteps[stage.id] ?? [])] }))
    newSteps = {}
    changing = true
  }
  function restoreTemplate (): void {
    if (!window.confirm(local(departments.string.FlowDiscard))) return
    customStages = []
    changing = false
    previewStage = ''
  }
  function setNewSteps (stage: string, steps: Array<StepData<AccountUuid>>): void {
    newSteps = { ...newSteps, [stage]: steps }
  }
  // Where the order is inside its current stage: the first sub-step not finished yet.
  $: stepProgress = (
    stage: OrderStage | undefined
  ): { name?: string, text?: string, late: boolean, done: number, total: number } | undefined => {
    if (stage === undefined || stage.steps.length === 0 || (stage.status !== 'active' && stage.status !== 'approval')) {
      return undefined
    }
    const part = stage.steps.find((it) => !it.done)
    const left = part === undefined ? undefined : stepCountdown(part, now)
    return {
      name: part?.name,
      text: left === undefined ? undefined : local(stepLabels[left.state], { count: left.count }),
      late: left?.state === 'overdue',
      done: stage.steps.filter((it) => it.done).length,
      total: stage.steps.length
    }
  }
  function editSubstep (index: number, step?: OrderStage['steps'][number]): void {
    editStep = index
    draft = step ? normalizeOrderStep(step) : { name: '' }
  }
  async function saveSubstep (): Promise<void> {
    if (!inspected || editStep === undefined || busy) return
    const index = editStep
    await act(index < 0 ? 'stepAdd' : 'stepEdit', {
      stage: inspected.id,
      ...draft,
      ...(index < 0 ? {} : { step: index, stepId: inspected.steps[index]?.id })
    })
    if (!error) editStep = undefined
  }
  let scanning = false
  let showQr = false
  let qrImage = ''
  let scannedId: Ref<Order> | undefined
  let pendingScan: string | undefined = getCurrentLocation().query?.scan ?? undefined
  $: canScanGlobally =
    owner || me.role === AccountRole.Maintainer || depts.some((d) => !d.archived && d.administrators.includes(me.uuid))
  $: canStart =
    selected !== undefined && selected.state === 'pending' && (canScanGlobally || selected.salesOwner === me.uuid)
  // Auraplex: super admins and company admins cancel an order that is not finished, with a reason.
  $: canCancel =
    selected !== undefined &&
    (selected.state === 'pending' || selected.state === 'active') &&
    (owner || me.role === AccountRole.Maintainer)
  $: sales = selected?.stages[0]
  $: canPay =
    moduleCanEdit &&
    selected !== undefined &&
    selected.state !== 'cancelled' &&
    sales !== undefined &&
    (owner ||
      me.role === AccountRole.Maintainer ||
      selected.salesOwner === me.uuid ||
      depts.some((d) => d._id === sales?.department && !d.archived && d.administrators.includes(me.uuid)))
  $: awaitingPayment =
    selected !== undefined &&
    !paymentCleared(selected) &&
    stage?.status === 'waiting' &&
    (stage.waitForPayment ?? selected?.current === 1)
  let cancelOpen = false
  let cancelReason = ''
  async function cancelOrder (): Promise<void> {
    if (selected === undefined || cancelReason.trim() === '') return
    await act('cancel', {
      stage: selected.stages[selected.current]?.id ?? selected.stages[0]?.id,
      reason: cancelReason.trim()
    })
    if (error === '') {
      cancelOpen = false
      cancelReason = ''
    }
  }
  const scanLink = (number: string): string => {
    const loc = getCurrentLocation()
    return `${window.location.origin}/workbench/${loc.path[1]}/orders/orders?scan=${encodeURIComponent(number)}`
  }
  $: if (showQr && selected !== undefined) {
    void QRCode.toDataURL(scanLink(selected.number), { margin: 1, width: 320 }).then((url: string) => {
      qrImage = url
    })
  }
  function printQr (): void {
    if (selected === undefined || qrImage === '') return
    const w = window.open('', '_blank', 'width=420,height=560')
    if (w === null) return
    const doc = w.document
    doc.title = selected.number
    const box = doc.createElement('div')
    box.style.cssText = 'font-family:sans-serif;text-align:center;padding:16px'
    const img = doc.createElement('img')
    img.src = qrImage
    img.style.width = '260px'
    const n = doc.createElement('h2')
    n.textContent = `${selected.number} ${selected.title}`
    const c = doc.createElement('p')
    c.textContent = selected.customer
    box.append(img, n, c)
    doc.body.append(box)
    setTimeout(() => {
      w.print()
    }, 300)
  }
  // Read an order number from a scanned link (…?scan=ORD-0003) or plain text.
  function scannedNumber (text: string): string | undefined {
    try {
      const url = new URL(text)
      const value = url.searchParams.get('scan')
      if (value !== null) return value
    } catch {}
    const match = /ORD-\d+/.exec(text)
    return match?.[0]
  }
  function canScanOrder (order: Order, global: boolean, lookup: typeof roleOf): boolean {
    const current = order.stages[order.current]
    return (
      global ||
      (current !== undefined && (current.assignee === me.uuid || lookup(current.department, me.uuid) !== undefined))
    )
  }

  $: canScan = canScanGlobally || orders.some((order) => canScanOrder(order, canScanGlobally, roleOf))
  $: scanNext = selected?.stages[(selected?.current ?? -1) + 1]
  $: scanCanFinish =
    selected?.state === 'active' &&
    stage?.status === 'active' &&
    (lead || inCharge) &&
    $departmentModuleLevel('orders') !== 'none'
  $: scanNeedsPayment =
    selected !== undefined &&
    !paymentCleared(selected) &&
    scanNext !== undefined &&
    (scanNext.waitForPayment ?? selected?.current === 0)

  async function handleScan (number: string): Promise<void> {
    const found = orders.find((it) => it.number === number)
    if (found === undefined) {
      error = L(`找不到订单 ${number}，或者你没有权限查看。`, `Order ${number} not found, or you cannot see it.`)
      return
    }
    open(found)
    if (!canScanOrder(found, canScanGlobally, roleOf)) return
    try {
      // D: keep who scanned and when in the order history.
      const ops = client.apply(found._id, 'order-scan')
      await ops.createDoc(departments.class.OrderAction, core.space.Workspace, {
        order: found._id,
        kind: 'scan',
        stage: found.stages[Math.min(found.current, found.stages.length - 1)]?.id ?? '',
        actor: me.uuid
      })
      // B: scanning a pending order starts its flow straight away.
      const start =
        found.state === 'pending' &&
        (canScanGlobally || found.salesOwner === me.uuid) &&
        found.stages[0] !== undefined &&
        (found.stages[0].waitForPayment !== true || paymentCleared(found))
      if (start) {
        await ops.createDoc(departments.class.OrderAction, core.space.Workspace, {
          order: found._id,
          kind: 'start',
          stage: found.stages[0].id,
          actor: me.uuid
        })
      }
      if (!(await ops.commit()).result) throw new Error('Scan refused')
      scannedId = found._id
      if (start) notice = L('扫码成功，流程已开始。', 'Scanned - the order has started.')
    } catch {
      error = local(departments.string.OrderActionDenied)
    }
  }
  $: if (pendingScan !== undefined && orders.length > 0) {
    const number = pendingScan
    pendingScan = undefined
    // Run after this update so the opened order shows its details.
    setTimeout(() => {
      void handleScan(number)
    }, 0)
  }
  function onDetected (event: CustomEvent<string>): void {
    scanning = false
    const number = scannedNumber(event.detail)
    if (number === undefined) {
      error = L('这个二维码不是订单二维码。', 'This QR code is not an order code.')
      return
    }
    void handleScan(number)
  }
  type Role = 'admin' | 'supervisor' | 'employee' | 'reader'

  let sourceOrders: Order[] = []
  $: orders = sourceOrders.map((order) => displayOrder(order, $languageStore))
  let staff: Employee[] = []
  let depts: DepartmentAccess[] = []
  let phones = new Map<string, string>()
  let actions: OrderAction[] = []
  // Files on an order (drawings, contracts, photos); loaded by id so this plugin does not depend on attachments.
  const attachmentsComponent = 'attachment:component:Attachments' as AnyComponent
  // The list shows once the order's file counter is known (the server keeps it up to date).
  $: attachmentCount = (selected as unknown as { attachments?: number } | undefined)?.attachments ?? 0
  /** Opened from the inbox or a link: show just this order. */
  export let focusId: Ref<Order> | undefined = undefined
  let selectedId: Ref<Order> | undefined = focusId
  let detailEl: HTMLElement | undefined
  // Auraplex: on phones the detail sits under the list, so bring it into view when an order is opened or created.
  $: if (selectedId !== undefined && detailEl !== undefined) scrollDetailOnPhone(selectedId)
  function scrollDetailOnPhone (_id: Ref<Order>): void {
    if (!window.matchMedia('(max-width: 720px)').matches) return
    void tick().then(() => detailEl?.scrollIntoView({ block: 'start' }))
  }
  type OrderFilter = 'todo' | 'mine' | 'late' | 'all'
  const filterKey = 'auraplex.orders.filter'
  let filter: OrderFilter = 'mine'
  try {
    const saved = localStorage.getItem(filterKey)
    if (saved === 'todo' || saved === 'mine' || saved === 'late' || saved === 'all') filter = saved
  } catch {}
  function setFilter (value: OrderFilter): void {
    filter = value
    if ($dashboardList.active) clearDashboardListFilter()
    try {
      localStorage.setItem(filterKey, value)
    } catch {}
  }
  let title = ''
  let customer = ''
  let note = ''
  let reason = ''
  let returnTarget = ''
  let returnPerson = ''
  let openStage = ''
  let adjusting = false
  let showAllHistory = false
  let reportedProblems: ProblemView[] = []
  let historyRequest = 0
  async function readProblemHistory (id?: Ref<Order>): Promise<void> {
    const request = ++historyRequest
    if (id === undefined) {
      reportedProblems = []
      return
    }
    try {
      const result = await problemRequest<{ problems?: ProblemView[] }>('order', { id })
      if (request === historyRequest) reportedProblems = result.problems ?? []
    } catch {
      if (request === historyRequest) reportedProblems = []
    }
  }
  $: {
    reportedProblems = []
    void readProblemHistory(selectedId)
  }
  onMount(() => {
    const timer = setInterval(() => {
      if (selectedId !== undefined) void readProblemHistory(selectedId)
    }, 15_000)
    return () => {
      clearInterval(timer)
      ++historyRequest
    }
  })
  let photos: OrderPhoto[] = []
  $: history = [
    ...actions
      .filter((item) => item.kind !== 'step')
      .map((action) => ({
        key: action._id as string,
        at: action.createdOn ?? action.modifiedOn,
        action,
        problem: undefined,
        photo: undefined
      })),
    ...reportedProblems.map((problem) => ({
      key: problem._id as string,
      at: problem.history[0].time,
      action: undefined,
      problem,
      photo: undefined
    })),
    ...photos.map((photo) => ({
      key: photo._id as string,
      at: photo.createdOn ?? photo.modifiedOn,
      action: undefined,
      problem: undefined,
      photo
    }))
  ].sort((a, b) => b.at - a.at)
  let busy = false
  let error = ''
  let notice = ''

  createQuery().query(
    departments.class.Order,
    {},
    (res) => {
      sourceOrders = res
    },
    { sort: { modifiedOn: SortingOrder.Descending } }
  )
  createQuery().query(contact.mixin.Employee, { active: true }, (res) => {
    staff = res.filter((it) => it.personUuid != null)
  })
  createQuery().query(hr.class.Department, {}, (res) => {
    depts = res.flatMap((it) => hierarchy.asIf(it, departments.mixin.DepartmentAccess) ?? [])
  })
  createQuery().query(contact.class.Channel, { provider: contact.channelProvider.Whatsapp }, (res: Channel[]) => {
    phones = new Map(res.map((it) => [it.attachedTo as string, it.value]))
  })
  const actionQuery = createQuery()
  $: if (selectedId !== undefined) {
    actionQuery.query(
      departments.class.OrderAction,
      { order: selectedId },
      (res) => {
        actions = res
      },
      {
        sort: { createdOn: SortingOrder.Descending }
      }
    )
  }

  $: selected = orders.find((it) => it._id === selectedId)
  $: stage = selected?.stages[selected.current]

  // These helpers are reactive so every place using them updates when people or departments load.
  $: person = (id: AccountUuid | undefined): Employee | undefined =>
    id === undefined ? undefined : staff.find((it) => it.personUuid === id)
  $: name = (id: AccountUuid | undefined): string => {
    const p = person(id)
    return p === undefined ? '—' : formatName(p.name)
  }
  $: roleOf = (department: Ref<Department> | undefined, who: AccountUuid): Role | undefined => {
    const d = depts.find((it) => it._id === department)
    if (d === undefined || d.archived) return undefined
    if (d.administrators.includes(who)) return 'admin'
    if (d.supervisors.includes(who)) return 'supervisor'
    if (d.employees.includes(who)) return 'employee'
    if (d.readers.includes(who)) return 'reader'
    return undefined
  }
  $: deptName = (id: Ref<Department> | undefined): string =>
    depts.find((it) => it._id === id)?.name ?? local(departments.string.OrderUnassignedDepartment)
  $: workers = (department: Ref<Department> | undefined): Employee[] =>
    owner && department === undefined
      ? staff
      : staff.filter((it) => {
        const r = roleOf(department, it.personUuid as AccountUuid)
        return r !== undefined && r !== 'reader'
      })

  $: role = stage === undefined ? undefined : roleOf(stage.department, me.uuid)
  $: lead = owner || role === 'admin' || role === 'supervisor'
  $: canApprove =
    stage?.status === 'approval' &&
    (owner || (stage.approval?.by === 'person' ? stage.approval.person === me.uuid : role === 'admin'))
  $: inCharge = stage?.assignee === me.uuid
  $: canWork = lead || inCharge || (role !== undefined && role !== 'reader')
  $: active = selected?.state === 'active'
  // Department admins and super admins may add a stage to one order mid-way.
  $: canInsert = owner || depts.some((d) => !d.archived && d.administrators.includes(me.uuid))
  $: liveDepts = depts.filter((d) => !d.archived)
  $: related = (it: Order): boolean =>
    it.salesOwner === me.uuid ||
    it.stages.some((s) => s.assignee === me.uuid || roleOf(s.department, me.uuid) !== undefined)
  // Waiting on me: the current stage is mine, or it waits for my approval.
  $: waitingOnMe = (it: Order): boolean => {
    const cur = it.stages[it.current]
    if (it.state !== 'active' || cur === undefined) return false
    if (cur.status === 'active') {
      return cur.assignee === me.uuid || cur.steps.some((step) => !step.done && step.assignee === me.uuid)
    }
    if (cur.status !== 'approval') return false
    return cur.approval?.by === 'person' ? cur.approval.person === me.uuid : roleOf(cur.department, me.uuid) === 'admin'
  }
  $: isLate = (it: Order): boolean => it.state === 'active' && countdown(it.stages[it.current])?.late === true
  $: todoCount = orders.filter(waitingOnMe).length
  $: shown =
    focusId !== undefined
      ? orders.filter((it) => it._id === focusId)
      : orders.filter((it) =>
        $dashboardList.active
          ? $dashboardList.ids?.has(it._id) === true
          : filter === 'all'
            ? true
            : filter === 'todo'
              ? waitingOnMe(it)
              : filter === 'late'
                ? isLate(it) && (owner || related(it))
                : related(it)
      )

  $: days = (from: number | undefined): string =>
    from === undefined
      ? ''
      : local(departments.string.OrderDays, { count: Math.max(0, Math.floor((Date.now() - from) / 86400000)) })
  const time = (t: number): string => new Date(t).toLocaleString()
  const dayMs = 86400000
  let now = Date.now()
  onMount(() => {
    const timer = setInterval(() => {
      now = Date.now()
    }, 60_000)
    return () => {
      clearInterval(timer)
    }
  })
  // Countdown for a stage with a time limit: 还剩 N 天 / 不到 1 天 / 超时 N 天.
  $: countdown = (
    s: { status: string, startedOn?: number, limitDays?: number } | undefined
  ): { text: string, late: boolean } | undefined => {
    if (
      (s?.status !== 'active' && s?.status !== 'approval') ||
      s.startedOn === undefined ||
      s.limitDays === undefined ||
      s.limitDays <= 0
    ) {
      return undefined
    }
    const left = s.startedOn + s.limitDays * dayMs - now
    if (left < 0) {
      return { text: local(departments.string.OrderOverdueDays, { count: Math.ceil(-left / dayMs) }), late: true }
    }
    return {
      text:
        left < dayMs
          ? local(departments.string.OrderUnderOneDay)
          : local(departments.string.OrderRemainingDays, { count: Math.floor(left / dayMs) }),
      late: false
    }
  }
  $: kindText = {
    assign: local(departments.string.OrderAssign),
    stepAdd: local(departments.string.FlowAddStep),
    stepEdit: local(departments.string.StepEdit),
    stepRemove: local(departments.string.StepRemove),
    step: local(departments.string.OrderCheckStep),
    complete: local(departments.string.OrderCompleteStage),
    takeover: local(departments.string.OrderOwnerTakeover),
    paid: local(departments.string.OrderPaid),
    unpaid: local(departments.string.OrderUndoPayment),
    payNote: L('改付款备注', 'Payment note'),
    paymentContinues: local(departments.string.OrderPaymentContinues),
    escalate: local(departments.string.OrderEscalate),
    return: local(departments.string.OrderReturn),
    insert: local(departments.string.OrderInsert),
    reorder: local(departments.string.OrderReorder),
    approve: local(departments.string.OrderApprove),
    reject: local(departments.string.OrderReject),
    start: L('开始流程', 'Started'),
    scan: L('扫码', 'Scanned'),
    cancel: L('取消订单', 'Cancelled')
  }

  function closeDetail (): void {
    selectedId = undefined
    scannedId = undefined
    showQr = false
    editing = false
  }

  function open (it: Order): void {
    // Clicking the open order again closes it (not when it came from the inbox or a link).
    if (selectedId === it._id && focusId === undefined) {
      closeDetail()
      return
    }
    if (selectedId !== it._id) {
      actions = []
      showAllHistory = false
    }
    selectedId = it._id
    adjusting = false
    openStage = ''
    void recordAudit('view', `${it.number} ${it.title}`, it)
  }

  async function createOrder (): Promise<void> {
    if (busy || title.trim() === '' || customer.trim() === '') return
    busy = true
    error = ''
    try {
      if (flow === 'free' && (!canInsert || !validDraft(customStages, true))) {
        error = local(departments.string.FlowRequired)
        return
      }
      if (changing && !validDraft(customStages, false)) {
        error = local(departments.string.FlowStageNameRequired)
        return
      }
      const extra =
        flow === 'free' || changing
          ? []
          : Object.entries(newSteps).flatMap(([stage, steps]) => steps.map((step) => ({ stage, step })))
      if (extra.some(({ step }) => step.name.trim() === '' || !validDays(step.estimateDays))) {
        error = local(departments.string.FlowStageNameRequired)
        return
      }
      const id = generateId<Order>()
      const ops = client.apply(undefined, 'order-create')
      await ops.createDoc(
        departments.class.Order,
        core.space.Workspace,
        {
          number: '',
          title: title.trim(),
          customer: customer.trim(),
          note: note.trim(),
          salesOwner: me.uuid,
          flow,
          ...(flow === 'free' || changing ? { customStages } : {}),
          stages: [],
          current: 0,
          state: startLater ? 'pending' : 'active'
        },
        id
      )
      if (!(await ops.commit()).result) throw new Error('refused')
      // One by one: each action reads the order as the previous one left it.
      let failed = 0
      for (const { stage, step } of extra) {
        try {
          const add = client.apply(id, 'order-action')
          await add.createDoc(departments.class.OrderAction, core.space.Workspace, {
            order: id,
            kind: 'stepAdd',
            stage,
            actor: me.uuid,
            ...step,
            name: step.name.trim()
          })
          if (!(await add.commit()).result) failed++
        } catch {
          failed++
        }
      }
      if (failed > 0) {
        error = L(
          `订单已建好，但有 ${failed} 个小步骤没加上，请在订单里重新加。`,
          `The order was created, but ${failed} sub-steps were not added. Please add them in the order.`
        )
      }
      title = ''
      customer = ''
      note = ''
      flow = 'standard'
      customStages = []
      changing = false
      newSteps = {}
      previewStage = ''
      showCreate = false
      selectedId = id
    } catch {
      error = local(departments.string.OrderCreateDenied)
    } finally {
      busy = false
    }
  }

  // Name, customer and note: the salesperson who took the order and super admins may change them.
  let editing = false
  let editTitle = ''
  let editCustomer = ''
  let editNote = ''
  let editPriority: WorkPriority = 'normal'
  $: canEditInfo = selected !== undefined && moduleCanEdit && (owner || selected.salesOwner === me.uuid)
  $: if (selected?._id !== editingId) editing = false
  let editingId: Ref<Order> | undefined
  function startEdit (): void {
    if (selected === undefined) return
    editTitle = selected.title
    editCustomer = selected.customer
    editNote = selected.note ?? ''
    editPriority = selected.workPriority ?? 'normal'
    editingId = selected._id
    editing = true
  }
  async function saveInfo (): Promise<void> {
    if (busy || selected === undefined || editTitle.trim() === '' || editCustomer.trim() === '') return
    busy = true
    error = ''
    try {
      const ops = client.apply(undefined, 'order-edit')
      await ops.update(selected, {
        title: editTitle.trim(),
        customer: editCustomer.trim(),
        note: editNote.trim(),
        workPriority: editPriority
      })
      if (!(await ops.commit()).result) throw new Error('refused')
      editing = false
      notice = local(departments.string.OrderSaved)
    } catch {
      error = local(departments.string.OrderEditDenied)
    } finally {
      busy = false
    }
  }

  /** The stage that was just finished: ask for a photo of the result. */
  let photoStage = ''
  $: if (selectedId !== undefined) {
    photoStage = ''
    photos = []
  }
  async function act (kind: OrderActionKind, extra: Partial<OrderAction> = {}): Promise<boolean> {
    const stageId = extra.stage ?? stage?.id
    if (busy || selected === undefined || stageId === undefined) return false
    const destination =
      kind === 'start' ? 0 : kind === 'return' ? selected.stages.findIndex((item) => item.id === extra.target) : -1
    if (!paymentCleared(selected) && (selected.stages[destination]?.waitForPayment ?? destination === 1)) {
      error = local(departments.string.OrderPaymentRequired)
      return false
    }
    busy = true
    error = ''
    notice = ''
    try {
      const ops = client.apply(selected._id, 'order-action')
      if (kind === 'paid' || kind === 'unpaid' || kind === 'payNote' || kind.startsWith('step')) {
        ops.match(departments.class.Order, { _id: selected._id, modifiedOn: selected.modifiedOn })
      }
      await ops.createDoc(departments.class.OrderAction, core.space.Workspace, {
        order: selected._id,
        kind,
        stage: stageId,
        actor: me.uuid,
        ...extra
      })
      // The server checks who may do this; a refusal must show as an error, not as success.
      if (!(await ops.commit()).result) throw new Error('refused')
      if (kind === 'complete') photoStage = stageId
      if (kind !== 'step') {
        notice =
          kind === 'complete' && stage?.approval
            ? local(departments.string.OrderSubmitted)
            : local(departments.string.OrderActionDone)
      }
      reason = ''
      returnTarget = ''
      returnPerson = ''
      return true
    } catch {
      error = local(departments.string.OrderActionDenied)
      return false
    } finally {
      busy = false
    }
  }

  async function assignTo (value: string, stageId?: string): Promise<void> {
    if (value !== '') {
      await act('assign', { assignee: value as AccountUuid, ...(stageId === undefined ? {} : { stage: stageId }) })
    }
  }
  async function sendReturn (): Promise<void> {
    await act('return', {
      target: returnTarget,
      reason,
      ...(returnPerson !== '' ? { assignee: returnPerson as AccountUuid } : {})
    })
  }

  async function insertDepartment (id: string, position: number): Promise<void> {
    const dept = liveDepts.find((item) => item._id === id)
    if (dept === undefined || !canInsert || selected === undefined || position <= selected.current) return
    await act('insert', { name: dept.name.slice(0, 50), department: dept._id, position })
  }

  async function reorder (id: string, position: number): Promise<void> {
    if (selected === undefined || !canInsert || position <= selected.current) return
    const from = selected.stages.findIndex((item) => item.id === id)
    if (from <= selected.current || selected.stages[from].status !== 'waiting') return
    const waiting = selected.stages.slice(selected.current + 1).map((item) => item.id)
    waiting.splice(from - selected.current - 1, 1)
    waiting.splice(position - selected.current - 1 - Number(from < position), 0, id)
    await act('reorder', { stageOrder: waiting })
  }

  $: if (!active || !canInsert) adjusting = false
  $: focusStage = [selectedId, stage?.id, stage?.status].join('/')
  $: if (focusStage) openStage = ''
  $: inspected = openStage
    ? selected?.stages.find((item) => item.id === openStage)
    : adjusting
      ? undefined
      : (stage ?? selected?.stages[selected.stages.length - 1])
  $: inspectedKey = [selectedId, inspected?.id, selected?.modifiedOn].join('/')
  $: if (inspectedKey) editStep = undefined
  $: canManageSteps =
    (active || selected?.state === 'pending') &&
    inspected?.status !== 'done' &&
    (owner || inspectedRole === 'admin' || inspectedRole === 'supervisor')
  $: returned =
    stage !== undefined &&
    actions.find((item) => item.kind === 'return' || item.kind === 'complete' || item.kind === 'approve')?.target ===
      stage.id

  $: inspectedRole = inspected === undefined ? undefined : roleOf(inspected.department, me.uuid)

  async function chat (id: AccountUuid | undefined): Promise<void> {
    if (id === undefined || id === me.uuid) return
    const dms = await client.findAll(chunter.class.DirectMessage, {})
    const dm = dms.find((it) => it.members.length === 2 && it.members.includes(me.uuid) && it.members.includes(id))
    const dmId =
      dm?._id ??
      (await client.createDoc(chunter.class.DirectMessage, core.space.Space, {
        name: '',
        description: '',
        private: true,
        archived: false,
        members: [me.uuid, id]
      }))
    const open = await getResource(chunter.function.OpenChannelInSidebar)
    await open(dmId, chunter.class.DirectMessage)
  }
  $: whatsapp = (id: AccountUuid | undefined): string | undefined => {
    const p = person(id)
    const value = p === undefined ? undefined : phones.get(p._id)
    const digits = value?.replace(/\D/g, '') ?? ''
    return digits === '' ? undefined : `https://wa.me/${digits}`
  }
  const contacts = (it: Order): Array<{ stage: OrderStage, who: AccountUuid }> => [
    ...it.stages.flatMap((s) => (s.assignee !== undefined ? [{ stage: s, who: s.assignee }] : []))
  ]
</script>

<section class="orders work-page">
  <div class="head">
    <header class="orders-heading">
      <h1><Label label={departments.string.OrderPage1} /></h1>
      {#if focusId === undefined}
        <div class="heading-actions">
          {#if canScan}<button
              class="scan-btn"
              on:click={() => {
                scanning = true
              }}>{L('扫码', 'Scan')}</button
            >{/if}
          {#if moduleCanEdit}
            <Button
              kind={showCreate ? 'regular' : 'primary'}
              label={showCreate ? departments.string.OrderPage16 : departments.string.OrderPage5}
              disabled={busy}
              on:click={() => {
                showCreate = !showCreate
              }}
            />
          {/if}
        </div>
      {/if}
    </header>
    {#if focusId === undefined}<div class="tabs work-surface-tabs">
        <button
          class:on={filter === 'todo'}
          on:click={() => {
            setFilter('todo')
          }}
          ><Label label={departments.string.OrderWaitingOnMe} />{#if todoCount > 0}<span class="work-surface-count"
              >{todoCount}</span
            >{/if}</button
        >
        <button
          class:on={filter === 'mine'}
          on:click={() => {
            setFilter('mine')
          }}><Label label={departments.string.OrderPage2} /></button
        >
        <button
          class:on={filter === 'late'}
          on:click={() => {
            setFilter('late')
          }}><Label label={departments.string.OrderPage3} /></button
        >
        <button
          class:on={filter === 'all'}
          on:click={() => {
            setFilter('all')
          }}><Label label={departments.string.OrderPage4} /></button
        >
      </div>{/if}
    {#if focusId === undefined && $dashboardList.active}
      <button class="scan-btn" on:click={clearDashboardListFilter}
        >{L('来自仪表板的筛选', 'Dashboard filters')} ×</button
      >
      {#if $dashboardList.failed}<p class="err" role="alert">
          <Label label={departments.string.DashboardError} />
        </p>{/if}
    {/if}
  </div>

  {#if moduleCanEdit && focusId === undefined && showCreate}<div class="create work-panel work-controls">
      <EditBox placeholder={departments.string.OrderOrderTitle} bind:value={title} />
      <EditBox placeholder={departments.string.OrderCustomer} bind:value={customer} />
      <EditBox placeholder={departments.string.OrderOptionalNote} bind:value={note} />
      <div class="flow-picker">
        <div class="choices">
          {#each flowKeys as key}
            <button
              aria-pressed={flow === key}
              on:click={() => {
                chooseFlow(key)
              }}
            >
              <strong><Label label={flowLabels[key]} /></strong>
              <small
                ><Label
                  label={departments.string.FlowCount}
                  params={{ count: draftStages(key, flows, $languageStore).length }}
                /></small
              >
            </button>
          {/each}
          {#each added as item (item._id)}
            <button
              aria-pressed={flow === item._id}
              on:click={() => {
                chooseFlow(item._id)
              }}
            >
              <strong>{item.name}</strong>
              <small><Label label={departments.string.FlowCount} params={{ count: item.stages.length }} /></small>
            </button>
          {/each}
          {#if canInsert}
            <button
              aria-pressed={flow === 'free'}
              on:click={() => {
                chooseFlow('free')
              }}
            >
              <strong><Label label={flowLabels.free} /></strong>
              <small><Label label={departments.string.FlowArrange} /></small>
            </button>
          {/if}
        </div>
        {#if flow === 'free' && canInsert}
          <div class="row">
            <select bind:value={copyKey}>
              {#each flowKeys as key}<option value={key}><Label label={flowLabels[key]} /></option>{/each}
              {#each added as item (item._id)}<option value={item._id}>{item.name}</option>{/each}
            </select>
            <button
              on:click={() => {
                if (customStages.length === 0 || window.confirm(local(departments.string.FlowDiscard))) {
                  customStages = draftStages(copyKey, flows, $languageStore)
                  previewStage = customStages[0]?.id ?? ''
                }
              }}><Label label={departments.string.FlowCopy} /></button
            >
          </div>
          <FlowEditor
            bind:stages={customStages}
            bind:openStage={previewStage}
            depts={liveDepts}
            {staff}
            {busy}
            {moduleCanEdit}
            owner={canInsert}
          />
        {:else if changing && canInsert}
          <div class="row">
            <span class="hint"
              >{L(
                '正在改这张订单的步骤，不会影响原来的模板。点部门加一步，点圆圈改名、换部门、换顺序、删除或加小步骤。',
                'You are changing the stages of this order only; the template stays the same. Click a department to add a stage, or a circle to rename, move, delete it or add sub-steps.'
              )}</span
            >
            <button disabled={busy} on:click={restoreTemplate}>{L('恢复成模板', 'Back to the template')}</button>
          </div>
          <FlowEditor
            bind:stages={customStages}
            bind:openStage={previewStage}
            depts={liveDepts}
            {staff}
            {busy}
            {moduleCanEdit}
            owner={canInsert}
          />
        {:else}
          {#if canInsert && moduleCanEdit}
            <div class="row">
              <button disabled={busy} on:click={changeStages}>{L('修改步骤', 'Change stages')}</button>
              <span class="hint"
                >{L(
                  '只改这张订单。要改原来的模板，请到"订单流程"页。',
                  'For this order only. To change the template itself, use the Order flow page.'
                )}</span
              >
            </div>
          {/if}
          <OrderStepper
            stages={preview}
            department={deptName}
            selected={previewStage}
            on:select={(event) => {
              previewStage = previewStage === event.detail ? '' : event.detail
            }}
          />
          {#if !previewItem}
            <p class="hint">
              {L('点上面的步骤，可以看和加里面的小步骤。', 'Click a stage above to see or add its sub-steps.')}
            </p>
          {:else}
            {@const typed = newSteps[previewItem.id] ?? []}
            <div class="stage-steps">
              <strong>{previewItem.name}</strong>
              {#each previewItem.steps as part}
                <div>
                  {part.name}{#if part.assignee}
                    · {name(part.assignee)}{/if}
                  {#if part.estimateDays}
                    · <Label label={departments.string.StepExpected} params={{ count: part.estimateDays }} />{/if}
                </div>
              {/each}
              {#if canPrepareSteps(previewItem)}
                {#each typed as _, j (j)}
                  <div class="row">
                    <StepFields
                      bind:value={newSteps[previewItem.id][j]}
                      {staff}
                      team={liveDepts.find((dept) => dept._id === previewItem?.department)}
                    />
                    <button
                      aria-label={L('删除', 'Remove')}
                      on:click={() => {
                        setNewSteps(
                          previewStage,
                          typed.filter((_, k) => k !== j)
                        )
                      }}>×</button
                    >
                  </div>
                {/each}
                <button
                  disabled={busy || previewItem.steps.length + typed.length >= 50}
                  on:click={() => {
                    setNewSteps(previewStage, [...typed, { name: '' }])
                  }}><Label label={departments.string.FlowAddStep} /></button
                >
              {:else if previewItem.steps.length === 0}
                <p class="hint">
                  {L(
                    '这一步还没有小步骤，由这个部门的主管或管理员来加。',
                    'No sub-steps yet. The supervisors or admins of this department can add them.'
                  )}
                </p>
              {/if}
            </div>
          {/if}
        {/if}
      </div>
      <label class="start-later"
        ><input type="checkbox" bind:checked={startLater} />
        {L('先不开始（扫码或按"开始流程"再开始）', 'Start later (scan or press Start)')}</label
      >
      <Button
        kind="primary"
        label={departments.string.OrderPage5}
        disabled={busy || title.trim() === '' || customer.trim() === ''}
        on:click={createOrder}
      />
    </div>{/if}
  {#if scanning}<QrScanner
      on:detected={onDetected}
      on:close={() => {
        scanning = false
      }}
    />{/if}
  {#if error}<p class="err" role="alert">{error}</p>{/if}{#if notice}<p class="ok">{notice}</p>{/if}

  <div class="body">
    <div class="order-list work-panel">
      <table>
        <thead
          ><tr
            ><th><Label label={departments.string.OrderPage1} /></th><th
              ><Label label={departments.string.OrderPage7} /></th
            ><th><Label label={departments.string.OrderPage8} /></th><th
              ><Label label={departments.string.OrderPage9} /></th
            ><th><Label label={departments.string.OrderPage10} /></th><th
              ><Label label={departments.string.OrderPage11} /></th
            ><th>{L('付款', 'Payment')}</th></tr
          ></thead
        >
        <tbody>
          {#each shown as it (it._id)}
            {@const cur = it.stages[it.current]}
            {@const left = it.state === 'done' || it.state === 'cancelled' ? undefined : countdown(cur)}
            <tr
              class:sel={it._id === selectedId}
              on:click={() => {
                open(it)
              }}
            >
              <td class="order-identity">
                <button
                  on:click|stopPropagation={() => {
                    open(it)
                  }}
                >
                  <span><WorkPriorityMark value={it.workPriority ?? 'normal'} />{it.number}</span>
                  <strong>{it.title}</strong>
                  {#if it.flowName}<small class="hint"
                      >{it.flowName}{#if it.customStages}
                        · {L('已调整', 'changed')}{/if}</small
                    >
                  {:else if it.flow}<small class="hint"
                      ><Label label={presetLabel(it.flow)} />{#if it.flow !== 'free' && it.customStages}
                        · {L('已调整', 'changed')}{/if}</small
                    >{/if}
                </button>
              </td>
              <td><span class="cell-caption"><Label label={departments.string.OrderPage7} /></span>{it.customer}</td>
              <td
                ><span class="cell-caption"><Label label={departments.string.OrderPage8} /></span
                >{#if it.state === 'done'}<StatusTag
                    status="done"
                    label={departments.string.OrderCompleted}
                  />{:else if it.state === 'cancelled'}<StatusTag
                    status="muted"
                    text={L('已取消', 'Cancelled')}
                  />{:else if !paymentCleared(it) && cur?.status === 'waiting' && (cur.waitForPayment ?? it.current === 1)}<StatusTag
                    status="waiting"
                    label={departments.string.OrderWaitingForPayment}
                  />{:else if it.state === 'pending'}<StatusTag
                    status="waiting"
                    text={L('未开始', 'Not started')}
                  />{:else}{cur?.name ?? ''}{#if cur?.status === 'approval'}
                    <StatusTag status="approval" label={departments.string.OrderAwaitingApproval} />{/if}
                  {@const at = stepProgress(cur)}
                  {#if at}<small class="at-step"
                      >{#if at.name}{at.name}{#if at.text}{' · '}<span class:late={at.late}>{at.text}</span>{/if} ·
                      {/if}{at.done}/{at.total}</small
                    >{/if}
                {/if}</td
              >
              <td
                ><span class="cell-caption"><Label label={departments.string.OrderPage9} /></span>{name(
                  cur?.assignee
                )}</td
              >
              <td
                ><span class="cell-caption"><Label label={departments.string.OrderPage10} /></span
                >{#if it.state === 'active' && (cur?.status === 'active' || cur?.status === 'approval')}{#if left !== undefined}<StatusTag
                      status={left.late ? 'late' : 'active'}
                      text={left.text}
                    />{:else}{local(departments.string.OrderElapsed, { duration: days(cur?.startedOn) })}{/if}{/if}</td
              >
              <td
                ><span class="cell-caption"><Label label={departments.string.OrderPage11} /></span>{name(
                  it.salesOwner
                )}</td
              >
              <td><span class="cell-caption">{L('付款', 'Payment')}</span><PaymentTag order={it} /></td>
            </tr>
          {/each}
          {#if shown.length === 0}<tr
              ><td colspan="7" class="hint table-empty"
                ><Label
                  label={orders.length === 0 ? departments.string.OrderEmptyHint : departments.string.OrderPage12}
                /></td
              ></tr
            >{/if}
        </tbody>
      </table>
    </div>

    {#if selected !== undefined}
      <div class="detail work-panel" bind:this={detailEl}>
        {#if focusId === undefined}<button class="detail-close" title={L('关闭', 'Close')} on:click={closeDetail}
            >✕</button
          >{/if}
        {#if editing}
          <div class="edit-info">
            <label
              ><Label label={departments.string.OrderPage13} />
              <EditBox bind:value={editTitle} placeholder={departments.string.OrderPage13} /></label
            >
            <label
              ><Label label={departments.string.OrderPage7} />
              <EditBox bind:value={editCustomer} placeholder={departments.string.OrderPage7} /></label
            >
            <label
              >{L('优先级', 'Priority')}
              <WorkPrioritySelect
                value={editPriority}
                on:change={(event) => {
                  if (event.detail) editPriority = event.detail
                }}
              /></label
            >
            <label
              ><Label label={departments.string.OrderPage14} />
              <EditBox bind:value={editNote} placeholder={departments.string.OrderPage14} /></label
            >
            <div>
              <Button
                kind="primary"
                label={departments.string.OrderPage15}
                disabled={busy || editTitle.trim() === '' || editCustomer.trim() === ''}
                on:click={saveInfo}
              />
              <button
                disabled={busy}
                on:click={() => {
                  editing = false
                }}><Label label={departments.string.OrderPage16} /></button
              >
            </div>
          </div>
        {:else}
          {#if scannedId === selected._id}
            <section class="scan-handoff">
              <strong><Label label={departments.string.OrderScanRecorded} /></strong>
              {#if stage !== undefined}
                <div>{stage.name} · {name(stage.assignee)}</div>
                {#if scanCanFinish}
                  <div>
                    <Label label={departments.string.OrderElapsed} params={{ duration: days(stage.startedOn) }} />
                    · <Label
                      label={departments.string.OrderScanRemaining}
                      params={{ count: stage.steps.filter((step) => !step.done).length }}
                    />
                  </div>
                  {#if scanNeedsPayment}<p class="hint">
                      <Label label={departments.string.OrderPaymentRequired} />
                    </p>{/if}
                  <button disabled={busy} on:click={() => act('complete')}>
                    {#if stage.approval}
                      <Label label={departments.string.OrderSubmitApproval} />
                    {:else if scanNext === undefined || scanNeedsPayment}
                      <Label label={departments.string.OrderCompleteStage} />
                    {:else}
                      <Label
                        label={departments.string.OrderScanHandoff}
                        params={{ next: deptName(scanNext.department) || scanNext.name }}
                      />
                    {/if}
                  </button>
                {/if}
              {/if}
            </section>
          {/if}
          <header class="detail-title">
            <h3>{selected.number} {selected.title}</h3>
            {#if canEditInfo}<Button kind="regular" label={departments.string.OrderPage17} on:click={startEdit} />{/if}
            <button
              class="qr-btn"
              on:click={() => {
                showQr = !showQr
              }}>{L('二维码', 'QR code')}</button
            >
            {#if canCancel}
              <WorkMenu compact label={L('更多操作', 'More actions')} let:close>
                <button
                  class="danger"
                  on:click={() => {
                    close()
                    cancelOpen = !cancelOpen
                  }}>{L('取消订单', 'Cancel order')}</button
                >
              </WorkMenu>
            {/if}
          </header>
          {#key selected._id}
            <OrderPayment order={selected} {canPay} {busy} person={name} {act} />
          {/key}
          {#if awaitingPayment}<p class="hint"><Label label={departments.string.OrderPaymentRequired} /></p>{/if}
          {#if cancelOpen && canCancel}
            <div class="cancel-box">
              <p class="hint">
                {L(
                  '取消后订单不能再继续，所有待办会关闭，销售负责人会收到通知。必须写原因。',
                  'A cancelled order cannot continue; its to-dos close and the salesperson is told. A reason is required.'
                )}
              </p>
              <input bind:value={cancelReason} placeholder={L('取消原因', 'Reason')} />
              <button class="danger-text" disabled={busy || cancelReason.trim() === ''} on:click={cancelOrder}
                >{L('确认取消', 'Confirm cancel')}</button
              >
              <button
                disabled={busy}
                on:click={() => {
                  cancelOpen = false
                }}>{L('不取消', 'Keep order')}</button
              >
            </div>
          {/if}
          {#if selected.state === 'cancelled'}
            <div class="pending"><StatusTag status="muted" text={L('已取消', 'Cancelled')} /></div>
          {/if}
          {#if showQr}
            <div class="qr-box">
              {#if qrImage !== ''}<img src={qrImage} alt={selected.number} />{/if}
              <div>
                <b>{L('公司内部二维码', 'QR code for staff')}</b>
                <p class="hint">
                  {L(
                    '贴在机器或图纸上，扫码就打开这张订单。',
                    'Stick it on the machine or drawings; scanning opens this order.'
                  )}
                </p>
                <button on:click={printQr}>{L('打印', 'Print')}</button>
              </div>
            </div>
            {#key selected._id}<OrderShareBox order={selected} />{/key}
          {/if}
          {#if selected.state === 'pending'}
            <div class="pending">
              <StatusTag status="waiting" text={L('未开始', 'Not started')} />
              {#if canStart}<button
                  class="big"
                  disabled={busy || awaitingPayment}
                  on:click={() => act('start', { stage: selected?.stages[0]?.id })}>▶ {L('开始流程', 'Start')}</button
                >{/if}
            </div>
          {/if}
          <p class="hint">
            <Label
              label={departments.string.OrderOrderInfo}
              params={{ customer: selected.customer, owner: name(selected.salesOwner) }}
            />{#if selected.note}
              · {selected.note}{/if}
          </p>
        {/if}
        <div class="progress-header">
          {#if !adjusting}
            <div class="order-progress">
              {#if stage && selected.state !== 'cancelled'}
                <div>
                  <Label
                    label={departments.string.OrderStageProgress}
                    params={{
                      current: selected.current + 1,
                      total: selected.stages.length,
                      stage: stage.name,
                      assignee: name(stage.assignee)
                    }}
                  />
                  {#if awaitingPayment}
                    · <Label label={departments.string.OrderStartsAfterPayment} />{/if}
                  {#if stage.startedOn !== undefined}
                    · <Label
                      label={departments.string.OrderElapsed}
                      params={{ duration: days(stage.startedOn) }}
                    />{/if}
                  {#if countdown(stage) !== undefined}{@const left = countdown(stage)}
                    · <StatusTag status={left?.late === true ? 'late' : 'active'} text={left?.text} />{/if}
                  {#if stage.status === 'approval'}
                    · <StatusTag
                      status="approval"
                      label={departments.string.OrderAwaitingApproval}
                    />{:else if stage.status === 'active'}
                    · <StatusTag status="active" label={departments.string.OrderInProgress} />{/if}
                  {#if returned}
                    · <Label label={departments.string.OrderReturned} />{/if}
                  {#if stepProgress(stage)}{@const at = stepProgress(stage)}
                    <small class="at-step"
                      >{#if at?.name}{at.name}{#if at.text}{' · '}<span class:late={at.late}>{at.text}</span>{/if} ·
                      {/if}{at?.done}/{at?.total}</small
                    >{/if}
                </div>
              {:else if selected.state === 'done'}
                <div>
                  <Label label={departments.string.OrderAllStagesDone} params={{ count: selected.stages.length }} />
                </div>
              {/if}
            </div>
          {/if}
          {#if active && canInsert}
            <button
              type="button"
              on:click={() => {
                adjusting = !adjusting
                openStage = ''
              }}
              >{adjusting
                ? local(departments.string.OrderFinishAdjustment)
                : local(departments.string.OrderAdjustFlow)}</button
            >
          {/if}
        </div>
        {#if adjusting}
          <OrderFlowChart
            cards={selected.stages.map((item) => ({
              ...item,
              department: deptName(item.department),
              assignee: item.assignee ? name(item.assignee) : undefined
            }))}
            departments={liveDepts.map((dept) => ({ id: dept._id, name: dept.name }))}
            editable={active && canInsert && !busy}
            firstEditable={selected.current + 1}
            selected={openStage}
            on:select={(event) => {
              openStage = openStage === event.detail ? '' : event.detail
            }}
            on:dropDepartment={(event) => insertDepartment(event.detail.id, event.detail.position)}
            on:dropStage={(event) => reorder(event.detail.id, event.detail.position)}
          />
        {:else}
          <OrderStepper
            stages={selected.stages}
            current={selected.current}
            selected={inspected?.id ?? ''}
            department={deptName}
            person={name}
            {countdown}
            {awaitingPayment}
            on:select={(event) => {
              openStage = event.detail
            }}
          />
        {/if}
        {#if inspected !== undefined}
          <div class="card">
            <div>
              <b>{inspected.name}</b>
              {#if inspected.department && deptName(inspected.department) !== inspected.name}
                · {deptName(inspected.department)}{/if}
              {#if inspected.doneOn}
                · {time(inspected.doneOn)}{:else if inspected.startedOn && inspected.status !== 'waiting'}
                · <Label
                  label={departments.string.OrderElapsed}
                  params={{ duration: days(inspected.startedOn) }}
                />{/if}
            </div>
            <label
              ><Label label={departments.string.OrderPage9} />
              {#if active && (owner || inspectedRole === 'admin' || inspectedRole === 'supervisor') && inspected.status !== 'done'}
                <DropdownLabels
                  selected={inspected.assignee ?? ''}
                  autoSelect={false}
                  disabled={busy}
                  items={[
                    { id: '', label: local(departments.string.OrderUnassigned) },
                    ...workers(inspected.department).flatMap((worker) =>
                      worker.personUuid == null ? [] : [{ id: worker.personUuid, label: formatName(worker.name) }]
                    )
                  ]}
                  on:selected={(event) => assignTo(event.detail, inspected?.id)}
                />
              {:else}<span>{name(inspected.assignee)}</span>{/if}
            </label>
            {#each inspected.steps as part, i (part.id ?? i)}
              {@const remaining = stepCountdown(
                inspected.status === 'waiting' ? { ...part, startedOn: undefined } : part,
                now
              )}
              <div class="substep">
                <label>
                  <input
                    type="checkbox"
                    checked={part.done}
                    disabled={busy ||
                      !active ||
                      inspected.id !== stage?.id ||
                      inspected.status !== 'active' ||
                      !(lead || inCharge || part.assignee === me.uuid)}
                    on:change={(event) => {
                      event.currentTarget.checked = part.done
                      void act('step', { step: i, stepId: part.id })
                    }}
                  />
                  {part.name}
                </label>
                {#if part.assignee}<span>{name(part.assignee)}</span>{/if}
                {#if remaining}<span class:late={remaining.state === 'overdue'}
                    ><Label label={stepLabels[remaining.state]} params={{ count: remaining.count }} /></span
                  >{/if}
                {#if canManageSteps}
                  <WorkMenu compact label={L('更多操作', 'More actions')} let:close>
                    <button
                      disabled={busy}
                      on:click={() => {
                        close()
                        editSubstep(i, part)
                      }}><Label label={departments.string.StepEdit} /></button
                    >
                    <button
                      disabled={busy}
                      on:click={() => {
                        close()
                        if (window.confirm(local(departments.string.StepConfirm))) {
                          void act('stepRemove', { stage: inspected?.id, step: i, stepId: part.id, name: part.name })
                        }
                      }}><Label label={departments.string.StepRemove} /></button
                    >
                  </WorkMenu>
                {/if}
              </div>
            {/each}
            {#if canManageSteps}
              {#if editStep !== undefined}
                <div class="row">
                  <StepFields
                    bind:value={draft}
                    {staff}
                    team={liveDepts.find((dept) => dept._id === inspected?.department)}
                  />
                  <button disabled={busy || !draft.name.trim() || !validDays(draft.estimateDays)} on:click={saveSubstep}
                    ><Label label={departments.string.OrderPage15} /></button
                  >
                  <button
                    on:click={() => {
                      editStep = undefined
                    }}><Label label={departments.string.OrderPage16} /></button
                  >
                </div>
              {:else}
                <Button
                  kind="regular"
                  disabled={busy || inspected.steps.length >= 50}
                  label={departments.string.FlowAddStep}
                  on:click={() => {
                    editSubstep(-1)
                  }}
                />
              {/if}
            {/if}
            {#if active && stage !== undefined && inspected.id === stage.id && stage.status === 'approval'}
              <p><Label label={departments.string.OrderPage19} /></p>
              {#if canApprove}
                <div class="row">
                  <Button
                    kind="regular"
                    label={departments.string.OrderPage21}
                    disabled={busy}
                    on:click={() => act('approve')}
                  />
                  <EditBox placeholder={departments.string.OrderRejectionReason} bind:value={reason} />
                  <Button
                    kind="regular"
                    label={departments.string.OrderPage22}
                    disabled={busy || reason.trim() === ''}
                    on:click={() => act('reject', { reason })}
                  />
                </div>
              {/if}
            {:else if active && stage !== undefined && inspected.id === stage.id && stage.status === 'active'}
              <div class="row">
                <button disabled={busy || !(lead || inCharge)} on:click={() => act('complete')}
                  >{stage.approval
                    ? local(departments.string.OrderSubmitApproval)
                    : local(departments.string.OrderHandOff)}</button
                >
              </div>
              <div class="row">
                <EditBox placeholder={departments.string.OrderExplainIssue} bind:value={reason} />
                <button disabled={busy || !canWork || reason.trim() === ''} on:click={() => act('escalate', { reason })}
                  ><Label label={departments.string.OrderPage23} /></button
                >
              </div>
              {#if lead && selected.current > 0}
                <div class="row">
                  <DropdownLabels
                    selected={returnTarget}
                    autoSelect={false}
                    disabled={busy}
                    items={[
                      { id: '', label: local(departments.string.OrderReturnTo) },
                      ...selected.stages.slice(0, selected.current).map((item) => ({ id: item.id, label: item.name }))
                    ]}
                    on:selected={(event) => {
                      returnTarget = event.detail
                      returnPerson = ''
                    }}
                  />
                  <DropdownLabels
                    selected={returnPerson}
                    autoSelect={false}
                    disabled={busy}
                    items={[
                      { id: '', label: local(departments.string.OrderKeepAssignee) },
                      ...workers(selected.stages.find((item) => item.id === returnTarget)?.department).flatMap(
                        (worker) =>
                          worker.personUuid == null ? [] : [{ id: worker.personUuid, label: formatName(worker.name) }]
                      )
                    ]}
                    on:selected={(event) => {
                      returnPerson = event.detail
                    }}
                  />
                  <button disabled={busy || returnTarget === '' || reason.trim() === ''} on:click={sendReturn}
                    ><Label label={departments.string.OrderPage29} /></button
                  >
                </div>
              {/if}
            {/if}
          </div>
        {:else if selected.state === 'done'}
          <p class="ok"><Label label={departments.string.OrderPage27} /></p>
        {/if}

        {#key selected._id}
          <OrderPhotos order={selected} admin={canScanGlobally} person={name} bind:photos bind:ask={photoStage} />
        {/key}

        <h4><Label label={departments.string.OrderPage24} /></h4>
        <ul class="people">
          {#each contacts(selected) as c (c.stage.id)}
            {@const wa = whatsapp(c.who)}
            <li>
              <span>{c.stage.name}：{name(c.who)}</span>
              {#if c.who !== me.uuid}<Button
                  kind="regular"
                  label={departments.string.OrderPage28}
                  on:click={() => chat(c.who)}
                />{/if}
              {#if wa !== undefined}<a href={wa} target="_blank" rel="noopener">🟢 WhatsApp</a>{/if}
            </li>
          {/each}
        </ul>

        <OrderLinks order={selected} {depts} />
        <div class="order-files">
          {#key selected._id}
            <Component
              is={attachmentsComponent}
              props={{
                objectId: selected._id,
                _class: departments.class.Order,
                space: selected.space,
                readonly: !moduleCanEdit,
                attachments: attachmentCount
              }}
            />
          {/key}
        </div>

        <h4><Label label={departments.string.OrderPage25} /></h4>
        <ul class="history">
          {#each showAllHistory ? history : history.slice(0, 3) as entry (entry.key)}
            {#if entry.action !== undefined}
              {@const a = entry.action}
              <li>
                <span class="hint">{time(a.createdOn ?? a.modifiedOn)}</span>
                {a.auto === true && a.kind !== 'takeover'
                  ? local(departments.string.OrderAutomatic)
                  : name(a.actor)}：{a.kind === 'complete' && a.auto === true
                    ? local(departments.string.OrderPaymentCompletedStage)
                    : a.kind === 'complete' && selected.stages.find((item) => item.id === a.stage)?.approval
                      ? local(departments.string.OrderApprovalSubmitted)
                      : kindText[a.kind]}（{selected.stages.find((s) => s.id === a.stage)?.name ?? ''}{a.kind === 'return'
                        ? ` → ${selected.stages.find((s) => s.id === a.target)?.name ?? ''}`
                        : ''}{a.kind === 'assign' ? ` → ${name(a.assignee)}` : ''}{a.kind === 'insert' ||
                a.kind.startsWith('step')
                          ? ` → ${a.name ?? ''}`
                          : ''}）{a.kind === 'takeover'
                            ? ' · ' + local(departments.string.OrderFormerAssignee, { person: name(a.previousAssignee) })
                            : ''}{a.reason ? `：${a.reason}` : ''}
              </li>
            {:else if entry.photo !== undefined}
              {@const photo = entry.photo}
              <li>
                <span class="hint">{time(entry.at)}</span>
                {name(photo.actor)}：{L('上传了照片', 'added a photo')}（{selected.stages.find(
                  (s) => s.id === photo.stage
                )?.name ?? ''}）
                <button
                  type="button"
                  class="history-photo"
                  aria-label={L('看大图', 'Open photo')}
                  on:click={() => {
                    openOrderPhoto(photo, selected?.number ?? '')
                  }}><img src={photo.thumb} alt="" /></button
                >
              </li>
            {:else if entry.problem !== undefined}
              {@const event = entry.problem.history[0]}
              <li>
                <span class="hint">{time(entry.at)}</span>
                {name(event.actor)} · <Label
                  label={departments.string.ProblemOrderHistory}
                  params={{ department: event.departmentName }}
                />
                · {event.note}
              </li>
            {/if}
          {/each}
          {#if history.length === 0}<li class="hint"><Label label={departments.string.OrderPage26} /></li>{/if}
        </ul>
        {#if history.length > 3}
          <div>
            <button
              type="button"
              aria-expanded={showAllHistory}
              on:click={() => {
                showAllHistory = !showAllHistory
              }}
            >
              {showAllHistory
                ? local(departments.string.OrderCollapse)
                : local(departments.string.OrderShowAll, { count: history.length })}
            </button>
          </div>
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .history-photo {
    display: block;
    margin-top: 0.35rem;
    padding: 0;
    width: 6rem;
    height: 3.4rem;
    min-height: 0;
    overflow: hidden;
    border-radius: 0.35rem;
  }
  .history-photo img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .create > .flow-picker {
    max-width: 100%;
    flex: 1 0 100%;
    min-width: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    box-sizing: border-box;
  }
  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(9rem, 100%), 1fr));
    gap: 0.65rem;
  }
  .choices button {
    display: grid;
    gap: 0.25rem;
    text-align: start;
    padding: 0.8rem;
    color: var(--theme-heading);
    background: var(--theme-surface);
    border-radius: 0.5rem;
  }
  .choices button[aria-pressed='true'] {
    border-color: var(--theme-accent);
    background: var(--theme-active-surface);
  }
  .choices small,
  .substep span {
    color: var(--theme-muted);
  }
  .substep {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.7rem 0;
    border-top: 1px solid var(--theme-line);
    flex-wrap: wrap;
  }
  .substep label {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex: 1 1 9rem;
    overflow-wrap: anywhere;
  }
  .substep input {
    width: 18px;
    height: 18px;
    accent-color: var(--theme-accent);
  }
  .stage-steps {
    display: grid;
    gap: 0.65rem;
    justify-items: start;
    padding: 0.8rem;
    border: 1px solid var(--theme-line);
    border-radius: 0.5rem;
  }
  .at-step {
    display: block;
    color: var(--theme-muted);
  }
  .at-step .late {
    color: var(--theme-overdue);
    font-weight: 600;
  }
  .substep span.late {
    color: var(--theme-overdue);
    font-weight: 600;
  }

  .cancel-box {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin: 0.5rem 0;
  }
  .cancel-box .hint {
    flex-basis: 100%;
    margin: 0;
  }
  .scan-btn,
  .qr-btn {
    margin-left: 0.5rem;
    padding: 0.25rem 0.75rem;
    border-radius: 0.375rem;
    border: 1px solid var(--theme-divider-color);
    background: var(--theme-button-default);
    color: var(--theme-caption-color);
    cursor: pointer;
    font-size: 0.8rem;
    font-weight: 500;
  }
  .scan-handoff {
    padding: 1rem;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.5rem;
    display: grid;
    gap: 0.5rem;
  }
  .scan-handoff button {
    min-height: 3rem;
    font-weight: 600;
    color: var(--theme-link-color);
  }
  .start-later {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.8rem;
  }
  .qr-box {
    display: flex;
    gap: 1rem;
    align-items: center;
    margin: 0.5rem 0;
  }
  .qr-box img {
    width: 9rem;
    height: 9rem;
    background: #fff;
    padding: 0.25rem;
    border-radius: 0.25rem;
  }
  .pending {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin: 0.5rem 0;
  }
  .big {
    padding: 0.6rem 1.4rem;
    font-size: 1rem;
    border-radius: 0.5rem;
    border: none;
    background: var(--theme-accent);
    color: var(--theme-on-accent);
    cursor: pointer;
  }
  .scanned {
    margin: 0;
    color: var(--theme-link-color);
    font-size: 0.8rem;
  }
  @media (max-width: 720px) {
    .big {
      width: 100%;
      padding: 0.9rem;
      font-size: 1.1rem;
    }
    .qr-box {
      flex-direction: column;
      align-items: flex-start;
    }
  }
  .order-files {
    margin: 0.75rem 0;
  }
  .edit-btn {
    margin-left: 0.75rem;
    font-size: 0.75rem;
    font-weight: 400;
  }
  .edit-info {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-bottom: 0.75rem;
  }
  .edit-info label {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .edit-info input {
    flex: 1;
  }
  .edit-info div {
    display: flex;
    gap: 0.5rem;
  }
  .late {
    color: var(--theme-overdue);
    font-weight: 500;
  }
  .orders {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 1rem 1.25rem;
    overflow: auto;
    height: 100%;
  }
  .progress-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .progress-header button {
    margin-inline-start: auto;
    white-space: nowrap;
  }
  .order-progress {
    flex: 1;
    min-width: 0;
    color: var(--theme-caption-color);
  }
  .head {
    display: grid;
    gap: var(--theme-work-gap);
  }
  .head > button {
    justify-self: start;
  }
  .orders-heading,
  .heading-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--theme-work-gap);
  }
  .orders-heading h1 {
    margin: 0;
  }
  .tabs .work-surface-count {
    margin-inline-start: var(--theme-work-gap-xs);
    padding-inline: var(--theme-work-gap-xs);
    border-radius: var(--theme-card-radius);
    background: var(--theme-active-surface);
  }
  .heading-actions .scan-btn {
    margin: 0;
    min-height: var(--theme-row-control-height);
  }
  h2,
  h3,
  h4 {
    margin: 0;
  }
  .tabs {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
    align-items: center;
    border-bottom: 1px solid var(--theme-line);
  }
  .tabs button,
  .scan-btn {
    white-space: normal;
  }
  .create,
  .row {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    align-items: center;
  }
  /* The new-order fields look like boxes, so it is clear where to type. */
  .create {
    flex-shrink: 0;
    padding: 0.6rem;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.5rem;
  }
  .create > :global(*:not(label):not(button):not(.flow-picker)) {
    flex: 1 1 10rem;
    min-width: 8rem;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.375rem;
    background: var(--theme-bg-color);
  }
  .create .start-later input {
    margin: 0;
    flex: none;
    width: auto;
    min-width: 0;
  }
  .detail {
    position: relative;
  }
  .detail-title {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--theme-work-gap);
  }
  .detail-title h3 {
    flex: 1 1 12rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .detail-title .qr-btn {
    margin: 0;
  }
  .danger-text {
    color: var(--theme-danger);
  }
  .detail-close {
    align-self: flex-end;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 0.375rem;
    border: 1px solid var(--theme-divider-color);
    background: var(--theme-button-default);
    color: var(--theme-caption-color);
    cursor: pointer;
  }
  .detail-close:hover {
    background: var(--theme-button-hovered);
  }
  .create input {
    flex: 1 1 10rem;
  }
  .row input {
    flex: 1 1 14rem;
  }
  input,
  select,
  button {
    color: var(--theme-content-color);
    background: var(--theme-button-default);
    border: 1px solid var(--theme-button-border);
    padding: 0.4rem 0.6rem;
    border-radius: 0.3rem;
    font: inherit;
  }
  button {
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .body {
    display: flex;
    gap: 1rem;
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .order-list {
    flex: 1 1 28rem;
    max-width: 100%;
    min-width: 0;
    container-type: inline-size;
  }
  .order-identity button {
    display: grid;
    justify-items: start;
    justify-content: start;
    gap: var(--theme-work-gap-xs);
    width: 100%;
    text-align: start;
    border: 0;
    background: transparent;
    padding: 0;
    color: var(--theme-link-color);
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .order-identity button span {
    color: var(--theme-muted);
    font-size: var(--theme-section-size);
  }
  .cell-caption {
    display: none;
  }
  @container (max-width: 49rem) {
    .order-list table,
    .order-list tbody {
      display: block;
    }
    .order-list thead {
      display: none;
    }
    tbody tr {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--theme-work-gap-xs) var(--theme-work-gap-md);
      padding: var(--theme-work-gap) var(--theme-card-padding);
      border-block-end: 1px solid var(--theme-line);
    }
    tbody td {
      min-width: 0;
      border: 0;
      padding: 0;
    }
    .order-identity,
    .table-empty {
      grid-column: 1 / -1;
    }
    .cell-caption {
      display: block;
      color: var(--theme-muted);
      font-size: var(--theme-section-size);
    }
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
  th,
  td {
    text-align: start;
    padding: var(--theme-work-gap-xs) var(--theme-work-gap);
    border-bottom: 1px solid var(--theme-line);
    overflow-wrap: anywhere;
  }
  tbody tr {
    cursor: pointer;
  }
  tbody tr.sel {
    background: var(--theme-button-hovered);
  }
  .detail {
    flex: 1 1 26rem;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    border: 1px solid var(--theme-divider-color);
    border-radius: 0.5rem;
    padding: 0.8rem;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.6rem;
    border-radius: 0.4rem;
    background: var(--theme-button-default);
  }
  .card label {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .people,
  .history {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .people li {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .people a {
    color: var(--theme-link-color);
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
    color: var(--theme-success-text);
    margin: 0;
  }

  .create,
  .detail {
    border-radius: var(--theme-card-radius);
    padding: var(--theme-card-padding);
  }
  .card {
    background: var(--theme-column-background);
    border-radius: var(--theme-card-radius);
  }
  .tabs button:not(.scan-btn) {
    min-height: var(--theme-row-control-height);
    background: transparent;
    border: 0;
    border-radius: 0;
    border-bottom: 2px solid transparent;
  }
  .tabs button.on {
    border-bottom-color: var(--theme-accent);
    color: var(--theme-accent);
  }
</style>
