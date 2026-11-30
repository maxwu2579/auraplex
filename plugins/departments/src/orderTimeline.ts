// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { OrderStage } from './index'
import { taskDayMs } from './tasks'

const offset = 8 * 3600_000

export function orderTimelineRange (now: number, mode: 'week' | 'month', step: number): { start: number, end: number } {
  const date = new Date(now + offset)
  if (mode === 'month') {
    return { start: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + step, 1) - offset,
      end: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + step + 1, 1) - offset }
  }
  const day = Math.floor((now + offset) / taskDayMs) * taskDayMs - offset
  const start = day + (step * 7 - (date.getUTCDay() + 6) % 7) * taskDayMs
  return { start, end: start + 7 * taskDayMs }
}

export function orderTimelineStage (stage: OrderStage, now: number): { start: number, end: number, lateFrom?: number } | undefined {
  const start = stage.startedOn
  if (start === undefined) return undefined
  const deadline = stage.limitDays !== undefined && stage.limitDays > 0 ? start + stage.limitDays * taskDayMs : undefined
  const end = stage.doneOn ?? (deadline === undefined ? now : Math.max(now, deadline))
  return { start, end: Math.max(start, end), lateFrom: deadline !== undefined && end > deadline ? deadline : undefined }
}
