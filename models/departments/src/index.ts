// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Class, Domain, Mixin as MixinOf, Obj, Ref } from '@hcengineering/core'
import {
  ArrOf,
  Hidden,
  Mixin,
  Model,
  Prop,
  TypeAccountUuid,
  TypeBoolean,
  TypeNumber,
  TypeRef,
  TypeString,
  UX,
  type Builder
} from '@hcengineering/model'
import core, { TDoc, TSpace } from '@hcengineering/model-core'
import hr, { TDepartment } from '@hcengineering/model-hr'
import workbench from '@hcengineering/model-workbench'
import departments, {
  departmentsId,
  type DepartmentAccess,
  type AuditEvent,
  type AuditKind,
  type Order,
  type ModuleSettings,
  type DepartmentAutoMembers,
  type ModuleGrant,
  type OrderAction,
  type TrackingSettings,
  type OrderActionKind,
  type DashboardLayout,
  type CustomerWork,
  type OrderFlow,
  type OrderPhoto,
  type OrderPrice,
  type OrderShare,
  type WorkOrder,
  type WorkOrderMail,
  type WorkOrderMedia,
  type TvCard,
  type TvSettings,
  type OrderRule,
  type RuleRun
} from '@hcengineering/departments'

import { TProblem } from './problem'

export const DOMAIN_ORDERS = 'orders' as Domain
/** Prices are kept apart from the orders and are read only through checked requests. */
export const DOMAIN_ORDER_PRICES = 'order_prices' as Domain
/** Tracking records live in their own table so their volume never slows the rest down. */
export const DOMAIN_AUDIT = 'audit' as Domain

export { departmentsId }
export default departments

@Mixin(departments.mixin.DepartmentAccess, hr.class.Department)
export class TDepartmentAccess extends TDepartment implements DepartmentAccess {
  @Prop(ArrOf(TypeAccountUuid()), departments.string.Administrators) administrators!: DepartmentAccess['administrators']
  @Prop(ArrOf(TypeAccountUuid()), departments.string.Supervisors) supervisors!: DepartmentAccess['supervisors']
  @Prop(ArrOf(TypeAccountUuid()), departments.string.Employees) employees!: DepartmentAccess['employees']
  @Prop(ArrOf(TypeAccountUuid()), departments.string.Readers) readers!: DepartmentAccess['readers']
  @Prop(ArrOf(TypeString()), departments.string.AdminPermissions)
    adminPermissions!: DepartmentAccess['adminPermissions']

  @Prop(ArrOf(TypeString()), departments.string.SupervisorPermissions)
    supervisorPermissions!: DepartmentAccess['supervisorPermissions']

  @Prop(ArrOf(TypeString()), departments.string.EmployeePermissions)
    employeePermissions!: DepartmentAccess['employeePermissions']

  @Prop(ArrOf(TypeString()), departments.string.ReaderPermissions)
    readerPermissions!: DepartmentAccess['readerPermissions']

  @Prop(TypeRef(core.class.Space), departments.string.ProjectSpace) projectSpace?: DepartmentAccess['projectSpace']
  @Prop(TypeRef(core.class.Space), departments.string.DocumentSpace) documentSpace?: DepartmentAccess['documentSpace']
  @Prop(TypeRef(core.class.Space), departments.string.DriveSpace) driveSpace?: DepartmentAccess['driveSpace']
  @Prop(TypeBoolean(), departments.string.Archived) archived!: boolean
  @Hidden() contactVisibility?: DepartmentAccess['contactVisibility']
  @Hidden() modules?: string[]
  @Hidden() autoJoin?: DepartmentAccess['autoJoin']
  @Hidden() moduleAccess?: DepartmentAccess['moduleAccess']
  // Auraplex: optional references to application form types.
  @Hidden() applicationTypes?: DepartmentAccess['applicationTypes']
  @Hidden() orderAssignee?: DepartmentAccess['orderAssignee']
  @Prop(TypeBoolean(), departments.string.SupervisorsSeeTracking) supervisorsSeeTracking?: boolean
  @Prop(TypeBoolean(), departments.string.EmployeesSeeTracking) employeesSeeTracking?: boolean
}

