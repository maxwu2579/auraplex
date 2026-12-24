<!--
// Copyright © 2022 Hardcore Engineering Inc.
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
//
// See the License for the specific language governing permissions and
// limitations under the License.
-->
<script lang="ts">
  import { getCurrentAccount, hasAccountRole, type Class, type Doc, type Ref } from '@hcengineering/core'
  import { createQuery, getClient, isAdminUser, isDisabled } from '@hcengineering/presentation'
  import { SettingsCategory } from '@hcengineering/setting'
  import setting from '../plugin'
  import {
    Component,
    Location,
    NavItem,
    Label,
    getCurrentResolvedLocation,
    navigate,
    resolvedLocationStore,
    deviceOptionsStore as deviceInfo
  } from '@hcengineering/ui'
  import { onDestroy, onMount } from 'svelte'
  import { clearSettingsStore } from '../store'

  export let kind: 'navigation' | 'content' | undefined
  export let categoryName: string

  let category: SettingsCategory | undefined
  let categoryId: string = ''

  let availableCategories: SettingsCategory[] = []
  let departmentAdmin = false
  const account = getCurrentAccount()
  const admin = isAdminUser()

  const departmentClass = 'hr:class:Department' as Ref<Class<Doc>>
  const client = getClient()
  if (client.getHierarchy().hasClass(departmentClass)) {
    createQuery().query(departmentClass, {}, (docs) => {
      departmentAdmin = docs.some((doc) => {
        const row = doc as unknown as { 'departments:mixin:DepartmentAccess'?: { administrators: string[] } }
        return row['departments:mixin:DepartmentAccess']?.administrators.includes(account.uuid) === true
      })
    })
  }

  $: categories = availableCategories.filter(
    (item) =>
      (hasAccountRole(account, item.role) || (item.name === 'owners' && departmentAdmin)) &&
      !isDisabled(item.feature ?? '') &&
      (admin || !(item.adminOnly ?? false))
  )
  // Auraplex: group the visible workspace settings without changing model metadata.
  const companyCategories = new Set(['owners', 'departments', 'guestPermissions', 'allSpaces', 'invites'])
  const systemCategories = new Set([
    'general',
    'configuration',
    'integrations',
    'mailboxes',
    'office',
    'message-templates',
    'export',
    'backup'
  ])

  function navigationGroup (name: string): 'company' | 'system' | 'advanced' {
    if (companyCategories.has(name)) return 'company'
    if (systemCategories.has(name)) return 'system'
    return 'advanced'
  }

  const groupLabels = {
    company: setting.string.WorkspaceSettingsCompany,
    system: setting.string.WorkspaceSettingsSystem,
    advanced: setting.string.WorkspaceSettingsAdvanced
  }
  $: navigationGroups = (['company', 'system', 'advanced'] as const).map((group) => ({
    label: groupLabels[group],
    items: categories.filter(({ name }) => navigationGroup(name) === group)
  }))
  $: category = categories.find((item) => item.name === categoryId)
  const settingsQuery = createQuery()
  settingsQuery.query(
    setting.class.WorkspaceSettingCategory,
    {},
    (res) => {
      availableCategories = res
    },
    { sort: { order: 1 } }
  )

  onDestroy(
    resolvedLocationStore.subscribe((loc) => {
      void (async (loc: Location): Promise<void> => {
        categoryId = loc.path[4]
      })(loc)
    })
  )
  onMount(() => {
    setTimeout(() => {
      if (kind === 'content' && category === undefined) $deviceInfo.navigator.visible = true
    }, 500)
  })

  function selectCategory (id: string): void {
    clearSettingsStore()
    const loc = getCurrentResolvedLocation()
    loc.path[3] = categoryName
    if (loc.path[4] === id) {
      loc.path.length = 4
    } else {
      loc.path[4] = id
      loc.path.length = 5
    }
    navigate(loc)
  }
</script>

{#if kind === 'navigation'}
  {#each navigationGroups as group (group.label)}
    {#if group.items.length > 0}
      <div class="workspace-settings-group">
        <h2 class="caption-color font-medium-12 px-3 py-2"><Label label={group.label} /></h2>
        {#each group.items as category (category.name)}
          <NavItem
            icon={category.icon}
            label={category.label}
            selected={category.name === categoryId}
            on:click={() => {
              selectCategory(category.name)
            }}
          />
          {#if category.name === categoryId && category.extraComponents?.navigation}
            <Component
              is={category.extraComponents?.navigation}
              props={{ kind: 'navigation', categoryName: categoryId }}
            />
          {/if}
        {/each}
      </div>
    {/if}
  {/each}
{:else if kind === 'content' && category === undefined}
  <div class="hulyComponent" />
{:else if category}
  <Component is={category.component} props={{ kind: 'content', ...category.props }} on:change />
{/if}

<style>
  /* Auraplex: line the group title up with the item icons below it. */
  .workspace-settings-group h2 {
    padding-block: var(--theme-work-gap, 0.5rem);
    padding-inline: 1.375rem 0.75rem;
    margin: 0;
  }
</style>
