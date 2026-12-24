// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { isWorkPriority, normalizeOrderStep, orderFlowIds, type StepFields } from '@hcengineering/core'
import { type DepartmentRole } from './departmentPolicy'

export interface OrderStageLike {
  id: string
  name?: string
  department?: string
  status: string
  waitForPayment?: boolean
  assignee?: string
  approval?: { by: string, person?: string }
  steps: Array<StepFields & { id?: string, done: boolean }>
}
export interface OrderLike {
  salesOwner: string
  paidOn?: number
  paidPercent?: number
  paymentReleased?: boolean
  stages: OrderStageLike[]
  current: number
  state: string
}
export interface OrderActionLike {
  kind: string
  stage: string
  actor?: string
  assignee?: string
  step?: number
  stepId?: string
  estimateDays?: number
  target?: string
  reason?: string
  paidAmount?: string
  paidNote?: string
  paidPercent?: number
  release?: boolean
  name?: string
  department?: string
  position?: number
  stageOrder?: string[]
}
export interface FlowStageLike {
  id: string
  name: string
  department?: string
  limitDays?: number
  waitForPayment?: boolean
  approval?: { by: string, person?: string }
  steps: Array<string | StepFields>
}
/** Role of a person in the department handling a stage; undefined when not a member. */
export type RoleOf = (department: string | undefined, person: string) => DepartmentRole | undefined

const isLead = (role: DepartmentRole | undefined): boolean => role === 'admin' || role === 'supervisor'
const canWork = (role: DepartmentRole | undefined): boolean => role !== undefined && role !== 'reader'
const hasText = (value: string | undefined): boolean => typeof value === 'string' && value.trim() !== ''

const validDays = (days?: number): boolean => days === undefined || (Number.isSafeInteger(days) && days > 0)

function validStep (step: StepFields, department: string | undefined, roleOf: RoleOf): boolean {
  return (
    hasText(step.name) &&
    validDays(step.estimateDays) &&
    (step.assignee === undefined ||
      (department !== undefined && hasText(step.assignee) && canWork(roleOf(department, step.assignee))))
  )
}

/**
 * Who may move an order:
 * - assign: the stage's supervisors / department admin (any stage not finished yet)
 * - step, complete: the person in charge of the current stage, or its supervisors
 * - escalate ("上报主管"): anyone working on the current stage, with a reason
 * - return ("退回"): supervisors of the current stage, to an earlier stage, with a reason
 * - insert ("插入一段"): department admins, right after the current stage of this one order
 * Super admins may do everything; a finished order cannot change.
 */
export function orderPaymentBlocksAction (order: OrderLike, action: OrderActionLike): boolean {
  if (order.paidOn !== undefined || order.paymentReleased === true) return false
  const index =
    action.kind === 'start'
      ? 0
      : action.kind === 'return'
        ? order.stages.findIndex((stage) => stage.id === action.target)
        : -1
  return order.stages[index]?.waitForPayment ?? index === 1
}

