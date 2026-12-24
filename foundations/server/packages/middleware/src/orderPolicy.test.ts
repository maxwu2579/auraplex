// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { type DepartmentRole } from './departmentPolicy'
import {
  canChangeFlow,
  canCreateOrder,
  validFlowName,
  canEditOrder,
  canOrderAction,
  type OrderLike,
  type RoleOf
} from './orderPolicy'

// sales: Wang (employee); production: Ming (admin), Qiang (supervisor), Li (employee), Wang reader
const roles: Record<string, Record<string, DepartmentRole>> = {
  sales: { wang: 'employee' },
  production: { ming: 'admin', qiang: 'supervisor', li: 'employee', zhao: 'reader' }
}
const roleOf: RoleOf = (department, person) => (department === undefined ? undefined : roles[department]?.[person])

const order = (): OrderLike => ({
  salesOwner: 'wang',
  current: 1,
  state: 'active',
  stages: [
    { id: 's', department: 'sales', status: 'done', steps: [] },
    { id: 'p', department: 'production', status: 'active', assignee: 'li', steps: [{ name: '切割', done: false }] },
    { id: 'e', department: 'engineering', status: 'waiting', steps: [] }
  ]
})

test('the person in charge finishes their stage; others in the department cannot', () => {
  expect(canOrderAction(order(), { kind: 'complete', stage: 'p' }, 'li', false, roleOf)).toBe(true)
  expect(canOrderAction(order(), { kind: 'complete', stage: 'p' }, 'qiang', false, roleOf)).toBe(true)
  expect(canOrderAction(order(), { kind: 'complete', stage: 'p' }, 'zhao', false, roleOf)).toBe(false)
  expect(canOrderAction(order(), { kind: 'complete', stage: 'p' }, 'wang', false, roleOf)).toBe(false)
  expect(canOrderAction(order(), { kind: 'complete', stage: 'e' }, 'li', false, roleOf)).toBe(false)
})

test('supervisors assign people of their own department only', () => {
  expect(canOrderAction(order(), { kind: 'assign', stage: 'p', assignee: 'li' }, 'qiang', false, roleOf)).toBe(true)
  expect(canOrderAction(order(), { kind: 'assign', stage: 'p', assignee: 'zhao' }, 'qiang', false, roleOf)).toBe(false)
  expect(canOrderAction(order(), { kind: 'assign', stage: 'p', assignee: 'wang' }, 'qiang', false, roleOf)).toBe(false)
  expect(canOrderAction(order(), { kind: 'assign', stage: 'p', assignee: 'li' }, 'li', false, roleOf)).toBe(false)
  expect(canOrderAction(order(), { kind: 'assign', stage: 's', assignee: 'wang' }, 'qiang', false, roleOf)).toBe(false)
})

test('staff escalate with a reason; only supervisors return, to an earlier stage', () => {
  expect(canOrderAction(order(), { kind: 'escalate', stage: 'p', reason: '图纸有问题' }, 'li', false, roleOf)).toBe(
    true
  )
  expect(canOrderAction(order(), { kind: 'escalate', stage: 'p', reason: ' ' }, 'li', false, roleOf)).toBe(false)
  expect(
    canOrderAction(order(), { kind: 'return', stage: 'p', target: 's', reason: '价格' }, 'li', false, roleOf)
  ).toBe(false)
  expect(
    canOrderAction(order(), { kind: 'return', stage: 'p', target: 's', reason: '价格' }, 'qiang', false, roleOf)
  ).toBe(true)
  expect(
    canOrderAction(order(), { kind: 'return', stage: 'p', target: 'e', reason: '价格' }, 'qiang', false, roleOf)
  ).toBe(false)
  expect(canOrderAction(order(), { kind: 'return', stage: 'p', target: 's' }, 'qiang', false, roleOf)).toBe(false)
})

test('steps are ticked by the person in charge; finished orders are frozen; super admins can do all', () => {
  expect(canOrderAction(order(), { kind: 'step', stage: 'p', step: 0 }, 'li', false, roleOf)).toBe(true)
  expect(canOrderAction(order(), { kind: 'step', stage: 'p', step: 3 }, 'li', false, roleOf)).toBe(false)
  expect(canOrderAction({ ...order(), state: 'done' }, { kind: 'complete', stage: 'p' }, 'li', false, roleOf)).toBe(
    false
  )
  expect(canOrderAction(order(), { kind: 'return', stage: 'p', target: 's', reason: 'x' }, 'boss', true, roleOf)).toBe(
    true
  )
})

