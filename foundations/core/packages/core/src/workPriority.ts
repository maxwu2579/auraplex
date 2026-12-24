// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
export const workPriorities = ['urgent', 'high', 'normal', 'low'] as const
export type WorkPriority = (typeof workPriorities)[number]
export function isWorkPriority (value: unknown): value is WorkPriority {
  return workPriorities.some((priority) => priority === value)
}
export function compareWorkPriority (a?: WorkPriority, b?: WorkPriority): number {
  return workPriorities.indexOf(a ?? 'normal') - workPriorities.indexOf(b ?? 'normal')
}