export function canOrderAction (
  order: OrderLike,
  action: OrderActionLike,
  actor: string,
  owner: boolean,
  roleOf: RoleOf,
  extra: { adminSomewhere?: boolean, departments?: string[], maintainer?: boolean } = {}
): boolean {
  // Scanning an order's QR code: company admins, department admins and super admins.
  const scanner = owner || extra.adminSomewhere === true || extra.maintainer === true
  if (action.kind === 'scan') {
    if (scanner) return order.stages.some((stage) => stage.id === action.stage)
    const stage = order.stages[order.current]
    return stage?.id === action.stage && (stage.assignee === actor || roleOf(stage.department, actor) !== undefined)
  }
  if (action.kind === 'paid' || action.kind === 'unpaid' || action.kind === 'payNote') {
    const sales = order.stages[0]
    if (sales === undefined || action.stage !== sales.id || order.state === 'cancelled') return false
    if (
      !owner &&
      extra.maintainer !== true &&
      order.salesOwner !== actor &&
      roleOf(sales.department, actor) !== 'admin'
    ) {
      return false
    }
    // Amounts are kept apart (see orderPrice.ts): the history of an order is open to everyone who sees the order.
    if (action.paidAmount !== undefined) return false
    if (action.kind === 'unpaid') {
      return (order.paidOn !== undefined || order.paidPercent !== undefined) && hasText(action.reason)
    }
    if (action.paidNote !== undefined && (typeof action.paidNote !== 'string' || action.paidNote.length > 1000)) {
      return false
    }
    if (action.kind === 'payNote') {
      return action.paidNote !== undefined && action.paidPercent === undefined && action.release === undefined
    }
    const percent = action.paidPercent ?? 100
    return (
      order.paidOn === undefined &&
      Number.isInteger(percent) &&
      percent >= 1 &&
      percent <= 100 &&
      (action.release === undefined || (typeof action.release === 'boolean' && percent < 100))
    )
  }
  if ([action.paidAmount, action.paidNote, action.paidPercent, action.release].some((value) => value !== undefined)) {
    return false
  }
  if (orderPaymentBlocksAction(order, action)) return false
  if (action.kind === 'start') {
    return order.state === 'pending' && (scanner || order.salesOwner === actor) && order.stages[0]?.id === action.stage
  }
  if (action.kind === 'cancel') {
    // Auraplex: only super admins and company admins cancel an order that is not finished, with a reason.
    return (
      (owner || extra.maintainer === true) &&
      (order.state === 'pending' || order.state === 'active') &&
      order.stages.some((it) => it.id === action.stage) &&
      hasText(action.reason)
    )
  }
  const index = order.stages.findIndex((it) => it.id === action.stage)
  const stage = order.stages[index]
  if (stage === undefined) return false
  const role = roleOf(stage.department, actor)
  const lead = owner || isLead(role)
  const stepIndex =
    action.stepId === undefined ? (action.step ?? -1) : stage.steps.findIndex((it) => it.id === action.stepId)
  const step = Number.isInteger(stepIndex) && stepIndex >= 0 ? stage.steps[stepIndex] : undefined
  if (action.kind === 'stepAdd' || action.kind === 'stepEdit' || action.kind === 'stepRemove') {
    if (!lead || stage.status === 'done' || (order.state !== 'pending' && order.state !== 'active')) return false
    if (action.kind === 'stepAdd' ? stage.steps.length >= 50 : step === undefined) return false
    if (action.kind === 'stepRemove') return true
    return validStep(
      { name: action.name ?? '', assignee: action.assignee, estimateDays: action.estimateDays },
      stage.department,
      roleOf
    )
  }
  if (order.state !== 'active') return false
  if (action.kind === 'assign') {
    if (index < order.current || stage.status === 'done' || action.assignee === undefined) return false
    return lead && (owner || canWork(roleOf(stage.department, action.assignee)))
  }
  if (index !== order.current) return false
  if (action.kind === 'reorder') {
    if (!owner && extra.adminSomewhere !== true) return false
    const waiting = order.stages.slice(index + 1)
    const ids = action.stageOrder
    return (
      Array.isArray(ids) &&
      ids.length === waiting.length &&
      new Set(ids).size === ids.length &&
      waiting.every((item) => item.status === 'waiting' && ids.includes(item.id))
    )
  }
  if (action.kind === 'approve' || action.kind === 'reject') {
    if (stage.status !== 'approval' || stage.approval === undefined) return false
    const approver = stage.approval.by === 'person' ? stage.approval.person === actor : role === 'admin'
    return (owner || approver) && (action.kind !== 'reject' || hasText(action.reason))
  }
  if (stage.status !== 'active') return false
  const inCharge = stage.assignee === actor
  switch (action.kind) {
    case 'step':
      return step !== undefined && (lead || inCharge || step.assignee === actor)
    case 'complete':
      return lead || inCharge
    case 'escalate':
      return (lead || inCharge || canWork(role)) && hasText(action.reason)
    case 'return': {
      const target = order.stages.findIndex((it) => it.id === action.target)
      if (!lead || target < 0 || target >= index || !hasText(action.reason)) return false
      return action.assignee === undefined || owner || canWork(roleOf(order.stages[target].department, action.assignee))
    }
    case 'insert': {
      if (!owner && extra.adminSomewhere !== true) return false
      if (
        action.position !== undefined &&
        (!Number.isInteger(action.position) || action.position <= index || action.position > order.stages.length)
      ) {
        return false
      }
      if (!hasText(action.name) || (action.name as string).trim().length > 50) return false
      return action.department === undefined || (extra.departments ?? []).includes(action.department)
    }
    default:
      return false
  }
}

/** A new order: created by someone who works in a department (or a super admin), owned by its creator. */
export function canCreateOrder (
  attributes: Record<string, unknown>,
  actor: string,
  owner: boolean,
  worksSomewhere: boolean,
  departments: string[] = [],
  roleOf: RoleOf = () => undefined,
  addedFlow = false
): boolean {
  if (!owner && !worksSomewhere) return false
  if (!owner && attributes.salesOwner !== actor) return false
  if (attributes.workPriority !== undefined && !isWorkPriority(attributes.workPriority)) return false
  // A new order runs at once, or waits until someone starts it (for example by scanning its QR code).
  if (attributes.state !== undefined && attributes.state !== 'active' && attributes.state !== 'pending') return false
  if (
    ['paidOn', 'paidBy', 'paidAmount', 'paidNote', 'paidPercent', 'paymentReleased'].some(
      (field) => field in attributes
    )
  ) {
    return false
  }
  // The system copies the name of an added flow.
  if ('flowName' in attributes) return false
  const { flow, customStages } = attributes
  const free = flow === 'free'
  if (
    !free &&
    flow !== undefined &&
    (typeof flow !== 'string' || !(Object.keys(orderFlowIds).includes(flow) || addedFlow))
  ) {
    return false
  }
  // Own stages: always for a free order, or a template changed for this order only. The template itself is not touched.
  if (free || 'customStages' in attributes) {
    if (!owner && !departments.some((id) => roleOf(id, actor) === 'admin')) return false
    if (!Array.isArray(customStages) || !canChangeFlow([], customStages, actor, true, roleOf, departments, free)) {
      return false
    }
  }
  const stages = attributes.stages
  // Stages, number and progress are filled in by the system from the current flow.
  return (stages === undefined || (Array.isArray(stages) && stages.length === 0)) && (attributes.current ?? 0) === 0
}