test('orders are created by working members for themselves, without stages', () => {
  expect(canCreateOrder({ salesOwner: 'wang', title: 'A' }, 'wang', false, true)).toBe(true)
  expect(canCreateOrder({ salesOwner: 'li', title: 'A' }, 'wang', false, true)).toBe(false)
  expect(canCreateOrder({ salesOwner: 'wang' }, 'wang', false, false)).toBe(false)
  expect(canCreateOrder({ salesOwner: 'wang', stages: [{ id: 'x' }] }, 'wang', false, true)).toBe(false)
  expect(canEditOrder({ title: 'B' }, 'wang', false, order())).toBe(true)
  expect(canEditOrder({ stages: [] }, 'wang', false, order())).toBe(false)
  expect(canEditOrder({ title: 'B' }, 'li', false, order())).toBe(false)
})

test('department admins only change the sub-steps of their own stage', () => {
  const before = [
    { id: 's', name: '销售', department: 'sales', steps: [] },
    { id: 'p', name: '生产', department: 'production', steps: ['进货'] }
  ]
  const steps = [before[0], { ...before[1], steps: ['进货', '切割'] }]
  expect(canChangeFlow(before, steps, 'ming', false, roleOf)).toBe(true)
  expect(canChangeFlow(before, steps, 'qiang', false, roleOf)).toBe(false)
  expect(canChangeFlow(before, [before[1], before[0]], 'ming', false, roleOf)).toBe(false)
  expect(canChangeFlow(before, [before[1], before[0]], 'boss', true, roleOf)).toBe(true)
  expect(canChangeFlow(before, [before[0], before[0]], 'boss', true, roleOf)).toBe(false)
})

test('insert: department admins and super admins add a stage after the current one', () => {
  const insert = { kind: 'insert', stage: 'p', name: '销售补单', department: 'sales' }
  const extra = { adminSomewhere: true, departments: ['sales', 'production'] }
  expect(canOrderAction(order(), insert, 'ming', false, roleOf, extra)).toBe(true)
  expect(canOrderAction(order(), insert, 'boss', true, roleOf, { departments: ['sales'] })).toBe(true)
  expect(canOrderAction(order(), insert, 'qiang', false, roleOf, { departments: ['sales'] })).toBe(false)
  expect(canOrderAction(order(), insert, 'li', false, roleOf)).toBe(false)
  expect(canOrderAction(order(), { ...insert, name: ' ' }, 'ming', false, roleOf, extra)).toBe(false)
  expect(canOrderAction(order(), { ...insert, department: 'ghost' }, 'ming', false, roleOf, extra)).toBe(false)
  expect(canOrderAction(order(), { ...insert, stage: 'e' }, 'ming', false, roleOf, extra)).toBe(false)
  expect(canOrderAction({ ...order(), state: 'done' }, insert, 'ming', false, roleOf, extra)).toBe(false)
})

test('reorder accepts exactly the waiting suffix and insert checks its position', () => {
  const value = order()
  value.stages.push({ id: 'later', department: 'p', status: 'waiting', steps: [] })
  const stage = value.stages[value.current].id
  const waiting = value.stages
    .slice(value.current + 1)
    .map((item) => item.id)
    .reverse()
  const scope = { adminSomewhere: true, departments: ['p'] }
  expect(canOrderAction(value, { kind: 'reorder', stage, stageOrder: waiting }, 'admin', false, roleOf, scope)).toBe(
    true
  )
  expect(
    canOrderAction(value, { kind: 'reorder', stage, stageOrder: [stage, ...waiting] }, 'admin', false, roleOf, scope)
  ).toBe(false)
  expect(
    canOrderAction(
      value,
      { kind: 'insert', stage, name: '返工', department: 'p', position: value.current },
      'admin',
      false,
      roleOf,
      scope
    )
  ).toBe(false)
  expect(
    canOrderAction(
      value,
      { kind: 'insert', stage, name: '返工', department: 'p', position: value.stages.length },
      'admin',
      false,
      roleOf,
      scope
    )
  ).toBe(true)
})