// Icons of other plugins, by id, so this model does not depend on their packages.
const icon = (id: string): any => id as any

@Model(departments.class.TvSettings, core.class.Doc, DOMAIN_ORDERS)
export class TTvSettings extends TDoc implements TvSettings {
  @Hidden() welcome?: string
  @Hidden() subtitle?: string
  @Hidden() sideTitle?: string
  @Hidden() images?: string[]
  @Hidden() language?: TvSettings['language']
  @Hidden() key?: string
}

@Model(departments.class.TvCard, core.class.Doc, DOMAIN_ORDERS)
export class TTvCard extends TDoc implements TvCard {
  @Hidden() kind!: TvCard['kind']
  @Hidden() title!: string
  @Hidden() text?: string
  @Hidden() lines?: TvCard['lines']
  @Hidden() at?: number
  @Hidden() status?: TvCard['status']
}

@Model(departments.class.OrderPrice, core.class.Doc, DOMAIN_ORDER_PRICES)
export class TOrderPrice extends TDoc implements OrderPrice {
  @Hidden() total!: string
  @Hidden() paid!: string
  @Hidden() currency!: string
}

@Model(departments.class.OrderShare, core.class.Doc, DOMAIN_ORDER_PRICES)
export class TOrderShare extends TDoc implements OrderShare {
  @Hidden() order!: OrderShare['order']
  @Hidden() key!: string
  @Hidden() actor!: OrderShare['actor']
}

@Model(departments.class.WorkOrder, core.class.Doc, DOMAIN_ORDERS)
@UX(
  departments.string.WorkOrders,
  icon('view:icon:List'),
  undefined,
  'number',
  undefined,
  departments.string.WorkOrders
)
export class TWorkOrder extends TDoc implements WorkOrder {
  @Hidden() number!: string
  @Hidden() title!: string
  @Hidden() kind!: WorkOrder['kind']
  @Hidden() customer!: string
  @Hidden() contact!: string
  @Hidden() phone!: string
  @Hidden() address!: string
  @Hidden() order!: WorkOrder['order']
  @Hidden() orderNumber!: string
  @Hidden() date!: number
  @Hidden() assignee!: WorkOrder['assignee']
  @Hidden() actor!: WorkOrder['actor']
  @Hidden() work!: string
  @Hidden() parts!: WorkOrder['parts']
  @Hidden() showPhotos!: boolean
  @Hidden() signature!: WorkOrder['signature']
  @Hidden() voided!: WorkOrder['voided']
}

@Model(departments.class.WorkOrderMedia, core.class.Doc, DOMAIN_ORDERS)
export class TWorkOrderMedia extends TDoc implements WorkOrderMedia {
  @Hidden() workOrder!: WorkOrderMedia['workOrder']
  @Hidden() actor!: WorkOrderMedia['actor']
  @Hidden() kind!: WorkOrderMedia['kind']
  @Hidden() name!: string
  @Hidden() thumb!: string
  @Hidden() file!: WorkOrderMedia['file']
}

@Model(departments.class.WorkOrderMail, core.class.Doc, DOMAIN_ORDERS)
export class TWorkOrderMail extends TDoc implements WorkOrderMail {
  @Hidden() workOrder!: WorkOrderMail['workOrder']
  @Hidden() actor!: WorkOrderMail['actor']
  @Hidden() at!: number
  @Hidden() to!: WorkOrderMail['to']
  @Hidden() pdf!: boolean
}

@Model(departments.class.OrderPhoto, core.class.Doc, DOMAIN_ORDERS)
export class TOrderPhoto extends TDoc implements OrderPhoto {
  @Hidden() order!: OrderPhoto['order']
  @Hidden() actor!: OrderPhoto['actor']
  @Hidden() stage!: string
  @Hidden() thumb!: string
  @Hidden() file!: OrderPhoto['file']
  @Hidden() hidden?: boolean
}