/** Only the salesperson in charge (or a super admin) edits the order's own text fields. */
const linkFields = ['channel', 'component', 'document', 'folder', 'linkSpaces']

export function canEditOrder (
  operations: Record<string, unknown>,
  actor: string,
  owner: boolean,
  order: OrderLike,
  involved = false
): boolean {
  const keys = Object.keys(operations)
  // Chat, tasks, document and folder are linked once, by anyone working on the order.
  if (keys.length > 0 && keys.every((key) => linkFields.includes(key))) {
    if (!owner && order.salesOwner !== actor && !involved) return false
    const current = order as unknown as Record<string, unknown>
    return keys.every((key) => {
      const value = operations[key]
      if (key === 'linkSpaces') {
        return (
          value !== null &&
          typeof value === 'object' &&
          !Array.isArray(value) &&
          Object.entries(value).every(
            ([kind, it]) => linkFields.includes(kind) && kind !== 'linkSpaces' && typeof it === 'string'
          )
        )
      }
      return typeof value === 'string' && value !== '' && current[key] === undefined
    })
  }
  if (!owner && order.salesOwner !== actor) return false
  return Object.keys(operations).every(
    (key) =>
      key === 'title' ||
      key === 'customer' ||
      key === 'note' ||
      (key === 'workPriority' && isWorkPriority(operations[key]))
  )
}

/** The four presets have fixed names; a flow the company added needs one. */
export const isPresetFlow = (id: string): boolean => Object.values<string>(orderFlowIds).includes(id)
export function validFlowName (id: string, name: unknown): boolean {
  if (isPresetFlow(id)) return name === undefined
  return typeof name === 'string' && name.trim() !== '' && name.length <= 40
}

/**
 * Flow template: super admins change anything. A department admin may only change the
 * sub-steps of the stages handled by their own department.
 */
export function canChangeFlow (
  before: FlowStageLike[],
  after: FlowStageLike[],
  actor: string,
  owner: boolean,
  roleOf: RoleOf,
  departments?: string[],
  requireDepartment = false
): boolean {
  if (!Array.isArray(after) || after.length < 1 || after.length > 30) return false
  const valid = after.every(
    (it) =>
      it != null &&
      hasText(it.id) &&
      hasText(it.name) &&
      (it.department === undefined
        ? !requireDepartment
        : hasText(it.department) && (departments?.includes(it.department) ?? true)) &&
      Array.isArray(it.steps) &&
      it.steps.length <= 50 &&
      it.steps.every((value) => value != null && validStep(normalizeOrderStep(value), it.department, roleOf))
  )
  if (!valid) return false
  const validRules = after.every(
    ({ limitDays, approval, waitForPayment }) =>
      (waitForPayment === undefined || typeof waitForPayment === 'boolean') &&
      (limitDays === undefined || (Number.isSafeInteger(limitDays) && limitDays > 0)) &&
      (approval === undefined ||
        (approval !== null && (approval.by === 'deptAdmins' || (approval.by === 'person' && hasText(approval.person)))))
  )
  if (!validRules || new Set(after.map((it) => it.id)).size !== after.length) return false
  if (owner) return true
  if (before.length !== after.length) return false
  return after.every((stage, i) => {
    const old = before[i]
    if (stage.id !== old.id || stage.name !== old.name || stage.department !== old.department) return false
    if (
      (stage.waitForPayment ?? i === 1) !== (old.waitForPayment ?? i === 1) ||
      stage.limitDays !== old.limitDays ||
      stage.approval?.by !== old.approval?.by ||
      stage.approval?.person !== old.approval?.person
    ) {
      return false
    }
    const same =
      stage.steps.length === old.steps.length &&
      stage.steps.every(
        (it, j) => JSON.stringify(normalizeOrderStep(it)) === JSON.stringify(normalizeOrderStep(old.steps[j]))
      )
    return same || roleOf(stage.department, actor) === 'admin'
  })
}