test('approval and rejection are limited to the selected approver and owner', () => {
  const value = order()
  const stage = value.stages[value.current]
  stage.status = 'approval'
  Object.assign(stage, { approval: { by: 'person', person: 'li' } })
  expect(canOrderAction(value, { kind: 'approve', stage: stage.id }, 'li', false, roleOf)).toBe(true)
  expect(canOrderAction(value, { kind: 'approve', stage: stage.id }, 'qiang', false, roleOf)).toBe(false)
  expect(canOrderAction(value, { kind: 'reject', stage: stage.id }, 'boss', true, roleOf)).toBe(false)
  expect(canOrderAction(value, { kind: 'reject', stage: stage.id, reason: '缺资料' }, 'boss', true, roleOf)).toBe(true)
})

test('a pending order is started by its salesperson or an administrator', () => {
  const pending = {
    ...order(),
    state: 'pending',
    current: 0,
    stages: order().stages.map((it) => ({ ...it, status: 'waiting' }))
  }
  const start = { kind: 'start', stage: 's' }
  expect(canOrderAction(pending, start, 'wang', false, roleOf)).toBe(true)
  expect(canOrderAction(pending, start, 'li', false, roleOf)).toBe(false)
  expect(canOrderAction(pending, start, 'ming', false, roleOf, { adminSomewhere: true })).toBe(true)
  expect(canOrderAction(pending, start, 'boss', false, roleOf, { maintainer: true })).toBe(true)
  expect(canOrderAction(pending, { kind: 'start', stage: 'p' }, 'wang', false, roleOf)).toBe(false)
  expect(canOrderAction(order(), start, 'wang', false, roleOf)).toBe(false)
  expect(canOrderAction(pending, { kind: 'complete', stage: 's' }, 'wang', false, roleOf)).toBe(false)
  expect(canOrderAction(order(), { kind: 'scan', stage: 'p' }, 'unrelated', false, roleOf)).toBe(false)
  expect(canOrderAction(order(), { kind: 'scan', stage: 'p' }, 'ming', false, roleOf, { adminSomewhere: true })).toBe(
    true
  )
  expect(canCreateOrder({ salesOwner: 'wang', state: 'pending' }, 'wang', false, true)).toBe(true)
  expect(canCreateOrder({ salesOwner: 'wang', state: 'done' }, 'wang', false, true)).toBe(false)
})

test('people working on an order may link chat, tasks, document and folder once', () => {
  expect(canEditOrder({ channel: 'c1' }, 'li', false, order(), true)).toBe(true)
  expect(canEditOrder({ channel: 'c1' }, 'zhao', false, order(), false)).toBe(false)
  expect(canEditOrder({ channel: 'c2' }, 'li', false, { ...order(), channel: 'c1' } as any, true)).toBe(false)
  expect(canEditOrder({ folder: 'f1', linkSpaces: { folder: 'd1' } }, 'wang', false, order())).toBe(true)
  expect(canEditOrder({ channel: 'c1', title: 'x' }, 'li', false, order(), true)).toBe(false)
})

test('only super admins and company admins cancel an unfinished order, with a reason', () => {
  const cancel = { kind: 'cancel', stage: 'p', reason: '客户取消' }
  expect(canOrderAction(order(), cancel, 'boss', true, roleOf)).toBe(true)
  expect(canOrderAction(order(), cancel, 'admin', false, roleOf, { maintainer: true })).toBe(true)
  expect(canOrderAction(order(), cancel, 'ming', false, roleOf, { adminSomewhere: true })).toBe(false)
  expect(canOrderAction(order(), cancel, 'wang', false, roleOf)).toBe(false)
  expect(canOrderAction(order(), { ...cancel, reason: ' ' }, 'boss', true, roleOf)).toBe(false)
  expect(canOrderAction({ ...order(), state: 'pending' }, { ...cancel, stage: 's' }, 'boss', true, roleOf)).toBe(true)
  expect(canOrderAction({ ...order(), state: 'done' }, cancel, 'boss', true, roleOf)).toBe(false)
  expect(canOrderAction({ ...order(), state: 'cancelled' }, cancel, 'boss', true, roleOf)).toBe(false)
  // A cancelled order cannot move any more.
  expect(
    canOrderAction({ ...order(), state: 'cancelled' }, { kind: 'complete', stage: 'p' }, 'boss', true, roleOf)
  ).toBe(false)
})

