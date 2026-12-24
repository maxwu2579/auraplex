// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import {
  orderFlowIds,
  type AccountUuid,
  type Class,
  type Client,
  type CompanyModuleDefaults,
  type DashboardTile,
  type Doc,
  type Mixin,
  type ModuleAccess,
  type ModuleExtra,
  type Ref,
  type Space,
  type StepFields
} from '@hcengineering/core'
import type { MasterTag } from '@hcengineering/card'
import type { Department } from '@hcengineering/hr'
import type { OrderRule, RuleRun } from './rules'
import type { Problem } from './problems'
import type { OrderPhoto, OrderPrice, TvCard, TvSettings } from './tv'
import type { OrderShare, WorkOrder, WorkOrderMail, WorkOrderMedia } from './workOrder'
import { plugin, type IntlString, type Plugin, type Resource } from '@hcengineering/platform'
import type { AnyComponent } from '@hcengineering/ui'

export { primaryStaffDepartments } from './staffDepartment'
export * from './orderTimeline'
export * from './tasks'
export * from './board'
export * from './rules'
export * from './problems'
export * from './tv'
export * from './workOrder'

export type DepartmentPermission = 'create' | 'update' | 'delete' | 'comment' | 'invite' | 'manageMembers'
export interface DepartmentAccess extends Department {
  administrators: AccountUuid[]
  supervisors: AccountUuid[]
  employees: AccountUuid[]
  readers: AccountUuid[]
  adminPermissions: DepartmentPermission[]
  supervisorPermissions: DepartmentPermission[]
  employeePermissions: DepartmentPermission[]
  readerPermissions: DepartmentPermission[]
  projectSpace?: Ref<Space>
  documentSpace?: Ref<Space>
  driveSpace?: Ref<Space>
  /** Application form types managed by this department. */
  applicationTypes?: Array<Ref<MasterTag>>
  archived: boolean
  contactVisibility?: 'company' | 'department' | 'admins'
  modules?: string[]
  autoJoin?: Record<string, Ref<Space>[]>
  moduleAccess?: ModuleAccess
  /** Who gets a new order stage of this department when nobody was picked (must be a member). */
  orderAssignee?: AccountUuid
  /** Tracking access: supervisors (set by super admins) and staff (set by the department admin). */
  supervisorsSeeTracking?: boolean
  employeesSeeTracking?: boolean
}

export type OrderApproval = { by: 'deptAdmins' } | { by: 'person', person: AccountUuid }

/** One stage of the order flow template, e.g. 设计 handled by the design department. */
export interface OrderFlowStage {
  id: string
  name: string
  department?: Ref<Department>
  waitForPayment?: boolean
  limitDays?: number
  approval?: OrderApproval
  steps: Array<string | StepFields<AccountUuid>>
}

/** The order flow every new order copies. Changes only affect orders created afterwards. */
export interface OrderFlow extends Doc {
  /** Only flows the company added; the four presets are named by the interface. */
  name?: string
  stages: OrderFlowStage[]
}

export type OrderStageStatus = 'waiting' | 'active' | 'done' | 'approval'
export interface OrderStage {
  id: string
  name: string
  department?: Ref<Department>
  status: OrderStageStatus
  assignee?: AccountUuid
  steps: Array<
  StepFields<AccountUuid> & { id?: string, done: boolean, notified?: boolean, startedOn?: number, doneOn?: number }
  >
  limitDays?: number
  approval?: OrderApproval
  startedOn?: number
  doneOn?: number
  todo?: Ref<Doc>
  remindedOn?: number
  waitForPayment?: boolean
}

/** A customer order moving through the stages. Only the system changes stages (via OrderAction). */
export type FlowKey = keyof typeof orderFlowIds
export type FlowChoice = FlowKey | 'free' | Ref<OrderFlow>
export interface Order extends Doc {
  /** A preset, 'free' (stages picked for this order only) or the id of a flow the company added. */
  flow?: FlowChoice
  /** Name of an added flow when the order was made; kept if the flow is renamed or deleted. */
  flowName?: string
  customStages?: OrderFlowStage[]
  workPriority?: import('@hcengineering/core').WorkPriority
  number: string
  title: string
  customer: string
  note: string
  paidOn?: number
  paidAmount?: string
  paidNote?: string
  paidBy?: AccountUuid
  /** Part of the price that was received, 1 to 99; everyone who sees the order sees it. */
  paidPercent?: number
  /** A part payment is enough to go on: stages that wait for payment may start. */
  paymentReleased?: boolean
  salesOwner: AccountUuid
  stages: OrderStage[]
  current: number
  /** pending: created but not started yet (started by hand or by scanning its QR code). */
  state: 'pending' | 'active' | 'done' | 'cancelled'
  /** Linked places, created on first use: chat channel, tracker component, document, drive folder. */
  channel?: Ref<Doc>
  component?: Ref<Doc>
  document?: Ref<Doc>
  folder?: Ref<Doc>
  /** The tracker project / teamspace / drive that holds the linked component, document and folder. */
  linkSpaces?: Record<string, Ref<Space>>
}