@Model(departments.class.OrderFlow, core.class.Doc, DOMAIN_ORDERS)
export class TOrderFlow extends TDoc implements OrderFlow {
  @Hidden() name?: OrderFlow['name']
  @Hidden() stages!: OrderFlow['stages']
}

@Model(departments.class.Order, core.class.Doc, DOMAIN_ORDERS)
@UX(departments.string.Order, icon('view:icon:TodoList'), undefined, 'number', undefined, departments.string.Orders)
export class TOrder extends TDoc implements Order {
  @Hidden() workPriority?: Order['workPriority']
  @Prop(TypeString(), departments.string.OrderNumber) number!: string
  @Prop(TypeString(), departments.string.OrderTitle) title!: string
  @Prop(TypeString(), departments.string.Customer) customer!: string
  @Prop(TypeString(), departments.string.Note) note!: string
  @Prop(TypeAccountUuid(), departments.string.SalesOwner) salesOwner!: Order['salesOwner']
  @Hidden() flow?: Order['flow']
  @Hidden() flowName?: Order['flowName']
  @Hidden() customStages?: Order['customStages']
  @Hidden() stages!: Order['stages']
  @Prop(TypeNumber(), departments.string.CurrentStage) current!: number
  @Prop(TypeString(), departments.string.OrderState) state!: Order['state']
  @Hidden() paidOn?: Order['paidOn']
  @Hidden() paidAmount?: Order['paidAmount']
  @Hidden() paidNote?: Order['paidNote']
  @Hidden() paidBy?: Order['paidBy']
  @Hidden() paidPercent?: number
  @Hidden() paymentReleased?: boolean
  @Hidden() channel?: Order['channel']
  @Hidden() component?: Order['component']
  @Hidden() document?: Order['document']
  @Hidden() folder?: Order['folder']
  @Hidden() linkSpaces?: Order['linkSpaces']
}

@Model(departments.class.OrderAction, core.class.Doc, DOMAIN_ORDERS)
export class TOrderAction extends TDoc implements OrderAction {
  @Prop(TypeRef(departments.class.Order), departments.string.Order) order!: OrderAction['order']
  @Prop(TypeString(), departments.string.OrderActionLabel) kind!: OrderActionKind
  @Hidden() stage!: string
  @Prop(TypeAccountUuid(), departments.string.Member) actor!: OrderAction['actor']
  @Hidden() position?: number
  @Hidden() stageOrder?: string[]
  @Hidden() assignee?: OrderAction['assignee']
  @Hidden() step?: number
  @Hidden() stepId?: string
  @Hidden() estimateDays?: number
  @Hidden() target?: string
  @Hidden() name?: string
  @Hidden() department?: OrderAction['department']
  @Hidden() auto?: boolean
  @Hidden() previousAssignee?: OrderAction['previousAssignee']
  @Hidden() paidAmount?: string
  @Hidden() paidNote?: string
  @Hidden() paidPercent?: number
  @Hidden() release?: boolean
  @Prop(TypeString(), departments.string.Note) reason?: string
}

@Model(departments.class.OrderRule, core.class.Doc, DOMAIN_ORDERS)
export class TOrderRule extends TDoc implements OrderRule {
  @Prop(TypeString(), departments.string.OrderRules) name!: string
  @Hidden() enabled!: boolean
  @Hidden() trigger!: OrderRule['trigger']
  @Hidden() condition!: OrderRule['condition']
  @Hidden() action!: OrderRule['action']
}

@Model(departments.class.RuleRun, core.class.Doc, DOMAIN_ORDERS)
export class TRuleRun extends TDoc implements RuleRun {
  @Hidden() rule!: RuleRun['rule']
  @Hidden() target!: RuleRun['target']
  @Hidden() targetClass!: string
  @Hidden() label!: string
  @Hidden() key!: string
  @Hidden() at!: number
  @Hidden() result!: RuleRun['result']
  @Hidden() reason?: string
  @Hidden() recipients?: RuleRun['recipients']
  @Hidden() mail?: RuleRun['mail']
  @Hidden() mailState?: RuleRun['mailState']
}