test.each([
  ['wang', false, {}, true],
  ['sales-admin', false, {}, true],
  ['company-admin', false, { maintainer: true }, true],
  ['owner', true, {}, true],
  ['ming', false, { adminSomewhere: true }, false],
  ['sales-supervisor', false, {}, false]
] as const)('payment and revocation permissions for %s', (actor, owner, extra, allowed) => {
  const lookup: RoleOf = (department, person) => {
    if (department === 'sales' && person === 'sales-admin') return 'admin'
    if (department === 'sales' && person === 'sales-supervisor') return 'supervisor'
    return roleOf(department, person)
  }
  const value = order()
  expect(canOrderAction(value, { kind: 'paid', stage: 's' }, actor, owner, lookup, extra)).toBe(allowed)
  value.paidOn = 1
  expect(canOrderAction(value, { kind: 'unpaid', stage: 's', reason: 'Reconciled' }, actor, owner, lookup, extra)).toBe(
    allowed
  )
  expect(canOrderAction(value, { kind: 'unpaid', stage: 's', reason: ' ' }, actor, owner, lookup, extra)).toBe(false)
})

test('cancelled orders and direct order writes cannot set payment', () => {
  expect(canOrderAction({ ...order(), state: 'cancelled' }, { kind: 'paid', stage: 's' }, 'boss', true, roleOf)).toBe(
    false
  )
  expect(canCreateOrder({ salesOwner: 'wang', paidOn: 1 }, 'wang', false, true)).toBe(false)
  expect(canEditOrder({ paidOn: 1 }, 'wang', false, order())).toBe(false)
})

test('payment is required when starting or returning to a gated stage', () => {
  const value = order()
  value.stages[0].waitForPayment = true
  const start = { kind: 'start', stage: 's' }
  expect(canOrderAction({ ...value, state: 'pending' }, start, 'wang', false, roleOf)).toBe(false)
  expect(canOrderAction({ ...value, state: 'pending', paidOn: 1 }, start, 'wang', false, roleOf)).toBe(true)
  const back = { kind: 'return', stage: 'p', target: 's', reason: 'Review' }
  expect(canOrderAction(value, back, 'ming', false, roleOf)).toBe(false)
  expect(canOrderAction({ ...value, paidOn: 1 }, back, 'ming', false, roleOf)).toBe(true)
})

test('current assignee and department members can record scans without gaining completion or approval rights', () => {
  const value = order()
  const current = value.stages[value.current]
  const scan = { kind: 'scan', stage: current.id }
  expect(canOrderAction(value, scan, 'li', false, roleOf)).toBe(true)
  expect(canOrderAction(value, scan, 'zhao', false, roleOf)).toBe(true)
  expect(canOrderAction(value, scan, 'wang', false, roleOf)).toBe(false)
  expect(canOrderAction(value, { kind: 'scan', stage: value.stages[0].id }, 'li', false, roleOf)).toBe(false)
  expect(canOrderAction(value, { ...scan, kind: 'complete' }, 'zhao', false, roleOf)).toBe(false)
  current.status = 'approval'
  Object.assign(current, { approval: { by: 'deptAdmins' } })
  expect(canOrderAction(value, scan, 'li', false, roleOf)).toBe(true)
  expect(canOrderAction(value, { ...scan, kind: 'complete' }, 'li', false, roleOf)).toBe(false)
  expect(canOrderAction(value, { ...scan, kind: 'approve' }, 'li', false, roleOf)).toBe(false)
})

const draftStage = {
  id: 'p',
  name: 'Production',
  department: 'production',
  steps: [{ name: 'Cut', assignee: 'li', estimateDays: 1 }]
}