export type OrderActionKind =
  | 'assign'
  | 'stepAdd'
  | 'stepEdit'
  | 'stepRemove'
  | 'step'
  | 'complete'
  | 'escalate'
  | 'return'
  | 'insert'
  | 'reorder'
  | 'approve'
  | 'reject'
  | 'start'
  | 'scan'
  | 'cancel'
  | 'paid'
  | 'unpaid'
  | 'takeover'
  | 'paymentContinues'
  | 'payNote'

/** A request to move an order; checked by the server, applied by the system, kept as history. */
export interface OrderAction extends Doc {
  order: Ref<Order>
  kind: OrderActionKind
  stage: string
  actor: AccountUuid
  assignee?: AccountUuid
  step?: number
  stepId?: string
  estimateDays?: number
  target?: string
  reason?: string
  paidAmount?: string
  paidNote?: string
  paidPercent?: number
  release?: boolean
  position?: number
  stageOrder?: string[]
  /** insert: name and department of the stage added right after the current one. */
  name?: string
  department?: Ref<Department>
  /** Written by the system for an automatic assignment; only kept in the history. */
  auto?: boolean
  previousAssignee?: AccountUuid
}

export const flowKeys = Object.keys(orderFlowIds) as FlowKey[]
export const isPreset = (key: string): key is FlowKey => Object.keys(orderFlowIds).includes(key)
export const flowId = (key: FlowKey | Ref<OrderFlow>): Ref<OrderFlow> =>
  (isPreset(key) ? orderFlowIds[key] : key) as Ref<OrderFlow>
/** Flows the company added next to the four presets. */
export const addedFlows = (flows: OrderFlow[]): OrderFlow[] =>
  flows
    .filter((it) => !Object.values<string>(orderFlowIds).includes(it._id))
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))

const stageNames = {
  sales: '销售',
  design: '设计',
  confirmation: '客户确认',
  materials: '采购备料',
  assembly: '组装',
  testing: '测试',
  shipping: '发货',
  training: '安装培训',
  delivery: '发货安装',
  purchase: '采购',
  receipt: '到货检查',
  assessment: '检查评估',
  repair: '拆机维修'
}

function defaults (...ids: Array<keyof typeof stageNames>): OrderFlowStage[] {
  return ids.map((id, index) => ({ id, name: stageNames[id], waitForPayment: index === 1, steps: [] }))
}

export const flowDefaults = {
  standard: defaults('sales', 'materials', 'assembly', 'testing', 'shipping', 'training'),
  custom: defaults('sales', 'design', 'confirmation', 'materials', 'assembly', 'testing', 'delivery'),
  procurement: defaults('sales', 'purchase', 'receipt', 'shipping'),
  overhaul: defaults('sales', 'assessment', 'repair', 'assembly', 'testing', 'shipping')
}
export const defaultOrderStages = flowDefaults.standard

export function templateStages (key: FlowKey | Ref<OrderFlow>, flows: OrderFlow[]): OrderFlowStage[] {
  const saved = flows.find((it) => it._id === flowId(key))?.stages
  if (saved !== undefined && saved.length > 0) return saved
  return isPreset(key) ? flowDefaults[key] : []
}

export type AuditKind = 'update' | 'delete' | 'login' | 'view' | 'export' | 'search' | 'alert' | 'whatsapp'

/**
 * Things Huly's change log does not keep: logins, pages opened, exports, and anomaly alerts.
 * Repeated opens of the same page by the same person within 30 minutes are one record with a count.
 */
export interface AuditEvent extends Doc {
  kind: AuditKind
  actor: AccountUuid
  label: string
  objectId?: string
  objectClass?: string
  objectSpace?: string
  count: number
  firstOn: number
  lastOn: number
}

/** Super admin settings for tracking. */
export interface TrackingSettings extends Doc {
  viewRetentionDays: number
  alertCount: number
  alertMinutes: number
  lastCleanup?: number
}

