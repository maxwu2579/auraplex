// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Resources } from '@hcengineering/platform'
import CustomerReplyQueue from './components/CustomerReplyQueue.svelte'
import WhatsAppCalls from './components/WhatsAppCalls.svelte'
import CustomerActions from './components/CustomerActions.svelte'
import Dashboard from './components/Dashboard.svelte'
import Directory from './components/Directory.svelte'
import Orders from './components/Orders.svelte'
import OrderFlowSettings from './components/OrderFlowSettings.svelte'
import TvScreen from './components/TvScreen.svelte'
import ActivityLog from './components/ActivityLog.svelte'
import Workload from './components/Workload.svelte'
import TrackingSettingsPage from './components/TrackingSettingsPage.svelte'
import TodayActivity from './components/TodayActivity.svelte'
import TodayTasks from './components/TodayTasks.svelte'
import TaskBadge from './components/TaskBadge.svelte'
import OrderPanel from './components/OrderPanel.svelte'
import OrderTimeline from './components/OrderTimeline.svelte'
import OrderBoard from './components/OrderBoard.svelte'
import OrderRules from './components/OrderRules.svelte'
import WorkOrders from './components/WorkOrders.svelte'
import departments, { type Order } from '@hcengineering/departments'
import { AccountRole, getCurrentAccount, type Client, type Doc, type Ref } from '@hcengineering/core'
import hr from '@hcengineering/hr'
import { getClient } from '@hcengineering/presentation'

/** Inbox and links show an order as "ORD-0001 顶部贴标机". */
async function orderTitle (client: Client, ref: Ref<Doc>, doc?: Doc): Promise<string> {
  const order =
    (doc as Order | undefined) ?? (await client.findOne(departments.class.Order, { _id: ref as Ref<Order> }))
  return order === undefined ? '' : `${order.number ?? ''} ${order.title}`.trim()
}

/** Flow, TV screen and rules pages: super admins, company admins and department admins. */
async function isOrderAdmin (): Promise<boolean> {
  const me = getCurrentAccount()
  if (me.role === AccountRole.Owner || me.role === AccountRole.Maintainer) return true
  const client = getClient()
  return (await client.findAll(hr.class.Department, {})).some((doc) => {
    const access = client.getHierarchy().asIf(doc, departments.mixin.DepartmentAccess)
    return access !== undefined && !access.archived && access.administrators.includes(me.uuid)
  })
}

export default async (): Promise<Resources> => ({
  component: {
    Dashboard,
    CustomerActions,
    CustomerReplyQueue,
    WhatsAppCalls,
    Directory,
    Orders,
    OrderFlowSettings,
    TvScreen,
    ActivityLog,
    Workload,
    TrackingSettingsPage,
    TodayActivity,
    OrderPanel,
    TodayTasks,
    TaskBadge,
    OrderBoard,
    OrderTimeline,
    OrderRules,
    WorkOrders
  },
  function: { OrderTitle: orderTitle, IsOrderAdmin: isOrderAdmin }
})
