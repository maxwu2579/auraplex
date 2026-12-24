// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { AccountRole, getCurrentAccount, hasAccountRole, type Class, type Doc, type Ref } from '@hcengineering/core'
import { createQuery, getClient } from '@hcengineering/presentation'
import { readable, type Readable } from 'svelte/store'

export function materialManagers (): Readable<{ administrator: boolean, supervisor: boolean }> {
  const account = getCurrentAccount()
  const companyManager = account.role === AccountRole.Owner || account.role === AccountRole.Maintainer
  const departmentClass = 'hr:class:Department' as Ref<
  Class<
  Doc & {
    'departments:mixin:DepartmentAccess'?: { archived?: boolean, administrators?: string[], supervisors?: string[] }
  }
  >
  >
  const query = createQuery()
  return readable({ administrator: companyManager, supervisor: companyManager }, (set) => {
    if (
      !companyManager &&
      hasAccountRole(account, AccountRole.User) &&
      getClient().getHierarchy().hasClass(departmentClass)
    ) {
      query.query(departmentClass, {}, (docs) => {
        let administrator = false
        let supervisor = false
        for (const doc of docs) {
          const access = doc['departments:mixin:DepartmentAccess']
          if (access?.archived === true) continue
          administrator ||= access?.administrators?.includes(account.uuid) === true
          supervisor ||= access?.supervisors?.includes(account.uuid) === true
        }
        set({ administrator, supervisor: administrator || supervisor })
      })
      return () => {
        query.unsubscribe()
      }
    }
  })
}
