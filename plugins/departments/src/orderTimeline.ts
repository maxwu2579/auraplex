// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Order, OrderStage } from './index'
import { taskDayMs } from './tasks'

const offset = 8 * 3600_000

export function orderTimelineRange (now: number, mode: 'week' | 'month', step: number): { start: number, end: number } {
  const date = new Date(now + offset)
  if (mode === 'month') {
    return {
      start: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + step, 1) - offset,
      end: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + step + 1, 1) - offset
    }
  }
  const day = Math.floor((now + offset) / taskDayMs) * taskDayMs - offset
  const start = day + (step * 7 - ((date.getUTCDay() + 6) % 7)) * taskDayMs
  return { start, end: start + 7 * taskDayMs }
}

export function orderTimelineStage (
  stage: OrderStage,
  now: number
): { start: number, end: number, lateFrom?: number } | undefined {
  const start = stage.startedOn
  if (start === undefined) return undefined
  const deadline =
    stage.limitDays !== undefined && stage.limitDays > 0 ? start + stage.limitDays * taskDayMs : undefined
  const end = stage.doneOn ?? (deadline === undefined ? now : Math.max(now, deadline))
  return { start, end: Math.max(start, end), lateFrom: deadline !== undefined && end > deadline ? deadline : undefined }
}

/** When an open order should be finished; unknown unless every stage that is left has days set. */
export function orderExpectedEnd (order: Pick<Order, 'stages' | 'current' | 'state'>, now: number): number | undefined {
  if (order.state !== 'active' && order.state !== 'pending') return undefined
  const rest = order.stages.slice(order.current)
  const days = rest.map((stage) =>
    stage.limitDays !== undefined && stage.limitDays > 0
      ? stage.limitDays
      : stage.steps.reduce((sum, step) => sum + (step.estimateDays ?? 0), 0)
  )
  if (rest.length === 0 || days.some((it) => it <= 0)) return undefined
  const first = Math.max(now, (rest[0].startedOn ?? now) + days[0] * taskDayMs)
  return first + days.slice(1).reduce((sum, it) => sum + it, 0) * taskDayMs
}

/**
 * The plan of an order: one stage after the other from the day it started, with the days set for each stage
 * (or for its sub-steps). Stages without days have no plan and take no time in it.
 */
export function orderTimelinePlan (
  order: Pick<Order, 'stages' | 'createdOn' | 'modifiedOn'>
): Array<{ stage: OrderStage, start: number, end: number }> {
  let at = order.stages[0]?.startedOn ?? order.createdOn ?? order.modifiedOn
  return order.stages.flatMap((stage) => {
    const steps = stage.steps.reduce((sum, step) => sum + (step.estimateDays ?? 0), 0)
    const planned = stage.limitDays !== undefined && stage.limitDays > 0 ? stage.limitDays : steps
    if (planned <= 0) return []
    const start = at
    at += planned * taskDayMs
    return [{ stage, start, end: at }]
  })
}