test('presets keep the existing create gate, free flows require a live admin or owner', () => {
  for (const flow of [undefined, 'standard', 'custom', 'overhaul', 'procurement']) {
    expect(canCreateOrder({ flow, salesOwner: 'li' }, 'li', false, true)).toBe(true)
    expect(canCreateOrder({ flow, salesOwner: 'li' }, 'li', false, false)).toBe(false)
    const changed = (actor: string, stages: unknown): boolean =>
      canCreateOrder(
        { flow, salesOwner: actor, customStages: stages },
        actor,
        actor === 'boss',
        true,
        ['production'],
        roleOf
      )
    expect(changed('boss', [draftStage])).toBe(true)
    expect(changed('ming', [draftStage])).toBe(true)
    expect(changed('boss', [{ ...draftStage, department: undefined, steps: [] }])).toBe(true)
    for (const actor of ['qiang', 'li']) expect(changed(actor, [draftStage])).toBe(false)
    for (const stages of [undefined, [], [{ ...draftStage, name: '' }]]) expect(changed('boss', stages)).toBe(false)
  }
  expect(canCreateOrder({ flow: 'other' }, 'boss', true, true)).toBe(false)
  const create = (actor: string, ids = ['production']): boolean =>
    canCreateOrder(
      {
        salesOwner: actor,
        flow: 'free',
        customStages: [draftStage]
      },
      actor,
      actor === 'boss',
      true,
      ids,
      roleOf
    )
  expect(create('ming')).toBe(true)
  expect(create('boss')).toBe(true)
  expect(create('ming', [])).toBe(false)
  for (const actor of ['maintainer', 'qiang', 'li']) expect(create(actor)).toBe(false)
  for (const change of [{ flow: 'free' }, { customStages: [draftStage] }]) {
    expect(canEditOrder(change, 'boss', true, order())).toBe(false)
  }
})

test('templates and custom flows validate all stages, including assignees and bounds', () => {
  const step = draftStage.steps[0]
  for (const stages of [
    [],
    [draftStage, draftStage],
    [{ ...draftStage, name: ' ' }],
    [{ ...draftStage, department: 'archived' }],
    [{ ...draftStage, limitDays: 0 }],
    [{ ...draftStage, steps: Array(51).fill(step) }],
    Array.from({ length: 31 }, (_, i) => ({ ...draftStage, id: String(i) })),
    ...[{ name: '' }, { assignee: 'zhao' }, { assignee: 'wang' }, { estimateDays: -1 }, { estimateDays: 1.2 }].map(
      (patch) => [{ ...draftStage, steps: [{ ...step, ...patch }] }]
    )
  ]) {
    expect(canChangeFlow([], stages, 'boss', true, roleOf, ['production'])).toBe(false)
    expect(canCreateOrder({ flow: 'free', customStages: stages }, 'boss', true, true, ['production'], roleOf)).toBe(
      false
    )
  }
  const unassigned = [{ ...draftStage, department: undefined, steps: ['Legacy'] }]
  expect(canChangeFlow([], unassigned, 'boss', true, roleOf, [])).toBe(true)
  expect(canCreateOrder({ flow: 'free', customStages: unassigned }, 'boss', true, true)).toBe(false)
  expect(canChangeFlow([draftStage], [draftStage], 'wang', false, roleOf)).toBe(true)
  expect(canChangeFlow([draftStage], [{ ...draftStage, steps: [] }], 'wang', false, roleOf)).toBe(false)
})

test.each(['stepAdd', 'stepEdit', 'stepRemove'])('%s requires a lead on an unfinished stage', (kind) => {
  const doc = order()
  const action = { kind, stage: 'p', step: 0, name: 'Cut', assignee: 'li' }
  for (const actor of ['boss', 'ming', 'qiang', 'li', 'wang', 'zhao', 'maintainer']) {
    expect(canOrderAction(doc, action, actor, actor === 'boss', roleOf)).toBe(['boss', 'ming', 'qiang'].includes(actor))
  }
  if (kind !== 'stepRemove') {
    expect(canOrderAction(doc, { ...action, assignee: 'zhao' }, 'boss', true, roleOf)).toBe(false)
    expect(canOrderAction(doc, { ...action, estimateDays: 0 }, 'boss', true, roleOf)).toBe(false)
  }
  doc.state = 'pending'
  doc.stages[1].status = 'waiting'
  expect(canOrderAction(doc, action, 'ming', false, roleOf)).toBe(true)
  doc.stages[1].status = 'done'
  expect(canOrderAction(doc, action, 'boss', true, roleOf)).toBe(false)
  doc.stages[1].status = 'active'
  for (const state of ['cancelled', 'done']) {
    expect(canOrderAction({ ...doc, state }, action, 'boss', true, roleOf)).toBe(false)
  }
})