@Model(departments.class.AuditEvent, core.class.Doc, DOMAIN_AUDIT)
@UX(departments.string.AuditEvent, hr.icon.Department, undefined, 'label')
export class TAuditEvent extends TDoc implements AuditEvent {
  @Prop(TypeString(), departments.string.OrderActionLabel) kind!: AuditKind
  @Prop(TypeAccountUuid(), departments.string.Member) actor!: AuditEvent['actor']
  @Prop(TypeString(), departments.string.Note) label!: string
  @Hidden() objectId?: string
  @Hidden() objectClass?: string
  @Hidden() objectSpace?: string
  @Hidden() count!: number
  @Hidden() firstOn!: number
  @Hidden() lastOn!: number
}

@Model(departments.class.TrackingSettings, core.class.Doc, DOMAIN_AUDIT)
export class TTrackingSettings extends TDoc implements TrackingSettings {
  @Hidden() viewRetentionDays!: number
  @Hidden() alertCount!: number
  @Hidden() alertMinutes!: number
  @Hidden() lastCleanup?: number
}

const DOMAIN_MODULE_ACCESS = 'department_module_access' as Domain

@Model(departments.class.ModuleSettings, core.class.Doc, DOMAIN_MODULE_ACCESS)
export class TModuleSettings extends TDoc implements ModuleSettings {
  @Hidden() companyDefaults?: ModuleSettings['companyDefaults']
  @Hidden() enabled!: boolean
}

@Model(departments.class.ModuleGrant, core.class.Doc, DOMAIN_MODULE_ACCESS)
export class TModuleGrant extends TDoc implements ModuleGrant {
  @Hidden() person!: ModuleGrant['person']
  @Hidden() extra!: ModuleGrant['extra']
  @Hidden() blocked!: string[]
}

@Mixin(departments.mixin.DepartmentAutoMembers, core.class.Space)
class TDepartmentAutoMembers extends TSpace implements DepartmentAutoMembers {
  @Hidden() departmentAdded!: DepartmentAutoMembers['departmentAdded']
}

@Model(departments.class.DashboardLayout, core.class.Doc, 'dashboard' as Domain)
export class TDashboardLayout extends TDoc implements DashboardLayout {
  @Hidden() tiles!: DashboardLayout['tiles']
}

