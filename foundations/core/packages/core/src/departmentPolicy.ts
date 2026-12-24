// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Class, Doc, Mixin, Ref } from './classes'
import type { Hierarchy } from './hierarchy'

export const departmentAutoJoinClasses: Record<string, string> = {
  tracker: 'tracker:class:Project',
  document: 'document:class:Teamspace',
  chunter: 'chunter:class:Channel',
  drive: 'drive:class:Drive'
}

export const departmentModuleSettingsClass = 'departments:class:ModuleSettings'
export const departmentModuleGrantClass = 'departments:class:ModuleGrant'
export const departmentModuleSettingsId = 'departments:ids:ModuleSettings'

const alwaysAvailable = [
  'dashboard',
  'today-tasks',
  'inbox',
  'whatsapp-inbox',
  'chunter',
  'departments',
  'time',
  'calendar',
  'setting',
  'applications'
]
export const moduleRoles = ['admin', 'supervisor', 'employee', 'reader'] as const
export type ModuleRole = (typeof moduleRoles)[number]
export type ModuleLevel = 'none' | 'view' | 'edit'
export type ModuleAccess = Record<string, Record<ModuleRole, ModuleLevel>>
export type CompanyModuleDefaults = Partial<
Record<'employee' | 'supervisor' | 'maintainer', Record<string, ModuleLevel>>
>

export function companyModuleRole (role: string): keyof CompanyModuleDefaults | undefined {
  return role === 'USER' ? 'employee' : role === 'MAINTAINER' ? 'maintainer' : undefined
}

export function companyModuleDefault (
  defaults: CompanyModuleDefaults | undefined,
  role: string
): Record<string, ModuleLevel> | undefined {
  const key = companyModuleRole(role)
  return key === undefined ? undefined : defaults?.[key]
}

export type ModuleExtra = Record<string, Exclude<ModuleLevel, 'none'>>
export const moduleLevelRank: Record<ModuleLevel, number> = { none: 0, view: 1, edit: 2 }

export interface DepartmentModuleDefaults {
  members: Record<ModuleRole, readonly string[]>
  archived: boolean
  modules?: readonly string[]
  moduleAccess?: ModuleAccess
}

export interface DepartmentModuleException {
  extra: ModuleExtra | readonly string[]
  blocked: readonly string[]
}

export function normalizeModuleExtra (extra: DepartmentModuleException['extra']): ModuleExtra {
  return Array.isArray(extra) ? Object.fromEntries(extra.map((alias) => [alias, 'edit'])) : (extra as ModuleExtra)
}

export function defaultModuleLevel (alias: string, role: ModuleRole, modules?: readonly string[]): ModuleLevel {
  if (alias === 'whatsapp') return 'edit'
  // Order prices stay hidden until a super admin opens them for a department.
  if (alias === 'orderPrices') return 'none'
  return modules !== undefined && !modules.includes(alias) ? 'none' : role === 'reader' ? 'view' : 'edit'
}

export function effectiveDepartmentModules (
  person: string,
  owner: boolean,
  enabled: boolean,
  departments: readonly DepartmentModuleDefaults[],
  grant?: DepartmentModuleException,
  companyDefault?: Record<string, ModuleLevel>
): (alias: string) => ModuleLevel {
  if (owner || !enabled) return () => 'edit'
  const membership = departments.flatMap((dept) =>
    dept.archived
      ? []
      : moduleRoles.filter((role) => dept.members[role].includes(person)).map((role) => ({ dept, role }))
  )
  const extra = normalizeModuleExtra(grant?.extra ?? {})
  const blocked = new Set(grant?.blocked)
  return (alias) => {
    if (alwaysAvailable.includes(alias)) return 'edit'
    if (blocked.has(alias)) return 'none'
    let level: ModuleLevel = Object.prototype.hasOwnProperty.call(extra, alias) ? extra[alias] : 'none'
    if (membership.length === 0) {
      if (alias === 'whatsapp') {
        if (level === 'none') return 'edit'
      } else if (
        !Object.prototype.hasOwnProperty.call(extra, alias) &&
        companyDefault !== undefined &&
        Object.prototype.hasOwnProperty.call(companyDefault, alias)
      ) {
        level = companyDefault[alias]
      }
    }
    for (const { dept, role } of membership) {
      const candidate =
        dept.moduleAccess === undefined
          ? defaultModuleLevel(alias, role, dept.modules)
          : (dept.moduleAccess[alias]?.[role] ?? (alias === 'whatsapp' ? 'edit' : 'none'))
      if (moduleLevelRank[candidate] > moduleLevelRank[level]) level = candidate
    }
    return alias === 'whatsapp' && level !== 'none' ? 'edit' : level
  }
}

export function canChangeDepartmentModuleException (
  actor: string,
  person: string,
  departments: readonly DepartmentModuleDefaults[],
  allowed: (alias: string) => ModuleLevel,
  before: DepartmentModuleException,
  after: DepartmentModuleException
): boolean {
  const scope = departments.filter(
    (dept) =>
      !dept.archived &&
      dept.members.admin.includes(actor) &&
      moduleRoles.some((role) => dept.members[role].includes(person))
  )
  if (scope.length === 0) return false
  const previous = normalizeModuleExtra(before.extra)
  const next = normalizeModuleExtra(after.extra)
  for (const alias of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    if (previous[alias] === next[alias]) continue
    const rank = (level: ModuleLevel): number =>
      moduleLevelRank[alias === 'whatsapp' && level !== 'none' ? 'edit' : level]
    if (Math.max(rank(previous[alias] ?? 'none'), rank(next[alias] ?? 'none')) > moduleLevelRank[allowed(alias)]) {
      return false
    }
  }
  return [...before.blocked, ...after.blocked].every(
    (alias) =>
      before.blocked.includes(alias) === after.blocked.includes(alias) ||
      effectiveDepartmentModules(person, false, true, scope)(alias) !== 'none'
  )
}

// Auraplex: the server and both settings pages classify application forms identically.
export const applicationProcessClass = 'process:class:Process' as Ref<Class<ApplicationProcess>>

export interface ApplicationProcess extends Doc {
  masterTag: Ref<Class<Doc>>
  automationOnly?: boolean
}

export function applicationFormTypes (hierarchy: Hierarchy, processes: ApplicationProcess[]): Ref<Class<Doc>>[] {
  const card = 'card:class:Card' as Ref<Class<Doc>>
  const userMixin = 'setting:mixin:UserMixin' as Ref<Mixin<Class<Doc>>>
  return [
    ...new Set(processes.filter((process) => process.automationOnly !== true).map((process) => process.masterTag))
  ]
    .filter((type) => hierarchy.hasClass(type) && !hierarchy.isMixin(type) && hierarchy.isDerived(type, card))
    .filter((type) => {
      const tag = hierarchy.getClass(type) as Class<Doc> & { removed?: boolean }
      return tag.removed !== true && hierarchy.hasMixin(tag, userMixin)
    })
}