export const defaultTrackingSettings = { viewRetentionDays: 365, alertCount: 100, alertMinutes: 60 }

export interface ModuleSettings extends Doc {
  companyDefaults?: CompanyModuleDefaults
  enabled: boolean
}
export interface ModuleGrant extends Doc {
  person: AccountUuid
  extra: ModuleExtra
  blocked: string[]
}

export interface DepartmentAutoMembers extends Space {
  departmentAdded: AccountUuid[]
}

export interface CustomerWork extends Doc {
  kind: 'call' | 'tags' | 'assignment'
  customer: string
  assignee?: string
  actor?: string
  title?: string
  outcome?: string
  note?: string
  next?: number
  time?: number
  labels?: string[]
}

export interface DashboardLayout extends Doc {
  tiles: DashboardTile[]
}

export const departmentsId = 'departments' as Plugin
export default plugin(departmentsId, {
  mixin: {
    DepartmentAccess: '' as Ref<Mixin<DepartmentAccess>>,
    DepartmentAutoMembers: '' as Ref<Mixin<DepartmentAutoMembers>>
  },
  class: {
    CustomerWork: '' as Ref<Class<CustomerWork>>,
    DashboardLayout: '' as Ref<Class<DashboardLayout>>,
    ModuleSettings: '' as Ref<Class<ModuleSettings>>,
    ModuleGrant: '' as Ref<Class<ModuleGrant>>,
    Order: '' as Ref<Class<Order>>,
    OrderFlow: '' as Ref<Class<OrderFlow>>,
    TvSettings: '' as Ref<Class<TvSettings>>,
    TvCard: '' as Ref<Class<TvCard>>,
    OrderPhoto: '' as Ref<Class<OrderPhoto>>,
    OrderPrice: '' as Ref<Class<OrderPrice>>,
    OrderShare: '' as Ref<Class<OrderShare>>,
    WorkOrder: '' as Ref<Class<WorkOrder>>,
    WorkOrderMedia: '' as Ref<Class<WorkOrderMedia>>,
    WorkOrderMail: '' as Ref<Class<WorkOrderMail>>,
    OrderAction: '' as Ref<Class<OrderAction>>,
    Problem: '' as Ref<Class<Problem>>,
    AuditEvent: '' as Ref<Class<AuditEvent>>,
    TrackingSettings: '' as Ref<Class<TrackingSettings>>,
    OrderRule: '' as Ref<Class<OrderRule>>,
    RuleRun: '' as Ref<Class<RuleRun>>
  },
  ids: {
    ModuleSettings: '' as Ref<ModuleSettings>,
    OrderFlow: '' as Ref<OrderFlow>,
    TvSettings: '' as Ref<TvSettings>,
    TrackingSettings: '' as Ref<TrackingSettings>
  },
  app: {
    Dashboard: '' as Ref<Doc>,
    Departments: '' as Ref<Doc>,
    Orders: '' as Ref<Doc>,
    Tracking: '' as Ref<Doc>,
    TodayTasks: '' as Ref<Doc>
  },
  component: {
    CustomerActions: '' as AnyComponent,
    CustomerReplyQueue: '' as AnyComponent,
    WhatsAppCalls: '' as AnyComponent,
    Dashboard: '' as AnyComponent,
    Directory: '' as AnyComponent,
    Orders: '' as AnyComponent,
    OrderFlowSettings: '' as AnyComponent,
    TvScreen: '' as AnyComponent,
    ActivityLog: '' as AnyComponent,
    Workload: '' as AnyComponent,
    TrackingSettingsPage: '' as AnyComponent,
    TodayActivity: '' as AnyComponent,
    TodayTasks: '' as AnyComponent,
    TaskBadge: '' as AnyComponent,
    OrderPanel: '' as AnyComponent,
    OrderBoard: '' as AnyComponent,
    OrderTimeline: '' as AnyComponent,
    WorkOrders: '' as AnyComponent,
    OrderRules: '' as AnyComponent
  },
  function: {
    IsOrderAdmin: '' as Resource<(spaces: Space[]) => Promise<boolean>>,
    OrderTitle: '' as Resource<(client: Client, ref: Ref<Doc>, doc?: Doc) => Promise<string>>
  },
  string: {
    CustomerReplies: '' as IntlString,
    CustomerReplyWindow: '' as IntlString,
    CustomerClaim: '' as IntlString,
    CustomerAssign: '' as IntlString,
    CustomerCallWhatsApp: '' as IntlString,
    CustomerRecordCall: '' as IntlString,
    CustomerCallOutcome: '' as IntlString,
    CustomerConnected: '' as IntlString,
    CustomerCallPending: '' as IntlString,
    CustomerMissed: '' as IntlString,
    CustomerVoicemail: '' as IntlString,
    CustomerWrongNumber: '' as IntlString,
    CustomerNextDate: '' as IntlString,
    CustomerCallNote: '' as IntlString,
    CustomerLabels: '' as IntlString,
    Dashboard_customerCalls: '' as IntlString,
    Dashboard_inboxUnowned: '' as IntlString,
    CustomerConnectionRate: '' as IntlString,

    Dashboard: '' as IntlString,
    DashboardToday: '' as IntlString,
    DashboardYesterday: '' as IntlString,
    DashboardThisWeek: '' as IntlString,
    DashboardLastWeek: '' as IntlString,
    DashboardThisMonth: '' as IntlString,
    DashboardLastMonth: '' as IntlString,
    DashboardSeven: '' as IntlString,
    DashboardThirty: '' as IntlString,
    DashboardNinety: '' as IntlString,
    DashboardThisQuarter: '' as IntlString,
    DashboardThisYear: '' as IntlString,
    DashboardAll: '' as IntlString,
    DashboardEmployee: '' as IntlString,
    DashboardDepartment: '' as IntlString,
    DashboardEveryone: '' as IntlString,
    DashboardFrom: '' as IntlString,
    DashboardTo: '' as IntlString,
    DashboardNumber: '' as IntlString,
    DashboardChart: '' as IntlString,
    DashboardRefresh: '' as IntlString,
    DashboardEdit: '' as IntlString,
    DashboardCancel: '' as IntlString,
    DashboardAdd: '' as IntlString,
    DashboardRemove: '' as IntlString,
    DashboardSave: '' as IntlString,
    DashboardSaved: '' as IntlString,
    DashboardReset: '' as IntlString,
    DashboardWide: '' as IntlString,
    DashboardSmall: '' as IntlString,
    DashboardBack: '' as IntlString,
    DashboardEmpty: '' as IntlString,
    DashboardError: '' as IntlString,
    DashboardDefaultCards: '' as IntlString,
    DashboardChange: '' as IntlString,
    DashboardAverage: '' as IntlString,
    DashboardBest: '' as IntlString,
    DashboardTop: '' as IntlString,
    Dashboard_mineApproval: '' as IntlString,
    Dashboard_pendingApproval: '' as IntlString,
    Dashboard_approved: '' as IntlString,
    Dashboard_rejected: '' as IntlString,
    Dashboard_approvalTime: '' as IntlString,
    Dashboard_orderUrgent: '' as IntlString,
    Dashboard_orderNew: '' as IntlString,
    Dashboard_orderStages: '' as IntlString,
    Dashboard_orderLate: '' as IntlString,
    Dashboard_orderPaid: '' as IntlString,
    Dashboard_orderMine: '' as IntlString,
    Dashboard_customerNew: '' as IntlString,
    Dashboard_mailSent: '' as IntlString,
    Dashboard_mailReceived: '' as IntlString,
    Dashboard_cardReview: '' as IntlString,
    Dashboard_todoDone: '' as IntlString,
    Dashboard_todoLate: '' as IntlString,
    Dashboard_whatsapp: '' as IntlString,
    Dashboard_employeeRank: '' as IntlString,

    OrderOwnerTakeover: '' as IntlString,
    OrderFormerAssignee: '' as IntlString,

    OrderBoard: '' as IntlString,
    OrderTimeline: '' as IntlString,
    WorkOrders: '' as IntlString,
    OrderRules: '' as IntlString,
    TaskMailOverdue: '' as IntlString,
    TaskMailDueToday: '' as IntlString,
    TaskMailActiveOrders: '' as IntlString,
    TaskMailPendingApproval: '' as IntlString,
    TodayTasks: '' as IntlString,
    MyDepartmentTasks: '' as IntlString,
    TaskEmpty: '' as IntlString,
    TaskOverdueCount: '' as IntlString,
    TaskTypeOrder: '' as IntlString,
    TaskTypeIssue: '' as IntlString,
    TaskTypeTodo: '' as IntlString,
    TaskTypeApproval: '' as IntlString,
    TaskFinishTodo: '' as IntlString,
    TrackingPageSystem: '' as IntlString,
    TrackingPageLogin: '' as IntlString,
    TrackingPageOpen: '' as IntlString,
    TrackingPageExport: '' as IntlString,
    TrackingPageSearch: '' as IntlString,
    TrackingPageAlert: '' as IntlString,
    TrackingPageWhatsapp: '' as IntlString,
    TrackingPageOrderAction: '' as IntlString,
    TrackingPageComment: '' as IntlString,
    TrackingPageCreate: '' as IntlString,
    TrackingPageRemove: '' as IntlString,
    TrackingPageUpdate: '' as IntlString,
    TrackingPageLoadFailed: '' as IntlString,
    TrackingPageWhen: '' as IntlString,
    TrackingPageWho: '' as IntlString,
    TrackingPageAction: '' as IntlString,
    TrackingPageObject: '' as IntlString,
    TrackingPageChanges: '' as IntlString,
    TrackingPageActivity: '' as IntlString,
    TrackingPageNoAccess: '' as IntlString,
    TrackingPageDepartment: '' as IntlString,
    TrackingPageAll: '' as IntlString,
    TrackingPageAllVisible: '' as IntlString,
    TrackingPagePerson: '' as IntlString,
    TrackingPageFrom: '' as IntlString,
    TrackingPageTo: '' as IntlString,
    TrackingPageType: '' as IntlString,
    TrackingPageSearchPlaceholder: '' as IntlString,
    TrackingPageLoading: '' as IntlString,
    TrackingPageQuery: '' as IntlString,
    TrackingPageExportExcel: '' as IntlString,
    TrackingPageResultCount: '' as IntlString,
    TrackingPageLimitHint: '' as IntlString,
    TrackingPageRepeat: '' as IntlString,
    TrackingPageShortRepeat: '' as IntlString,
    TrackingPageExportActivity: '' as IntlString,
    TrackingPageWorkload: '' as IntlString,
    TrackingPageStagesDone: '' as IntlString,
    TrackingPageAverageDays: '' as IntlString,
    TrackingPageStagesOpen: '' as IntlString,
    TrackingPageTasksDone: '' as IntlString,
    TrackingPageOverdueTasks: '' as IntlString,
    TrackingPagePerPerson: '' as IntlString,
    TrackingPagePerDepartment: '' as IntlString,
    TrackingPageEachPerson: '' as IntlString,
    TrackingPageInProgress: '' as IntlString,
    TrackingPageWorkloadDenied: '' as IntlString,
    TrackingPageThisWeek: '' as IntlString,
    TrackingPageLastWeek: '' as IntlString,
    TrackingPageLastMonth: '' as IntlString,
    TrackingPageWorkloadHint: '' as IntlString,
    TrackingPageExportWorkload: '' as IntlString,
    TrackingPageTrackingSettings: '' as IntlString,
    TrackingPageOwnerOnly: '' as IntlString,
    TrackingPageRetentionDays: '' as IntlString,
    TrackingPageRetentionHint: '' as IntlString,
    TrackingPageMinutes: '' as IntlString,
    TrackingPageMaxViews: '' as IntlString,
    TrackingPageAlertHint: '' as IntlString,
    TrackingPageSettingsSaveError: '' as IntlString,
    TrackingPageSave: '' as IntlString,
    TrackingPageSaving: '' as IntlString,
    TrackingPageSettingsSaved: '' as IntlString,
    TrackingPageToday: '' as IntlString,
    TrackingPageTodayTitle: '' as IntlString,
    TrackingPageTodayOnly: '' as IntlString,
    TrackingPageClose: '' as IntlString,
    TrackingPageNoToday: '' as IntlString,
    TrackingPageMoreRecords: '' as IntlString,
    TrackingPageOpenTracking: '' as IntlString,
    TrackingPageTodayBadge: '' as IntlString,

    DirectoryAdministrator: '' as IntlString,
    DirectorySupervisor: '' as IntlString,
    DirectoryEmployee: '' as IntlString,
    DirectoryGuest: '' as IntlString,
    DirectoryConfiguredSpace: '' as IntlString,
    DirectoryAll: '' as IntlString,
    DirectoryEnabledModules: '' as IntlString,
    DirectoryDisabledModules: '' as IntlString,
    DirectoryNone: '' as IntlString,
    DirectoryEnabled: '' as IntlString,
    DirectoryEdit: '' as IntlString,
    DirectoryCanEdit: '' as IntlString,
    DirectoryView: '' as IntlString,
    DirectoryControlModules: '' as IntlString,
    DirectoryControlHint: '' as IntlString,
    DirectoryCompanyDefaults: '' as IntlString,
    DirectoryCompanyHint: '' as IntlString,
    DirectoryGuestLink: '' as IntlString,
    DirectoryModule: '' as IntlString,
    DirectorySaveDefaults: '' as IntlString,
    DirectoryDefaultsSaved: '' as IntlString,
    DirectoryMembers: '' as IntlString,
    DirectoryModuleAccess: '' as IntlString,
    DirectorySettings: '' as IntlString,
    DirectoryAddMembers: '' as IntlString,
    DirectoryPrivate: '' as IntlString,
    DirectoryRole: '' as IntlString,
    DirectoryExceptions: '' as IntlString,
    DirectoryMessage: '' as IntlString,
    DirectoryRemove: '' as IntlString,
    DirectoryExtra: '' as IntlString,
    DirectoryNoExtra: '' as IntlString,
    DirectoryBlocked: '' as IntlString,
    DirectorySaveExceptions: '' as IntlString,
    DirectoryCancel: '' as IntlString,
    DirectoryFilter: '' as IntlString,
    DirectorySpacePermissions: '' as IntlString,
    DirectoryAutoJoin: '' as IntlString,
    DirectoryContactVisibility: '' as IntlString,
    DirectoryCompany: '' as IntlString,
    DirectoryDepartment: '' as IntlString,
    DirectoryAdmins: '' as IntlString,
    DirectoryContactHint: '' as IntlString,
    ApplicationAssignments: '' as IntlString,
    ApplicationAssignmentsHint: '' as IntlString,
    ApplicationAssignmentsError: '' as IntlString,
    ApplicationAssignmentsEmpty: '' as IntlString,
    DirectoryDefaultOwner: '' as IntlString,
    DirectoryAutomaticOwner: '' as IntlString,
    DirectoryArchived: '' as IntlString,
    DirectoryCount: '' as IntlString,
    DirectoryOneMember: '' as IntlString,
    TodayMoreActions: '' as IntlString,
    DashboardRange: '' as IntlString,
    DashboardOtherRanges: '' as IntlString,
    DashboardCustom: '' as IntlString,
    DashboardNoChart: '' as IntlString,
    DashboardEmptyRange: '' as IntlString,
    ProblemMineCount: '' as IntlString,
    TodayMyTasks: '' as IntlString,
    TodayReplyCount: '' as IntlString,
    DirectoryAdminName: '' as IntlString,
    DirectoryPersonExceptions: '' as IntlString,
    DirectoryUnsaved: '' as IntlString,
    DirectoryDiscard: '' as IntlString,
    DirectoryMore: '' as IntlString,
    DirectoryFollowDepartment: '' as IntlString,
    DirectoryExtraView: '' as IntlString,
    DirectoryExtraEdit: '' as IntlString,
    DirectoryExtraEnable: '' as IntlString,
    DirectoryBlockPerson: '' as IntlString,
    DirectoryShowAllModules: '' as IntlString,
    DirectoryExceptionsHint: '' as IntlString,
    DirectoryRolePermissions: '' as IntlString,

    FlowDone: '' as IntlString,
    FlowActive: '' as IntlString,
    FlowWaiting: '' as IntlString,
    FlowApproval: '' as IntlString,
    FlowAssignee: '' as IntlString,
    FlowElapsed: '' as IntlString,
    FlowNeedsApproval: '' as IntlString,
    FlowLimit: '' as IntlString,
    FlowNewStage: '' as IntlString,
    FlowStageNameRequired: '' as IntlString,
    FlowSaved: '' as IntlString,
    FlowSaveFailed: '' as IntlString,
    FlowOwnerHint: '' as IntlString,
    FlowAdminHint: '' as IntlString,
    FlowNewOrdersOnly: '' as IntlString,
    FlowDeleteStage: '' as IntlString,
    FlowTimeLimit: '' as IntlString,
    FlowApprover: '' as IntlString,
    FlowNoApproval: '' as IntlString,
    FlowDepartmentAdmins: '' as IntlString,
    FlowStep: '' as IntlString,
    FlowAddStep: '' as IntlString,
    FlowAddStage: '' as IntlString,
    FlowSaving: '' as IntlString,

    OrderUnassignedDepartment: '' as IntlString,
    OrderUnderOneDay: '' as IntlString,
    OrderAssign: '' as IntlString,
    OrderCheckStep: '' as IntlString,
    OrderCompleteStage: '' as IntlString,
    OrderEscalate: '' as IntlString,
    OrderReturn: '' as IntlString,
    OrderInsert: '' as IntlString,
    OrderReorder: '' as IntlString,
    OrderApprove: '' as IntlString,
    OrderReject: '' as IntlString,
    OrderCreateDenied: '' as IntlString,
    OrderSaved: '' as IntlString,
    OrderEditDenied: '' as IntlString,
    OrderSubmitted: '' as IntlString,
    OrderActionDone: '' as IntlString,
    OrderActionDenied: '' as IntlString,
    OrderWaitingOnMe: '' as IntlString,
    OrderOrderTitle: '' as IntlString,
    OrderCustomer: '' as IntlString,
    OrderOptionalNote: '' as IntlString,
    OrderCompleted: '' as IntlString,
    OrderProgress: '' as IntlString,
    OrderAwaitingApproval: '' as IntlString,
    OrderInProgress: '' as IntlString,
    OrderReturned: '' as IntlString,
    OrderFinishAdjustment: '' as IntlString,
    OrderAdjustFlow: '' as IntlString,
    OrderUnassigned: '' as IntlString,
    OrderRejectionReason: '' as IntlString,
    OrderSubmitApproval: '' as IntlString,
    OrderHandOff: '' as IntlString,
    OrderExplainIssue: '' as IntlString,
    OrderReturnTo: '' as IntlString,
    OrderKeepAssignee: '' as IntlString,
    OrderAutomatic: '' as IntlString,
    OrderApprovalSubmitted: '' as IntlString,
    OrderCollapse: '' as IntlString,
    OrderShowAll: '' as IntlString,
    OrderStageProgress: '' as IntlString,
    OrderAllStagesDone: '' as IntlString,
    OrderDays: '' as IntlString,
    OrderOverdueDays: '' as IntlString,
    TaskOverdueReminder: '' as IntlString,
    OrderRemainingDays: '' as IntlString,
    OrderElapsed: '' as IntlString,
    OrderOrderInfo: '' as IntlString,

    OrderPage1: '' as IntlString,
    OrderPage2: '' as IntlString,
    OrderPage3: '' as IntlString,
    OrderPage4: '' as IntlString,
    OrderPage5: '' as IntlString,
    OrderPage6: '' as IntlString,
    OrderPage7: '' as IntlString,
    OrderPage8: '' as IntlString,
    OrderPage9: '' as IntlString,
    OrderPage10: '' as IntlString,
    OrderPage11: '' as IntlString,
    OrderPage12: '' as IntlString,
    OrderEmptyHint: '' as IntlString,
    OrderPage13: '' as IntlString,
    OrderPage14: '' as IntlString,
    OrderPage15: '' as IntlString,
    OrderPage16: '' as IntlString,
    OrderPage17: '' as IntlString,
    OrderPage18: '' as IntlString,
    OrderPage19: '' as IntlString,
    OrderPage20: '' as IntlString,
    OrderPage21: '' as IntlString,
    OrderPage22: '' as IntlString,
    OrderPage23: '' as IntlString,
    OrderPage24: '' as IntlString,
    OrderPage25: '' as IntlString,
    OrderPage26: '' as IntlString,
    OrderPage27: '' as IntlString,
    OrderPage28: '' as IntlString,
    OrderPage29: '' as IntlString,

    Departments: '' as IntlString,
    CreateDepartment: '' as IntlString,
    DepartmentName: '' as IntlString,
    ChooseAdministrator: '' as IntlString,
    Create: '' as IntlString,
    Save: '' as IntlString,
    Cancel: '' as IntlString,
    Member: '' as IntlString,
    CreatePermission: '' as IntlString,
    UpdatePermission: '' as IntlString,
    DeletePermission: '' as IntlString,
    CommentPermission: '' as IntlString,
    InvitePermission: '' as IntlString,
    ManageMembersPermission: '' as IntlString,
    NoPermission: '' as IntlString,
    Saved: '' as IntlString,
    SaveError: '' as IntlString,
    Processing: '' as IntlString,
    InviteHelp: '' as IntlString,
    Administrators: '' as IntlString,
    Supervisors: '' as IntlString,
    Employees: '' as IntlString,
    Readers: '' as IntlString,
    AdminPermissions: '' as IntlString,
    SupervisorPermissions: '' as IntlString,
    EmployeePermissions: '' as IntlString,
    ReaderPermissions: '' as IntlString,
    ProjectSpace: '' as IntlString,
    DocumentSpace: '' as IntlString,
    DriveSpace: '' as IntlString,
    Archived: '' as IntlString,
    Orders: '' as IntlString,
    FlowStandard: '' as IntlString,
    FlowCustom: '' as IntlString,
    FlowProcurement: '' as IntlString,
    FlowOverhaul: '' as IntlString,
    FlowFree: '' as IntlString,
    FlowCopy: '' as IntlString,
    FlowDiscard: '' as IntlString,
    FlowMissing: '' as IntlString,
    StepEstimate: '' as IntlString,
    StepExpected: '' as IntlString,
    StepEdit: '' as IntlString,
    StepRemove: '' as IntlString,
    StepConfirm: '' as IntlString,
    FlowCount: '' as IntlString,
    FlowRequired: '' as IntlString,
    FlowArrange: '' as IntlString,
    StepFinished: '' as IntlString,
    OrderFlow: '' as IntlString,
    TvScreen: '' as IntlString,
    Order: '' as IntlString,
    OrderNumber: '' as IntlString,
    OrderTitle: '' as IntlString,
    Customer: '' as IntlString,
    Note: '' as IntlString,
    SalesOwner: '' as IntlString,
    Stages: '' as IntlString,
    CurrentStage: '' as IntlString,
    OrderState: '' as IntlString,
    OrderActionLabel: '' as IntlString,
    OrderHandedOver: '' as IntlString,
    OrderEscalated: '' as IntlString,
    ApplicationWithdrawn: '' as IntlString,
    ApplicationCancelled: '' as IntlString,
    OrderAssigned: '' as IntlString,
    OrderFinished: '' as IntlString,
    OrderPaid: '' as IntlString,
    OrderPrices: '' as IntlString,
    OrderUnpaid: '' as IntlString,
    OrderMarkPaid: '' as IntlString,
    OrderPaymentContinues: '' as IntlString,
    ProblemReport: '' as IntlString,
    ProblemDepartment: '' as IntlString,
    ProblemSelectDepartment: '' as IntlString,
    ProblemAssignee: '' as IntlString,
    ProblemHandler: '' as IntlString,
    ProblemDepartmentLeads: '' as IntlString,
    ProblemDescription: '' as IntlString,
    ProblemNote: '' as IntlString,
    ProblemReporter: '' as IntlString,
    ProblemAttachments: '' as IntlString,
    ProblemAttachmentFailed: '' as IntlString,
    ProblemRemoveFile: '' as IntlString,
    ProblemFilesLimit: '' as IntlString,
    ProblemDuplicate: '' as IntlString,
    ProblemChanged: '' as IntlString,
    ProblemDenied: '' as IntlString,
    ProblemFailed: '' as IntlString,
    ProblemResolve: '' as IntlString,
    ProblemTransfer: '' as IntlString,
    ProblemResolved: '' as IntlString,
    ProblemTransferred: '' as IntlString,
    ProblemNotice: '' as IntlString,
    ProblemInformed: '' as IntlString,
    ProblemClose: '' as IntlString,
    ProblemSubmit: '' as IntlString,
    ProblemSaving: '' as IntlString,
    ProblemLoading: '' as IntlString,
    ProblemPendingCount: '' as IntlString,
    ProblemMine: '' as IntlString,
    ProblemReportedTo: '' as IntlString,
    ProblemEmpty: '' as IntlString,
    ProblemTask: '' as IntlString,
    ProblemHistory: '' as IntlString,
    ProblemDetail: '' as IntlString,
    ProblemOrderHistory: '' as IntlString,
    OrderUndoPayment: '' as IntlString,
    OrderPaymentAmount: '' as IntlString,
    OrderPaymentNote: '' as IntlString,
    OrderUndoPaymentReason: '' as IntlString,
    OrderWaitingForPayment: '' as IntlString,
    OrderStartsAfterPayment: '' as IntlString,
    OrderScanRecorded: '' as IntlString,
    OrderScanRemaining: '' as IntlString,
    OrderScanHandoff: '' as IntlString,
    OrderPaymentRequired: '' as IntlString,
    OrderPaymentCompletedStage: '' as IntlString,
    OrderWaitForPayment: '' as IntlString,
    OrderCancelledNotice: '' as IntlString,
    Tracking: '' as IntlString,
    ActivityLog: '' as IntlString,
    Workload: '' as IntlString,
    TrackingSettings: '' as IntlString,
    AuditEvent: '' as IntlString,
    TooManyViews: '' as IntlString,
    SupervisorsSeeTracking: '' as IntlString,
    EmployeesSeeTracking: '' as IntlString
  }
})