@Model(departments.class.CustomerWork, core.class.Doc, 'dashboard' as Domain)
export class TCustomerWork extends TDoc implements CustomerWork {
  @Hidden() kind!: CustomerWork['kind']
  @Hidden() customer!: string
  @Hidden() assignee?: string
  @Hidden() actor?: string
  @Hidden() title?: string
  @Hidden() outcome?: string
  @Hidden() note?: string
  @Hidden() next?: number
  @Hidden() time?: number
  @Hidden() labels?: string[]
}
export function createModel (builder: Builder): void {
  builder.createModel(
    TProblem,
    TCustomerWork,
    TDashboardLayout,
    TDepartmentAccess,
    TDepartmentAutoMembers,
    TOrderFlow,
    TTvSettings,
    TTvCard,
    TOrderPhoto,
    TOrderPrice,
    TOrderShare,
    TWorkOrder,
    TWorkOrderMedia,
    TWorkOrderMail,
    TOrder,
    TOrderAction,
    TOrderRule,
    TRuleRun,
    TAuditEvent,
    TTrackingSettings,
    TModuleSettings,
    TModuleGrant
  )
  for (const cls of [
    departments.class.Problem,
    departments.class.OrderPrice,
    departments.class.OrderShare,
    departments.class.WorkOrder,
    departments.class.WorkOrderMedia,
    departments.class.WorkOrderMail
  ]) {
    builder.mixin(cls, core.class.Class, core.mixin.IndexConfiguration, { indexes: [], searchDisabled: true })
  }
  // Inbox: show orders by number and title, and open them on the orders page.
  // Mixin ids are written out so this model does not need the view model package.
  builder.mixin(
    departments.class.Order,
    core.class.Class,
    'view:mixin:ObjectTitle' as Ref<MixinOf<Class<Obj> & Record<string, unknown>>>,
    {
      titleProvider: departments.function.OrderTitle
    }
  )
  builder.mixin(
    departments.class.Order,
    core.class.Class,
    'view:mixin:ObjectIdentifier' as Ref<MixinOf<Class<Obj> & Record<string, unknown>>>,
    {
      provider: departments.function.OrderTitle
    }
  )
  builder.mixin(
    departments.class.Order,
    core.class.Class,
    'view:mixin:ObjectPanel' as Ref<MixinOf<Class<Obj> & Record<string, unknown>>>,
    {
      component: departments.component.OrderPanel
    }
  )
  builder.createDoc(
    workbench.class.Application,
    core.space.Model,
    {
      label: departments.string.Dashboard,
      icon: icon('tracker:icon:TimeReport'),
      alias: 'dashboard',
      hidden: false,
      position: 'top',
      order: -101,
      component: departments.component.Dashboard
    },
    departments.app.Dashboard
  )
  builder.createDoc(
    workbench.class.Application,
    core.space.Model,
    {
      label: departments.string.TodayTasks,
      icon: icon('view:icon:TodoList'),
      alias: 'today-tasks',
      hidden: false,
      position: 'top',
      order: -100,
      component: departments.component.TodayTasks
    },
    departments.app.TodayTasks
  )
  builder.createDoc(
    workbench.class.Application,
    core.space.Model,
    {
      label: departments.string.Tracking,
      icon: icon('view:icon:Eye'),
      alias: 'tracking',
      hidden: false,
      navigatorModel: {
        specials: [
          {
            id: 'log',
            label: departments.string.ActivityLog,
            icon: icon('activity:icon:Activity'),
            component: departments.component.ActivityLog
          },
          {
            id: 'workload',
            label: departments.string.Workload,
            icon: icon('tracker:icon:TimeReport'),
            component: departments.component.Workload
          },
          {
            id: 'settings',
            label: departments.string.TrackingSettings,
            icon: icon('setting:icon:Setting'),
            component: departments.component.TrackingSettingsPage
          }
        ],
        spaces: []
      }
    },
    departments.app.Tracking
  )
  builder.createDoc(
    workbench.class.Application,
    core.space.Model,
    {
      label: departments.string.Orders,
      icon: icon('view:icon:TodoList'),
      alias: 'orders',
      hidden: false,
      navigatorModel: {
        specials: [
          {
            id: 'orders',
            label: departments.string.Orders,
            icon: icon('view:icon:List'),
            component: departments.component.Orders
          },
          {
            id: 'work-orders',
            label: departments.string.WorkOrders,
            icon: icon('view:icon:Setting'),
            component: departments.component.WorkOrders
          },
          {
            id: 'board',
            label: departments.string.OrderBoard,
            icon: icon('view:icon:Table'),
            component: departments.component.OrderBoard
          },
          {
            id: 'timeline',
            label: departments.string.OrderTimeline,
            icon: icon('calendar:icon:Calendar'),
            component: departments.component.OrderTimeline
          },
          {
            id: 'flow',
            label: departments.string.OrderFlow,
            icon: icon('view:icon:Tree'),
            component: departments.component.OrderFlowSettings,
            visibleIf: departments.function.IsOrderAdmin
          },
          {
            id: 'tv',
            label: departments.string.TvScreen,
            icon: icon('view:icon:Table'),
            component: departments.component.TvScreen,
            visibleIf: departments.function.IsOrderAdmin
          },
          {
            id: 'rules',
            label: departments.string.OrderRules,
            icon: icon('setting:icon:Setting'),
            component: departments.component.OrderRules,
            visibleIf: departments.function.IsOrderAdmin
          }
        ],
        spaces: []
      }
    },
    departments.app.Orders
  )
  builder.createDoc(
    workbench.class.Application,
    core.space.Model,
    {
      label: departments.string.Departments,
      icon: hr.icon.Department,
      alias: departmentsId,
      hidden: false,
      navigatorModel: {
        specials: [
          {
            id: 'directory',
            label: departments.string.Departments,
            icon: hr.icon.Department,
            component: departments.component.Directory
          }
        ],
        spaces: []
      }
    },
    departments.app.Departments
  )
}