test('a step assignee may only check their own step, never finish the stage', () => {
  const doc = order()
  doc.stages[1].steps.push({ id: 'mine', name: 'Polish', assignee: 'helper', done: false })
  const action = { kind: 'step', stage: 'p', stepId: 'mine' }
  expect(canOrderAction(doc, action, 'helper', false, roleOf)).toBe(true)
  expect(canOrderAction(doc, { kind: 'step', stage: 'p', step: 0 }, 'helper', false, roleOf)).toBe(false)
  expect(canOrderAction(doc, { ...action, kind: 'complete' }, 'helper', false, roleOf)).toBe(false)
})

test('added flows need a name, presets never take one, and orders may only use a stored flow', () => {
  expect(validFlowName('new-flow', 'After-sales')).toBe(true)
  for (const name of [undefined, '', '  ', 5, 'x'.repeat(41)]) expect(validFlowName('new-flow', name)).toBe(false)
  expect(validFlowName('departments:ids:OrderFlow', undefined)).toBe(true)
  expect(validFlowName('departments:ids:OrderFlow', 'Renamed')).toBe(false)
  const create = (extra: Record<string, unknown>, stored: boolean): boolean =>
    canCreateOrder({ salesOwner: 'li', flow: 'new-flow', ...extra }, 'li', false, true, ['production'], roleOf, stored)
  expect(create({}, true)).toBe(true)
  expect(create({}, false)).toBe(false)
  expect(create({ customStages: [draftStage] }, true)).toBe(false)
  expect(create({ customStages: [draftStage] }, false)).toBe(false)
  expect(create({ flowName: 'Fake' }, true)).toBe(false)
})

test('part payments keep a share, never an amount, and may release the next stage', () => {
  const value = order()
  const can = (action: Record<string, unknown>, changed: Record<string, unknown> = {}, actor = 'wang'): boolean =>
    canOrderAction(
      { ...value, ...changed },
      { kind: 'paid', stage: value.stages[0].id, ...action },
      actor,
      false,
      roleOf
    )
  expect(can({})).toBe(true)
  expect(can({ paidPercent: 50, release: true, paidNote: 'deposit' })).toBe(true)
  for (const bad of [
    { paidPercent: 0 },
    { paidPercent: 101 },
    { paidPercent: 33.3 },
    { paidPercent: 100, release: true },
    { release: 'yes', paidPercent: 50 },
    { paidAmount: '900' },
    { paidNote: 5 }
  ]) {
    expect(can(bad)).toBe(false)
  }
  expect(can({ paidPercent: 50 }, {}, 'nobody')).toBe(false)
  expect(can({ paidPercent: 50 }, { paidOn: 1 })).toBe(false)
  expect(can({ kind: 'payNote', paidNote: 'rest in May' }, { paidOn: 1 })).toBe(true)
  expect(can({ kind: 'payNote', paidNote: 'x', paidPercent: 50 })).toBe(false)
  expect(can({ kind: 'unpaid', reason: 'mistake' })).toBe(false)
  expect(can({ kind: 'unpaid', reason: 'mistake' }, { paidPercent: 50 })).toBe(true)
  const blocked = {
    ...value,
    stages: value.stages.map((stage) => ({ ...stage, waitForPayment: true })),
    state: 'pending'
  }
  const start = { kind: 'start', stage: value.stages[0].id }
  expect(canOrderAction({ ...blocked, paidPercent: 50 }, start, 'wang', false, roleOf)).toBe(false)
  expect(canOrderAction({ ...blocked, paidPercent: 50, paymentReleased: true }, start, 'wang', false, roleOf)).toBe(
    true
  )
  expect(canCreateOrder({ salesOwner: 'wang', paymentReleased: true }, 'wang', false, true)).toBe(false)
})
