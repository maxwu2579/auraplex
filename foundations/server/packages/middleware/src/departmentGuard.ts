// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, {
  AccountRole,
  hasAccountRole,
  TxFactory,
  dashboardCards,
  dashboardLayout,
  dashboardListDestinations,
  dashboardScope,
  type DashboardCardId,
  type DashboardTile,
  TxProcessor,
  canChangeDepartmentModuleException,
  departmentModuleGrantClass,
  departmentAutoJoinClasses,
  departmentModuleSettingsClass,
  departmentModuleSettingsId,
  effectiveDepartmentModules,
  companyModuleDefault,
  type CompanyModuleDefaults,
  toFindResult,
  moduleRoles,
  type ModuleAccess,
  applicationFormTypes,
  applicationProcessClass,
  type ModuleExtra,
  type DepartmentModuleException,
  type DocumentQuery,
  type Domain,
  type DomainParams,
  type DomainResult,
  type OperationDomain,
  type FindOptions,
  type FindResult,
  type WithLookup,
  type AssociationQuery,
  type SearchQuery,
  type SearchOptions,
  type SearchResult,
  clone,
  type Class,
  type Doc,
  type MeasureContext,
  type Ref,
  type SessionData,
  type Space,
  type Tx,
  type TxApplyIf,
  type TxCUD,
  type AttachedDoc,
  type TxCreateDoc,
  type TxMixin,
  type TxUpdateDoc
} from '@hcengineering/core'
import platform, { PlatformError, Severity, Status } from '@hcengineering/platform'
import {
  BaseMiddleware,
  type Middleware,
  type PipelineContext,
  type TxMiddlewareResult
} from '@hcengineering/server-core'
import { replyDue, unownedReplies } from './customerReplies'
import { callConfirmationId, incomingCallQuery, whatsappMessage, type IncomingWhatsappCall } from './whatsappCalls'
import { dashboardData } from './dashboardData'
import { dashboardTotal } from './dashboardTotals'
import { classifyDepartmentAction } from './departmentAction'
import {
  canChangeDepartment,
  canChangeDepartmentOptions,
  departmentRoles,
  effectivePermissions,
  type DepartmentMembers,
  type DepartmentPermission,
  type DepartmentPolicy
} from './departmentPolicy'
import { ruleDepartments, validRule, type RuleLike } from './ruleShape'
import {
  isPresetFlow,
  validFlowName,
  canChangeFlow,
  canCreateOrder,
  canEditOrder,
  canOrderAction,
  orderPaymentBlocksAction,
  type OrderLike,
  type RoleOf
} from './orderPolicy'
import {
  asksForTvKey,
  hasTvKey,
  tvSettingsClass,
  tvSettingsId,
  validOrderPhoto,
  validTvCard,
  validTvSettings,
  withoutTvKey
} from './tvPolicy'
import { isOwner, isSystem } from './utils'
import {
  isOrderSecret,
  orderPriceClass,
  orderPriceDomain,
  orderPriceModule,
  orderPriceRequest,
  orderShareClass,
  withoutPrices
} from './orderPrice'
import {
  orderShareDomain,
  orderShareRequest,
  workOrderClass,
  workOrderClasses,
  workOrderDomain,
  workOrderRequest
} from './workOrders'
import { problemClass, problemDomain, problemsRequest } from './problems'
import { auditEventClass, materialClass, materialRemovalPermissions } from './materialRemoval'
import { materialsPurchase, purchaseClass, purchasePhotoClass, type MaterialsWrite } from './materialPurchases'
import { manageQuotationSettings, quotationSettingsClass } from './quotationSettings'
import { importHistoricalPurchases } from './historicalPurchases'
import {
  importReferencePrices,
  priceImportAuditPrefix,
  quotationClass,
  quotationPrintDetails,
  saveQuotation,
  setReferencePrices,
  touchesReferencePrices
} from './materialQuotations'
import {
  applicationRelatedClasses,
  approveRequestClass,
  canSeeApplication,
  referencesHiddenApplication,
  attachmentClass,
  canChangeExecutionStatus,
  canChangeRequest,
  cardBaseClass,
  executionClass,
  isApplicationLocked,
  touchesApplicationContent,
  type RequestLike
} from './applicationPolicy'

export { auditEventClass } from './materialRemoval'

// This package sits below the plugins, so their ids are spelled out here.
export const departmentClass = 'hr:class:Department' as Ref<Class<Doc>>
export const departmentAccessMixin = 'departments:mixin:DepartmentAccess' as Ref<Class<Doc>>
export const orderClass = 'departments:class:Order' as Ref<Class<Doc>>
export const orderActionClass = 'departments:class:OrderAction' as Ref<Class<Doc>>
export const orderFlowClass = 'departments:class:OrderFlow' as Ref<Class<Doc>>
export const tvCardClass = 'departments:class:TvCard' as Ref<Class<Doc>>
export const orderPhotoClass = 'departments:class:OrderPhoto' as Ref<Class<Doc>>
export const orderRuleClass = 'departments:class:OrderRule' as Ref<Class<Doc>>
export const ruleRunClass = 'departments:class:RuleRun' as Ref<Class<Doc>>
export const trackingSettingsClass = 'departments:class:TrackingSettings' as Ref<Class<Doc>>
const auditKinds = ['login', 'view', 'export', 'search']
const spaceFields = ['projectSpace', 'documentSpace', 'driveSpace'] as const
const memberFields = { admin: 'administrators', supervisor: 'supervisors', employee: 'employees', reader: 'readers' }
const policyFields = {
  admin: 'adminPermissions',
  supervisor: 'supervisorPermissions',
  employee: 'employeePermissions',
  reader: 'readerPermissions'
}

export interface DepartmentRecord {
  name?: string
  createdOn?: number
  _id: Ref<Doc>
  members: DepartmentMembers
  policy: DepartmentPolicy
  spaces: Array<Ref<Space>>
  archived: boolean
  contactVisibility?: unknown
  modules?: unknown
  moduleAccess?: unknown
  autoJoin?: unknown
  orderAssignee?: unknown
  applicationTypes: string[]
  supervisorsSeeTracking: boolean
  employeesSeeTracking: boolean
}

const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((it): it is string => typeof it === 'string') : []

/** Read the DepartmentAccess mixin stored on an hr Department document. */
export function readDepartment (doc: Doc): DepartmentRecord | undefined {
  const access = (doc as unknown as Record<string, unknown>)[departmentAccessMixin] as
    Record<string, unknown> | undefined
  if (access === undefined) return undefined
  const members = {} as unknown as DepartmentMembers
  const policy = {} as unknown as DepartmentPolicy
  for (const role of departmentRoles) {
    members[role] = list(access[memberFields[role]])
    policy[role] = list(access[policyFields[role]]) as DepartmentPermission[]
  }
  const spaces = spaceFields.map((field) => access[field]).filter((it): it is Ref<Space> => typeof it === 'string')
  return {
    _id: doc._id,
    name: (doc as Doc & { name?: string }).name,
    createdOn: doc.createdOn,
    members,
    policy,
    spaces,
    archived: access.archived === true,
    contactVisibility: access.contactVisibility,
    modules: access.modules,
    moduleAccess: access.moduleAccess,
    autoJoin: access.autoJoin,
    orderAssignee: access.orderAssignee,
    applicationTypes: list(access.applicationTypes),
    supervisorsSeeTracking: access.supervisorsSeeTracking === true,
    employeesSeeTracking: access.employeesSeeTracking === true
  }
}

/**
 * Space documents of a department are maintained by the system (members, roles, name).
 * Members may only bump the issue counter, which creating a task needs.
 */
export function isCounterUpdate (tx: TxCUD<Doc>): boolean {
  if (tx._class !== core.class.TxUpdateDoc) return false
  const ops = (tx as TxUpdateDoc<Doc>).operations as Record<string, unknown>
  const keys = Object.keys(ops)
  if (keys.length !== 1 || keys[0] !== '$inc') return false
  const inc = ops.$inc as Record<string, unknown>
  return Object.keys(inc).every((key) => key === 'sequence')
}

function forbidden (): never {
  throw new PlatformError(new Status(Severity.ERROR, platform.status.Forbidden, {}))
}

type ModuleSettingsDoc = Doc & { enabled: boolean, companyDefaults?: CompanyModuleDefaults }
const moduleSettings = departmentModuleSettingsClass as Ref<Class<ModuleSettingsDoc>>
const moduleGrant = departmentModuleGrantClass as Ref<Class<Doc & DepartmentModuleException & { person: string }>>
const settingsId = departmentModuleSettingsId as Ref<Doc>
const grantId = (person: string): Ref<Doc> => ('departments:module-grant:' + person) as Ref<Doc>

/** Server-side enforcement of department roles on department pages and department spaces. */
export class DepartmentGuardMiddleware extends BaseMiddleware implements Middleware {
  private departments: DepartmentRecord[] = []
  private bySpace = new Map<Ref<Space>, DepartmentRecord>()
  private dirty = true
  private loadingDepartments?: Promise<void>
  private moduleConfiguration?: Promise<ModuleSettingsDoc | undefined>
  private readonly grants = new Map<string, Promise<DepartmentModuleException | undefined>>()

  static async create (
    _ctx: MeasureContext,
    context: PipelineContext,
    next: Middleware | undefined
  ): Promise<DepartmentGuardMiddleware> {
    return new DepartmentGuardMiddleware(context, next)
  }

  private async load (ctx: MeasureContext): Promise<void> {
    if (this.loadingDepartments !== undefined) {
      await this.loadingDepartments
      await this.load(ctx)
      return
    }
    if (!this.dirty) return
    this.dirty = false
    if (!this.context.hierarchy.hasClass(departmentClass)) return
    const pending = (async (): Promise<void> => {
      const docs = (await this.next?.findAll(ctx, departmentClass, {})) ?? []
      this.departments = docs.flatMap((doc) => readDepartment(doc) ?? [])
      this.bySpace = new Map(this.departments.flatMap((d) => d.spaces.map((space) => [space, d] as const)))
    })()
    this.loadingDepartments = pending
    try {
      await pending
    } catch (err) {
      this.dirty = true
      throw err
    } finally {
      this.loadingDepartments = undefined
    }
  }

  private moduleDefaults (): Parameters<typeof effectiveDepartmentModules>[3] {
    return this.departments.map((dept) => ({
      members: dept.members,
      moduleAccess: dept.moduleAccess as ModuleAccess | undefined,
      archived: dept.archived,
      modules: Array.isArray(dept.modules) ? list(dept.modules) : undefined
    }))
  }

  private readModuleSettings (ctx: MeasureContext<SessionData>): Promise<ModuleSettingsDoc | undefined> {
    if (this.moduleConfiguration === undefined) {
      const pending = this.findOne(ctx, moduleSettings, settingsId)
        .then((settings) => settings as ModuleSettingsDoc | undefined)
        .catch((err) => {
          if (this.moduleConfiguration === pending) this.moduleConfiguration = undefined
          throw err
        })
      this.moduleConfiguration = pending
    }
    return this.moduleConfiguration
  }

  private readGrant (ctx: MeasureContext<SessionData>, person: string): Promise<DepartmentModuleException | undefined> {
    const existing = this.grants.get(person)
    if (existing !== undefined) return existing
    const pending = this.findOne(ctx, moduleGrant, grantId(person))
      .then((grant) => grant as (Doc & DepartmentModuleException) | undefined)
      .catch((err) => {
        if (this.grants.get(person) === pending) this.grants.delete(person)
        throw err
      })
    this.grants.set(person, pending)
    return pending
  }

  private async moduleAccess (
    ctx: MeasureContext<SessionData>,
    enforceCeiling = false
  ): Promise<ReturnType<typeof effectiveDepartmentModules> | undefined> {
    const account = ctx.contextData.account
    if (isOwner(account, ctx) || !this.context.hierarchy.hasClass(moduleSettings)) return undefined
    const settings = await this.readModuleSettings(ctx)
    if (!enforceCeiling && settings?.enabled !== true) return undefined
    await this.load(ctx)
    const grant = await this.readGrant(ctx, account.uuid)
    return effectiveDepartmentModules(
      account.uuid,
      false,
      true,
      this.moduleDefaults(),
      grant,
      companyModuleDefault(settings?.companyDefaults, account.role)
    )
  }

  private protectedModule (_class: Ref<Class<Doc>>): string | undefined {
    if (
      [
        orderClass,
        orderActionClass,
        orderFlowClass,
        orderRuleClass,
        ruleRunClass,
        tvSettingsClass,
        tvCardClass,
        orderPhotoClass,
        ...workOrderClasses
      ].includes(_class)
    ) {
      return 'orders'
    }
    if ([auditEventClass, trackingSettingsClass].includes(_class)) return 'tracking'
    if (_class === 'whatsapp:class:Message') return 'whatsapp'
    const alias = _class.split(':')[0]
    if (alias === 'materials' || alias === 'prospects') return alias
  }

  // Auraplex: coalesce live reads per identity, and keep historical approval reads separate.
  private readonly hiddenApplicationIds = new Map<string, { expires: number, value: Promise<Set<string>> }>()
  private readonly approvalCards = new Map<string, { expires: number, value: Promise<Set<string>> }>()

  private async cachedApplicationIds (
    ctx: MeasureContext<SessionData>,
    cache: Map<string, { expires: number, value: Promise<Set<string>> }>,
    calculate: () => Promise<Set<string>>,
    maxAge = 30_000
  ): Promise<Set<string>> {
    const { account, grant } = ctx.contextData
    const key = JSON.stringify([account.uuid, account.role, account.socialIds, grant?.spaces])
    let entry = cache.get(key)
    if (entry === undefined || entry.expires <= Date.now()) {
      if (cache.size >= 128) cache.clear()
      entry = { expires: Date.now() + maxAge, value: calculate() }
      cache.set(key, entry)
    }
    try {
      const value = await entry.value
      // A write can invalidate this decision while the database reads are in flight.
      if (cache.get(key) !== entry) return await this.cachedApplicationIds(ctx, cache, calculate, maxAge)
      return value
    } catch (err) {
      if (cache.get(key) === entry) cache.delete(key)
      throw err
    }
  }

  private async hiddenApplications (ctx: MeasureContext<SessionData>): Promise<Set<string>> {
    const { account } = ctx.contextData
    if (isOwner(account, ctx) || account.role === AccountRole.Maintainer) return new Set()
    return await this.cachedApplicationIds(ctx, this.hiddenApplicationIds, () => this.calculateHiddenApplications(ctx))
  }

  private invalidateApplicationIds (transactions: Tx[]): void {
    for (const tx of transactions) {
      if (tx._class === core.class.TxApplyIf) {
        this.invalidateApplicationIds((tx as TxApplyIf).txes)
        continue
      }
      if (!TxProcessor.isExtendsCUD(tx._class)) continue
      const { objectClass, objectSpace } = tx as TxCUD<Doc>
      const approvalChanged = objectClass === approveRequestClass || objectClass === 'contact:class:Person'
      const hierarchy = this.context.hierarchy
      const card = cardBaseClass as Ref<Class<Doc>>
      const cardChanged =
        typeof hierarchy.isDerived === 'function' &&
        hierarchy.hasClass(card) &&
        hierarchy.hasClass(objectClass) &&
        hierarchy.isDerived(objectClass, card)
      if (objectClass === departmentClass) this.dirty = true
      if (approvalChanged) this.approvalCards.clear()
      if (
        approvalChanged ||
        cardChanged ||
        objectClass === departmentClass ||
        objectClass === applicationProcessClass ||
        objectSpace === core.space.Model
      ) {
        this.hiddenApplicationIds.clear()
      }
    }
  }

  override async handleBroadcast (ctx: MeasureContext<SessionData>): Promise<void> {
    this.invalidateApplicationIds(ctx.contextData.broadcast.txes)
    await super.handleBroadcast(ctx)
  }

  private async findApprovalCards (ctx: MeasureContext<SessionData>): Promise<Set<string>> {
    const person = await this.next?.findAll(
      ctx,
      'contact:class:Person' as Ref<Class<Doc>>,
      {
        personUuid: ctx.contextData.account.uuid
      },
      { limit: 1 }
    )
    const myApprovalCards = new Set<string>()
    if (person?.[0] !== undefined) {
      type ApprovalRecord = Doc & { card: Ref<Doc>, user: Ref<Doc> }
      const requestClass = approveRequestClass as Ref<Class<ApprovalRecord>>
      const user = person[0]._id
      const [requests, assigned, reassigned] = await Promise.all([
        this.next?.findAll(ctx, requestClass, { user }),
        this.next?.findAll(ctx, core.class.TxCreateDoc, { objectClass: requestClass, 'attributes.user': user }),
        this.next?.findAll(ctx, core.class.TxUpdateDoc, { objectClass: requestClass, 'operations.user': user })
      ])
      for (const request of requests ?? []) myApprovalCards.add(request.card)
      const previousIds = [
        ...new Set([...(assigned ?? []), ...(reassigned ?? [])].map((tx) => tx.objectId as Ref<ApprovalRecord>))
      ]
      if (previousIds.length > 0) {
        const previous = await this.next?.findAll(ctx, requestClass, { _id: { $in: previousIds } })
        for (const request of previous ?? []) myApprovalCards.add(request.card)
      }
    }
    return myApprovalCards
  }

  private async calculateHiddenApplications (ctx: MeasureContext<SessionData>): Promise<Set<string>> {
    const account = ctx.contextData.account
    const hierarchy = this.context.hierarchy
    const cardClass = cardBaseClass as Ref<Class<Doc>>
    if (
      isOwner(account, ctx) ||
      account.role === AccountRole.Maintainer ||
      !hierarchy.hasClass(applicationProcessClass) ||
      !hierarchy.hasClass(cardClass)
    ) {
      return new Set()
    }
    const forms = applicationFormTypes(hierarchy, (await this.next?.findAll(ctx, applicationProcessClass, {})) ?? [])
    if (forms.length === 0) return new Set()
    const expand = (types: Ref<Class<Doc>>[]): Ref<Class<Doc>>[] => [
      ...new Set(types.flatMap((type) => [type, ...(hierarchy.getDescendants(type) as Ref<Class<Doc>>[])]))
    ]
    await this.load(ctx)
    const assignedTypes = new Set(
      this.departments.flatMap((department) =>
        !department.archived &&
        (department.members.admin.includes(account.uuid) || department.members.supervisor.includes(account.uuid))
          ? forms.filter((type) => department.applicationTypes.includes(type))
          : []
      )
    )
    const myDepartmentTypes = new Set(expand([...assignedTypes]))
    const cards = await this.next?.findAll(
      ctx,
      cardClass,
      { _class: { $in: expand(forms) } },
      {
        projection: { _id: 1, _class: 1, createdBy: 1 }
      }
    )
    if (cards == null || cards.length === 0) return new Set()
    const myApprovalCards = await this.cachedApplicationIds(
      ctx,
      this.approvalCards,
      async () => await this.findApprovalCards(ctx),
      300_000
    )
    const mySocialIds = new Set(account.socialIds)
    return new Set(
      cards
        .filter(
          (card) =>
            !canSeeApplication({
              id: card._id,
              type: card._class,
              createdBy: card.createdBy,
              mySocialIds,
              myApprovalCards,
              myDepartmentTypes
            })
        )
        .map((card) => card._id)
    )
  }

  private applicationReadClass (_class: Ref<Class<Doc>>): boolean {
    const hierarchy = this.context.hierarchy
    if (!hierarchy.hasClass(_class) || typeof hierarchy.isDerived !== 'function') return false
    return [cardBaseClass, ...applicationRelatedClasses, core.class.Tx].some((id) => {
      const base = id as Ref<Class<Doc>>
      return hierarchy.hasClass(base) && (hierarchy.isDerived(_class, base) || hierarchy.isDerived(base, _class))
    })
  }

  // Auraplex: communication does not pass through findAll.
  override async domainRequest (
    ctx: MeasureContext<SessionData>,
    domain: OperationDomain,
    args: DomainParams
  ): Promise<DomainResult> {
    if (domain === problemDomain) {
      const account = ctx.contextData?.account
      if (account === undefined || !hasAccountRole(account, AccountRole.User)) forbidden()
      if (!this.context.hierarchy.hasClass(problemClass)) return { domain, value: { error: 'unavailable' } }
      const departments = (await this.next?.findAll(ctx, departmentClass, {})) ?? []
      // Only real departments (with department access settings), as on the Departments page; skips the HR root "Organization".
      const teams = departments.flatMap((doc) => {
        const team = readDepartment(doc)
        return team === undefined ? [] : [team]
      })
      // These records have their own append-only history and are read through checked requests.
      ctx.contextData.broadcast.targets ??= {}
      ctx.contextData.broadcast.targets.problems = async (tx) =>
        (tx as TxCUD<Doc>).objectClass === problemClass ? { target: [] } : undefined
      const value = await problemsRequest(args, {
        actor: account.uuid,
        owner: isOwner(account, ctx),
        teams,
        factory: new TxFactory(account.primarySocialId, true),
        approval: (cls) => this.context.hierarchy.isDerived(cls, 'process:class:ProcessToDo' as Ref<Class<Doc>>),
        blobExists: async (file) =>
          (await this.context.storageAdapter?.stat(ctx, this.context.workspace, file))?.contentType ===
          'application/x-auraplex-problem-file',
        findOne: async (cls, query, options) =>
          (await this.next?.findAll(ctx, cls, query, { ...options, limit: 1 }))?.[0],
        findAll: async (cls, query, options) => (await this.next?.findAll(ctx, cls, query, options)) ?? [],
        apply: async (batch) => {
          const result = await this.provideTx(ctx, [batch])
          return (Array.isArray(result) ? result[0] : result)?.success === true
        }
      })
      return { domain, value }
    }
    if (domain === 'order-price') {
      const account = ctx.contextData?.account
      if (
        account === undefined ||
        !hasAccountRole(account, AccountRole.User) ||
        !this.context.hierarchy.hasClass(orderPriceClass)
      ) {
        return { domain, value: { allowed: false } }
      }
      ctx.contextData.broadcast.targets ??= {}
      ctx.contextData.broadcast.targets.orderPrices = async (tx) =>
        (tx as TxCUD<Doc>).objectClass === orderPriceClass ? { target: [] } : undefined
      const value = await orderPriceRequest(args, await this.priceLevel(ctx), {
        factory: new TxFactory(account.primarySocialId, true),
        findOne: async (cls, query, options) =>
          (await this.next?.findAll(ctx, cls, query, { ...options, limit: 1 }))?.[0],
        apply: async (batch) => {
          const result = await this.provideTx(ctx, [batch])
          return (Array.isArray(result) ? result[0] : result)?.success === true
        }
      })
      return { domain, value }
    }
    if (domain === workOrderDomain || domain === orderShareDomain) {
      const account = ctx.contextData?.account
      if (
        account === undefined ||
        !hasAccountRole(account, AccountRole.User) ||
        !this.context.hierarchy.hasClass(workOrderClass) ||
        (await this.moduleAccess(ctx))?.('orders') === 'none'
      ) {
        return { domain, value: { error: 'forbidden' } }
      }
      const access = {
        actor: account.uuid,
        admin:
          isOwner(account, ctx) ||
          account.role === AccountRole.Maintainer ||
          this.departments.some((d) => !d.archived && d.members.admin.includes(account.uuid)),
        now: Date.now(),
        factory: new TxFactory(account.primarySocialId, true),
        findOne: async <T extends Doc>(cls: Ref<Class<T>>, query: DocumentQuery<T>, options?: FindOptions<T>) =>
          (await this.next?.findAll(ctx, cls, query, { ...options, limit: 1 }))?.[0],
        findAll: async <T extends Doc>(cls: Ref<Class<T>>, query: DocumentQuery<T>, options?: FindOptions<T>) =>
          (await this.next?.findAll(ctx, cls, query, options)) ?? [],
        apply: async (batch: Tx) => {
          const result = await this.provideTx(ctx, [batch])
          return (Array.isArray(result) ? result[0] : result)?.success === true
        }
      }
      if (domain === workOrderDomain) return { domain, value: await workOrderRequest(args, access) }
      ctx.contextData.broadcast.targets ??= {}
      ctx.contextData.broadcast.targets.orderShare = async (tx) =>
        (tx as TxCUD<Doc>).objectClass === orderShareClass ? { target: [] } : undefined
      return { domain, value: await orderShareRequest(args, access) }
    }
    if (domain === 'materials-reference-price' || domain === 'materials-reference-price-import') {
      const access = await this.materialsWrite(ctx)
      if (!this.isMaterialManager(ctx)) forbidden()
      return {
        domain,
        value:
          domain === 'materials-reference-price-import'
            ? await importReferencePrices(args, access)
            : await setReferencePrices(args, access)
      }
    }
    if (domain === 'materials-quotation-settings') {
      const access = await this.materialsWrite(ctx, args.op !== 'read')
      return {
        domain,
        value: await manageQuotationSettings(args, access, this.isMaterialManager(ctx, false), forbidden)
      }
    }
    if (domain === 'materials-quotation-print') {
      return { domain, value: await quotationPrintDetails(args.id, await this.materialsWrite(ctx, false)) }
    }
    if (domain === 'materials-quotation') {
      return { domain, value: await saveQuotation(args, await this.materialsWrite(ctx)) }
    }
    if (domain === 'materials-history-import') {
      const access = await this.materialsWrite(ctx)
      if (!this.isMaterialManager(ctx, false)) forbidden()
      return { domain, value: await importHistoricalPurchases(args, access) }
    }
    if (domain === 'materials-purchase') {
      const access = await this.materialsWrite(ctx)
      return {
        domain,
        value: await materialsPurchase(args, {
          ...access,
          auditClass: auditEventClass,
          canDelete: this.isMaterialManager(ctx, false),
          forbid: forbidden
        })
      }
    }
    if (domain === 'customer-work') return await this.customerWork(ctx, domain, args)
    if (domain === 'dashboard') return await this.dashboard(ctx, domain, args)
    if (domain === 'planner-board') return await this.plannerBoard(ctx, domain, args)
    if (domain === 'application-owner-approval') return await this.ownerApproval(ctx, domain, args)
    // Auraplex: blob gateways resolve protected attachment parents using a service account.
    if (domain === 'application-attachment') {
      if (ctx.contextData === undefined || !isSystem(ctx.contextData.account, ctx)) forbidden()
      // A page of pictures asks about all its files at once. A bad name has no answer and does not stop the others.
      if (!Array.isArray(args.files) || args.files.length === 0 || args.files.length > 500) forbidden()
      const files = args.files.filter((file: unknown) => typeof file === 'string' && file !== '')
      if (files.length === 0) return { domain, value: {} }
      const hierarchy = this.context.hierarchy
      const attachments = attachmentClass as Ref<Class<Doc & { attachedTo: Ref<Doc>, file: string }>>
      const cards = cardBaseClass as Ref<Class<Doc>>
      if (
        !hierarchy.hasClass(attachments) ||
        !hierarchy.hasClass(cards) ||
        !hierarchy.hasClass(applicationProcessClass)
      ) {
        return { domain, value: {} }
      }
      const found = (await this.next?.findAll(ctx, attachments, { file: { $in: files as string[] } })) ?? []
      if (found.length === 0) return { domain, value: {} }
      const parents = [...new Set(found.map((it) => it.attachedTo))]
      const forms = applicationFormTypes(hierarchy, (await this.next?.findAll(ctx, applicationProcessClass, {})) ?? [])
      const matches = await this.next?.findAll(ctx, cards, { _id: { $in: parents } })
      const cardIds = new Set(
        (matches ?? [])
          .filter((card) => forms.some((type) => hierarchy.isDerived(card._class, type)))
          .map((card) => card._id)
      )
      const value: Record<string, string[]> = {}
      for (const it of found) {
        if (!cardIds.has(it.attachedTo)) continue
        const ids = (value[it.file] ??= [])
        if (!ids.includes(it.attachedTo)) ids.push(it.attachedTo)
      }
      return { domain, value }
    }
    // Auraplex: direct WhatsApp attachment sending must obey the same module policy as queued sends.
    if (domain === 'whatsapp-media') {
      if (ctx.contextData === undefined) forbidden()
      const access = await this.moduleAccess(ctx)
      return {
        domain,
        value:
          access === undefined ||
          ((args.read === true ? access('whatsapp') !== 'none' : access('whatsapp') === 'edit') &&
            (args.checkCard !== true || access('prospects') === 'edit'))
      }
    }
    if (domain !== 'communication' || ctx.contextData === undefined) {
      return await this.provideDomainRequest(ctx, domain, args)
    }
    const filteringBroadcast = Array.isArray(args.filterApplicationBroadcast)
    const account = ctx.contextData.account
    const hidden = await this.hiddenApplications(ctx)
    const blocked = (value: unknown): boolean => {
      if (Array.isArray(value)) return value.some(blocked)
      if (value == null || typeof value !== 'object') return false
      const record = value as Record<string, unknown>
      const ids = Array.isArray(record.cardId) ? record.cardId : [record.cardId]
      return (
        ids.some((id) => typeof id === 'string' && hidden.has(id)) ||
        ['card', 'message', 'notification', 'context', 'peer', 'thread'].some((key) => blocked(record[key]))
      )
    }
    if (filteringBroadcast) {
      return { domain, value: args.filterApplicationBroadcast.filter((event: unknown) => !blocked(event)) }
    }
    if (hidden.size === 0) return await this.provideDomainRequest(ctx, domain, args)
    if (args.event !== undefined) {
      if (blocked(args.event)) forbidden()
      const contextId = args.event.contextId
      if (typeof contextId === 'string') {
        const contexts = await this.provideDomainRequest(ctx, domain, {
          findNotificationContexts: { params: { id: contextId, account: account.uuid } }
        })
        if (blocked(contexts.value)) forbidden()
      }
    }
    if (blocked(args.subscribeCard)) return { domain, value: undefined }
    if (Object.entries(args).some(([key, command]) => key.startsWith('find') && blocked(command?.params))) {
      return { domain, value: [] }
    }
    const result = await this.provideDomainRequest(ctx, domain, args)
    if (!Array.isArray(result.value)) return result
    const visible = result.value.filter((row: unknown) => !blocked(row))
    if ('total' in result.value) Object.assign(visible, { total: visible.length })
    return { ...result, value: visible }
  }

  private async customerWork (
    ctx: MeasureContext<SessionData>,
    domain: OperationDomain,
    args: DomainParams
  ): Promise<DomainResult> {
    const actor = ctx.contextData?.account
    if (actor === undefined || ![AccountRole.Owner, AccountRole.Maintainer, AccountRole.User].includes(actor.role)) {
      forbidden()
    }
    const owner = actor.role === AccountRole.Owner
    const access = await this.moduleAccess(ctx)
    const find = async (id: string, query: Record<string, unknown> = {}): Promise<Doc[]> => {
      const cls = id as Ref<Class<Doc>>
      return this.context.hierarchy.hasClass(cls) ? ((await this.next?.findAll(ctx, cls, query)) ?? []) : []
    }
    type WorkRecord = Doc & {
      kind: string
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
    const work = 'departments:class:CustomerWork' as Ref<Class<WorkRecord>>
    const use = (alias: string, write = false): boolean =>
      access === undefined || (write ? access(alias) === 'edit' : access(alias) !== 'none')
    const factory = new TxFactory(actor.primarySocialId)
    const createComment = (doc: Doc, body: string): TxCUD<Doc> | undefined => {
      const cls = 'chunter:class:ChatMessage' as Ref<Class<AttachedDoc>>
      if (!this.context.hierarchy.hasClass(cls)) return undefined
      return factory.createTxCollectionCUD(
        doc._class,
        doc._id,
        doc.space,
        'comments',
        factory.createTxCreateDoc(cls, doc.space, {
          message: JSON.stringify({
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: body }] }]
          })
        } as any)
      )
    }
    if (args.op === 'queue' || args.op === 'claim') {
      await this.load(ctx)
      const teams = this.departments
        .filter((team) => !team.archived)
        .map((team) => ({
          members: new Set(departmentRoles.flatMap((role) => team.members[role])),
          managers: [...team.members.admin, ...team.members.supervisor],
          prospects: Array.isArray(team.modules) && team.modules.includes('prospects')
        }))
      const relevant = teams.filter((team) => team.managers.includes(actor.uuid))
      if (!owner && relevant.length === 0) return { domain, value: { rows: [], people: [], visible: false } }
      const employees = (await find('contact:mixin:Employee', { active: true })) as Array<
      Doc & { personUuid?: string, name: string }
      >
      const active = new Set(
        employees.flatMap((person) => (person.personUuid === undefined ? [] : [person.personUuid]))
      )
      const people = employees.filter(
        (person) =>
          person.personUuid !== undefined &&
          (owner || relevant.some((team) => team.members.has(person.personUuid as string)))
      )
      const rows = await unownedReplies({
        find,
        actor: actor.uuid,
        owner,
        teams,
        employees: active,
        mail: use('prospects'),
        whatsapp: use('whatsapp')
      })
      if (args.op === 'queue') {
        return {
          domain,
          value: {
            visible: true,
            rows: rows.slice(0, 100),
            people: people.map((person) => ({ id: person.personUuid, name: person.name }))
          }
        }
      }
      const row = rows.find(({ customer }) => customer === args.customer)
      const chosen = typeof args.assignee === 'string' ? args.assignee : actor.uuid
      const employee = people.find((person) => person.personUuid === chosen)
      if (row === undefined || employee === undefined || !use(row.source === 'mail' ? 'prospects' : 'whatsapp', true)) {
        forbidden()
      }
      const customer = (
        await find(row.source === 'mail' ? 'prospects:class:Prospect' : 'contact:class:Contact', { _id: row.customer })
      )[0]
      if (customer === undefined) forbidden()
      const id = ('customer-work:assignment:' + customer._id) as Ref<WorkRecord>
      const existing = (await this.next?.findAll(ctx, work, { _id: id }, { limit: 1 }))?.[0]
      if (
        existing?.assignee !== undefined &&
        active.has(existing.assignee) &&
        teams.some((team) => team.members.has(existing.assignee as string))
      ) {
        forbidden()
      }
      const now = Date.now()
      const txes: TxCUD<Doc>[] = [
        existing === undefined
          ? factory.createTxCreateDoc(
            work,
            core.space.Workspace,
            {
              kind: 'assignment',
              customer: row.customer,
              assignee: chosen,
              actor: actor.uuid,
              title: row.name,
              time: now
            },
            id
          )
          : factory.createTxUpdateDoc(work, existing.space, existing._id, {
            assignee: chosen,
            time: now,
            actor: actor.uuid
          })
      ]
      if (row.source === 'mail') {
        txes.push(factory.createTxUpdateDoc(customer._class, customer.space, customer._id, { owner: chosen } as any))
      }
      const todo = 'time:class:ToDo' as Ref<Class<AttachedDoc>>
      txes.push(
        factory.createTxCollectionCUD(
          customer._class,
          customer._id,
          customer.space,
          'replyFollowUps',
          factory.createTxCreateDoc(
            todo,
            'time:space:ToDos' as Ref<Space>,
            {
              user: employee._id,
              title: '回复客户 / Reply to ' + row.name,
              description: '',
              dueDate: replyDue(now),
              doneOn: null,
              workslots: 0,
              priority: 3,
              visibility: 'private',
              rank: '0|hzzzzz:'
            } as any
          )
        )
      )
      const comment = createComment(
        customer,
        '客户回复由 ' + employee.name + ' 认领 / Customer reply assigned to ' + employee.name
      )
      if (comment !== undefined) txes.push(comment)
      const batch = factory.createTxApplyIf(
        core.space.Workspace,
        id,
        [
          { _class: customer._class, query: { _id: customer._id, modifiedOn: customer.modifiedOn } },
          ...(existing === undefined ? [] : [{ _class: work, query: { _id: id, modifiedOn: existing.modifiedOn } }])
        ],
        existing === undefined ? [{ _class: work, query: { _id: id } }] : [],
        txes,
        'customer-reply-claim'
      )
      return { domain, value: await this.provideTx(ctx, [batch]) }
    }

    if (args.op === 'callList' || args.op === 'queueAccess' || args.op === 'history') {
      await this.load(ctx)
    }
    const teams = (): Array<{ id: Ref<Doc>, leads: string[], members: string[] }> =>
      this.departments
        .filter((team) => !team.archived)
        .map((team) => ({
          id: team._id,
          leads: [...team.members.admin, ...team.members.supervisor],
          members: departmentRoles.flatMap((role) => team.members[role])
        }))
    if (args.op === 'queueAccess') {
      return { domain, value: owner || teams().some((team) => team.leads.includes(actor.uuid)) }
    }
    const todo = 'time:class:ToDo' as Ref<Class<AttachedDoc & { doneOn?: number | null }>>
    const channelClass = 'contact:class:Channel' as Ref<Class<AttachedDoc>>
    type CallTask = AttachedDoc & { doneOn?: number | null }
    const callTaskId = (type: 'reminder' | 'callback', id: string): Ref<CallTask> =>
      ('wa-call-' + type + ':' + id) as Ref<CallTask>
    const employeeClass = 'contact:mixin:Employee' as Ref<Class<Doc & { personUuid?: string, name: string }>>
    const createCallTask = (
      incoming: IncomingWhatsappCall,
      employee: Ref<Doc>,
      type: 'reminder' | 'callback',
      dueDate: number
    ): TxCUD<Doc> => {
      const title =
        type === 'reminder' ? '确认 WhatsApp 来电 / Confirm WhatsApp call' : 'WhatsApp 回电 / Return WhatsApp call'
      return factory.createTxCollectionCUD(
        channelClass,
        incoming.attachedTo as Ref<AttachedDoc>,
        incoming.space,
        'callFollowUps',
        factory.createTxCreateDoc(
          todo,
          'time:space:ToDos' as Ref<Space>,
          {
            user: employee,
            title: title + ' · ' + incoming.phone,
            description: '',
            dueDate,
            doneOn: null,
            workslots: 0,
            priority: 3,
            visibility: 'private',
            rank: '0|hzzzzz:'
          } as any,
          callTaskId(type, incoming._id)
        )
      )
    }
    if (args.op === 'callConfirm' || args.op === 'callReminders') {
      if (!use('whatsapp', true)) forbidden()
      const employee = (
        await this.next?.findAll(ctx, employeeClass, { personUuid: actor.uuid, active: true } as any, { limit: 1 })
      )?.[0]
      if (employee === undefined) return { domain, value: [] }
      const now = Date.now()
      const confirming = args.op === 'callConfirm'
      if (
        confirming &&
        (typeof args.call !== 'string' ||
          !['connected', 'missed'].includes(args.outcome) ||
          typeof args.note !== 'string' ||
          args.note.length > 2000 ||
          (args.next !== undefined &&
            (typeof args.next !== 'number' || !Number.isSafeInteger(args.next) || args.next <= 0)))
      ) {
        forbidden()
      }
      const query: DocumentQuery<IncomingWhatsappCall> = {
        ...incomingCallQuery,
        owner: actor.uuid,
        ...(confirming ? { _id: args.call as Ref<IncomingWhatsappCall> } : { sendOn: { $lte: now - 86_400_000 } })
      }
      const incoming =
        (await this.next?.findAll(ctx, whatsappMessage, query, {
          sort: { sendOn: -1 },
          ...(confirming ? { limit: 1 } : {})
        })) ?? []
      if (confirming && incoming.length !== 1) forbidden()
      const due = confirming ? incoming : incoming.filter((call) => replyDue(call.sendOn, 1) < now)
      if (due.length === 0) return { domain, value: [] }
      const confirmations =
        (await this.next?.findAll(ctx, work, {
          _id: { $in: due.map((call) => callConfirmationId<WorkRecord>(call._id)) }
        })) ?? []
      const reminders =
        (await this.next?.findAll(ctx, todo, { _id: { $in: due.map((call) => callTaskId('reminder', call._id)) } })) ??
        []
      const confirmed = new Set(confirmations.map(({ _id }) => _id))
      const byId = new Map(reminders.map((reminder) => [reminder._id, reminder]))
      const txes: Tx[] = []
      for (const call of due) {
        const id = callConfirmationId<WorkRecord>(call._id)
        const reminderId = callTaskId('reminder', call._id)
        const reminder = byId.get(reminderId)
        if (confirmed.has(id)) {
          if (confirming) forbidden()
          continue
        }
        if (!confirming) {
          if (reminder !== undefined) continue
          txes.push(
            factory.createTxApplyIf(
              core.space.Workspace,
              id,
              [],
              [
                { _class: work, query: { _id: id } },
                { _class: todo, query: { _id: reminderId } }
              ],
              [createCallTask(call, employee._id, 'reminder', replyDue(call.sendOn, 1))],
              'whatsapp-call-reminder'
            )
          )
          if (txes.length === 50) break
          continue
        }
        const changes: TxCUD<Doc>[] = [
          factory.createTxCreateDoc(
            work,
            core.space.Workspace,
            {
              kind: 'incoming-call',
              customer: call.attachedTo,
              actor: actor.uuid,
              title: call.phone,
              time: call.sendOn,
              outcome: args.outcome,
              note: args.note.trim(),
              next: args.next
            },
            id
          )
        ]
        if (args.outcome === 'missed') changes.push(createCallTask(call, employee._id, 'callback', replyDue(now, 1)))
        if (reminder?.doneOn === null) {
          changes.push(factory.createTxUpdateDoc(todo, reminder.space, reminder._id, { doneOn: now }))
        }
        txes.push(
          factory.createTxApplyIf(
            core.space.Workspace,
            id,
            [],
            [{ _class: work, query: { _id: id } }],
            changes,
            'whatsapp-call-confirm'
          )
        )
      }
      return { domain, value: txes.length === 0 ? [] : await this.provideTx(ctx, txes) }
    }
    if (args.op === 'callList') {
      if (!use('whatsapp')) forbidden()
      const { people } = dashboardScope(actor.uuid, owner, teams())
      const selected = typeof args.person === 'string' && args.person !== '' ? args.person : undefined
      if (selected !== undefined && people !== undefined && !people.has(selected)) forbidden()
      const employees = (await find('contact:mixin:Employee', { active: true })) as Array<
      Doc & { personUuid?: string, name: string }
      >
      const scope =
        selected !== undefined
          ? { owner: selected }
          : people === undefined
            ? {}
            : { owner: { $in: Array.from(people) } }
      const incoming =
        (await this.next?.findAll(
          ctx,
          whatsappMessage,
          { ...incomingCallQuery, ...scope },
          { sort: { sendOn: -1 }, limit: 200 }
        )) ?? []
      const confirmed =
        (await this.next?.findAll(ctx, work, {
          _id: { $in: incoming.map((call) => callConfirmationId<WorkRecord>(call._id)) }
        })) ?? []
      const byMessage = new Map(confirmed.map((row) => [row._id, row]))
      const rows =
        (await this.next?.findAll(
          ctx,
          work,
          {
            kind: 'call',
            ...((selected ?? '') === ''
              ? people === undefined
                ? {}
                : { actor: { $in: Array.from(people) } }
              : { actor: selected })
          },
          { sort: { time: -1 }, limit: 200 }
        )) ?? []
      const combined = [
        ...rows,
        ...incoming.map((call) => {
          const confirmed = byMessage.get(callConfirmationId<WorkRecord>(call._id))
          return {
            _id: call._id,
            actor: call.owner,
            title: call.phone,
            time: call.sendOn,
            outcome: confirmed?.outcome ?? 'pending',
            note: confirmed?.note,
            incoming: true,
            canConfirm: confirmed === undefined && call.owner === actor.uuid && use('whatsapp', true)
          }
        })
      ]
        .sort((a, b) => (b.time ?? 0) - (a.time ?? 0))
        .slice(0, 200)
      return {
        domain,
        value: {
          rows: combined,
          people: employees
            .filter(({ personUuid }) => personUuid !== undefined && (people === undefined || people.has(personUuid)))
            .map(({ personUuid, name }) => ({ id: personUuid, name }))
        }
      }
    }

    const contacts = 'contact:class:Contact' as Ref<Class<Doc>>
    if (args.op === 'tagList') {
      if (!use('whatsapp')) forbidden()
      const rows = (await this.next?.findAll(ctx, work, { kind: 'tags' })) ?? []
      const visible = new Set(
        (await this.findAll(ctx, contacts, { _id: { $in: rows.map((row) => row.customer as Ref<Doc>) } })).map(
          (doc) => doc._id
        )
      )
      return {
        domain,
        value: rows
          .filter((row) => visible.has(row.customer as Ref<Doc>))
          .map((row) => ({ customer: row.customer, labels: row.labels ?? [] }))
      }
    }
    if (typeof args.customer !== 'string') forbidden()
    const isProspect = args.prospect === true
    const cls = isProspect ? ('prospects:class:Prospect' as Ref<Class<Doc>>) : contacts
    const write = args.op !== 'history'
    if (!use(isProspect ? 'prospects' : 'whatsapp', write)) forbidden()
    const [doc] = await this.findAll(ctx, cls, { _id: args.customer as Ref<Doc> }, { limit: 1 })
    if (doc === undefined) forbidden()
    if (args.op === 'history') {
      const rows =
        (await this.next?.findAll(ctx, work, { customer: doc._id, kind: { $in: ['call', 'tags', 'assignment'] } })) ??
        []
      const { people } = dashboardScope(actor.uuid, owner, teams())
      return {
        domain,
        value: {
          labels: rows.find((row) => row.kind === 'tags')?.labels ?? [],
          assignee: rows.find((row) => row.kind === 'assignment')?.assignee,
          calls: rows
            .filter((row) => row.kind === 'call' && (people === undefined || people.has(row.actor ?? '')))
            .sort((a, b) => (b.time ?? 0) - (a.time ?? 0))
            .slice(0, 25)
        }
      }
    }
    if (args.op === 'tags') {
      if (
        !Array.isArray(args.labels) ||
        args.labels.length > 12 ||
        args.labels.some(
          (label: unknown) => typeof label !== 'string' || label.length > 48 || label.trim().length === 0
        )
      ) {
        forbidden()
      }
      const labels = [...new Set<string>(args.labels as string[])].map((label) => label.trim())
      const id = ('customer-work:tags:' + doc._id) as Ref<WorkRecord>
      const old = (await this.next?.findAll(ctx, work, { _id: id }, { limit: 1 }))?.[0]
      const tx =
        old === undefined
          ? factory.createTxCreateDoc(work, core.space.Workspace, { kind: 'tags', customer: doc._id, labels }, id)
          : factory.createTxUpdateDoc(work, old.space, old._id, { labels })
      const batch = factory.createTxApplyIf(
        core.space.Workspace,
        id,
        old === undefined ? [] : [{ _class: work, query: { _id: id, modifiedOn: old.modifiedOn } }],
        old === undefined ? [{ _class: work, query: { _id: id } }] : [],
        [tx],
        'customer-tags'
      )
      return { domain, value: await this.provideTx(ctx, [batch]) }
    }
    if (
      args.op !== 'call' ||
      !['connected', 'missed', 'voicemail', 'wrong'].includes(args.outcome) ||
      typeof args.note !== 'string' ||
      args.note.length > 2000 ||
      (args.next !== undefined && (typeof args.next !== 'number' || !Number.isSafeInteger(args.next) || args.next <= 0))
    ) {
      forbidden()
    }
    const now = Date.now()
    const title = (doc as Doc & { name?: string }).name
    const txes: TxCUD<Doc>[] = [
      factory.createTxCreateDoc(work, core.space.Workspace, {
        kind: 'call',
        customer: doc._id,
        title,
        actor: actor.uuid,
        outcome: args.outcome,
        note: args.note.trim(),
        next: args.next,
        time: now
      })
    ]
    const outcomes: Record<string, string> = {
      connected: '接通 / Connected',
      missed: '没接 / Missed',
      voicemail: '留言 / Voicemail',
      wrong: '号码错 / Wrong number'
    }
    const note =
      '通话记录 / Call: ' + outcomes[args.outcome] + (args.note.trim() !== '' ? ' · ' + args.note.trim() : '')
    const comment = createComment(doc, note)
    if (comment !== undefined) txes.push(comment)
    return { domain, value: await this.provideTx(ctx, txes) }
  }

  private async dashboard (
    ctx: MeasureContext<SessionData>,
    domain: OperationDomain,
    args: DomainParams
  ): Promise<DomainResult> {
    const actor = ctx.contextData?.account
    if (actor === undefined || ![AccountRole.Owner, AccountRole.Maintainer, AccountRole.User].includes(actor.role)) {
      forbidden()
    }
    const owner = actor.role === AccountRole.Owner
    await this.load(ctx)
    const teams = this.departments
      .filter((row) => !row.archived)
      .map((row) => ({
        id: row._id,
        name: row.name ?? row._id,
        createdOn: row.createdOn,
        leads: [...row.members.admin, ...row.members.supervisor],
        members: [...new Set(departmentRoles.flatMap((role) => row.members[role]))]
      }))
    const access = await this.moduleAccess(ctx)
    const prices = (await this.priceLevel(ctx)) !== 'none'
    const allowed = dashboardCards
      .filter(
        ([id, module]) =>
          (id !== 'orderPaid' || prices) &&
          (access === undefined || access(module) !== 'none') &&
          (id !== 'inboxUnowned' || owner || teams.some((team) => team.leads.includes(actor.uuid)))
      )
      .map(([id]) => id)
    type LayoutRecord = Doc & { tiles: DashboardTile[] }
    const layouts = 'departments:class:DashboardLayout' as Ref<Class<LayoutRecord>>
    const scope = dashboardScope(actor.uuid, owner, teams)
    const personalId = ('dashboard:person:' + actor.uuid) as Ref<LayoutRecord>
    const defaultId = (department: string): Ref<LayoutRecord> =>
      ('dashboard:default:' + department) as Ref<LayoutRecord>
    const builtIn = [...dashboardCards.slice(0, 8).map(([id]) => id), 'orderUrgent'] as DashboardCardId[]
    const readLayout = async (id: Ref<LayoutRecord>): Promise<DashboardTile[] | undefined> => {
      return (await this.next?.findAll(ctx, layouts, { _id: id }, { limit: 1 }))?.[0]?.tiles
    }
    const defaultTile = (id: DashboardCardId): DashboardTile => ({ id, size: 'small' })
    const filter = (tiles: DashboardTile[]): DashboardTile[] => tiles.filter(({ id }) => allowed.includes(id))
    if (args.op === 'save' || args.op === 'setDefault') {
      const forDept = args.op === 'setDefault'
      if (
        forDept &&
        (!owner || (!teams.some((team) => team.id === args.department) && args.department !== 'company'))
      ) {
        forbidden()
      }
      const tiles = dashboardLayout(args.tiles, allowed)
      if (tiles === undefined) forbidden()
      const id = forDept ? defaultId(args.department) : personalId
      const factory = new TxFactory(actor.primarySocialId)
      const before = (await this.next?.findAll(ctx, layouts, { _id: id }, { limit: 1 }))?.[0]
      const where = { _class: layouts, query: { _id: id } }
      const change =
        before === undefined
          ? factory.createTxCreateDoc(layouts, core.space.Workspace, { tiles }, id)
          : factory.createTxUpdateDoc(layouts, before.space, before._id, { tiles })
      const batch = factory.createTxApplyIf(
        core.space.Workspace,
        id,
        before === undefined ? [] : [{ _class: layouts, query: { _id: id, modifiedOn: before.modifiedOn } }],
        before === undefined ? [where] : [],
        [change],
        'dashboard-layout'
      )
      return { domain, value: await this.provideTx(ctx, [batch]) }
    }

    const defaultLayout = (await readLayout(defaultId(scope.primary ?? 'company'))) ?? builtIn.map(defaultTile)
    if (args.op === 'defaults') {
      if (!owner || (args.department !== 'company' && !teams.some((team) => team.id === args.department))) forbidden()
      return {
        domain,
        value: { tiles: filter((await readLayout(defaultId(args.department))) ?? builtIn.map(defaultTile)), allowed }
      }
    }
    const broad = dashboardScope(actor.uuid, owner, teams)
    const limited = dashboardScope(
      actor.uuid,
      owner,
      teams,
      typeof args.employee === 'string' && args.employee !== '' ? args.employee : undefined,
      typeof args.department === 'string' && args.department !== '' ? args.department : undefined
    )
    const persons = 'contact:mixin:Employee' as Ref<Class<Doc & { name: string, personUuid?: string }>>
    const people =
      (await this.next?.findAll(
        ctx,
        persons,
        {
          ...(broad.people === undefined ? {} : { personUuid: { $in: [...broad.people] } })
        },
        { projection: { name: 1, personUuid: 1 } }
      )) ?? []
    const names = new Map(
      people.flatMap((record) => (record.personUuid === undefined ? [] : [[record.personUuid, record.name] as const]))
    )
    const byEmployee = new Map(
      people.flatMap((record) =>
        record.personUuid === undefined ? [] : [[record._id as string, record.personUuid] as const]
      )
    )
    const tiles = (await readLayout(personalId)) ?? defaultLayout
    if (args.op !== 'report' && args.op !== 'detail' && args.op !== 'list') forbidden()
    if (
      args.op === 'list' &&
      (!Object.prototype.hasOwnProperty.call(dashboardListDestinations, args.metric) || !allowed.includes(args.metric))
    ) {
      forbidden()
    }
    const start = args.from
    const end = args.to
    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end <= start ||
      end > Date.now() + 370 * 86400000
    ) {
      forbidden()
    }
    const selected = new Set<DashboardCardId>(
      args.op === 'report' ? allowed : allowed.filter((id) => id === args.metric)
    )
    // Only aggregate scoped records. The response does not include workspace-wide source records.
    const find = async (cls: string, query: Record<string, unknown> = {}, applications = false): Promise<Doc[]> => {
      const ref = cls as Ref<Class<Doc>>
      if (!this.context.hierarchy.hasClass(ref)) return []
      return applications ? await this.findAll(ctx, ref, query) : ((await this.next?.findAll(ctx, ref, query)) ?? [])
    }
    const rows = await dashboardData({
      find,
      allowed: selected,
      actor: actor.uuid,
      people: limited.people,
      byEmployee,
      now: Date.now(),
      earliest: Math.max(0, start - (end - start)),
      typeName: (cls) => {
        const label = this.context.hierarchy.hasClass(cls as Ref<Class<Doc>>)
          ? (this.context.hierarchy.getClass(cls as Ref<Class<Doc>>).label as string | undefined)
          : undefined
        return label?.startsWith('embedded:') === true ? label.replace(/^(embedded:)+/, '') : undefined
      }
    })
    if (args.op === 'list') {
      return {
        domain,
        value: Array.from(
          new Set(
            [...rows.values()]
              .flat()
              .filter((row) => row.at >= start && row.at < end)
              .map((row) => row.id)
          )
        )
      }
    }
    if (args.op === 'detail') {
      return {
        domain,
        value: [...rows.values()]
          .flat()
          .filter((row) => row.at >= start && row.at < end)
          .sort((a, b) => b.at - a.at)
          .slice(0, 200)
      }
    }
    return {
      domain,
      value: {
        allowed,
        tiles: filter(tiles),
        defaults: filter(defaultLayout),
        people: [...names].map(([id, name]) => ({ id, name })),
        departments: teams.filter((team) => scope.departments.has(team.id)).map(({ id, name }) => ({ id, name })),
        totals: Object.fromEntries(
          [...selected].map((id) => [id, dashboardTotal(id, rows.get(id) ?? [], start, end, names)])
        )
      }
    }
  }

  private async plannerBoard (
    ctx: MeasureContext<SessionData>,
    domain: OperationDomain,
    args: DomainParams
  ): Promise<DomainResult> {
    const actor = ctx.contextData?.account
    if (actor === undefined || ![AccountRole.Owner, AccountRole.Maintainer, AccountRole.User].includes(actor.role)) {
      forbidden()
    }
    const owner = actor.role === AccountRole.Owner
    await this.load(ctx)
    const users = new Set([actor.uuid])
    for (const department of this.departments) {
      if (department.archived || !department.members.admin.includes(actor.uuid)) continue
      for (const role of departmentRoles) {
        for (const user of department.members[role]) users.add(user as typeof actor.uuid)
      }
    }
    const personClass = 'contact:mixin:Employee' as Ref<
    Class<Doc & { personUuid: string, name: string, active: boolean }>
    >
    const people =
      (await this.next?.findAll(ctx, personClass, {
        active: true,
        ...(owner ? {} : { personUuid: { $in: [...users] } })
      })) ?? []
    const mine = people.find((person) => person.personUuid === actor.uuid)?._id
    type BoardTodo = AttachedDoc & {
      title: string
      dueDate?: number
      priority?: number
      user: Ref<Doc>
      doneOn: number | null
      auraplexStatus?: string
      auraplexBlockedReason?: string
    }
    const todoClass = 'time:class:ToDo' as Ref<Class<BoardTodo>>
    if (args.op === 'list') {
      const todos =
        people.length === 0
          ? []
          : await this.next?.findAll(
            ctx,
            todoClass,
            {
              user: { $in: people.map((person) => person._id) }
            },
            {
              projection: {
                title: 1,
                user: 1,
                doneOn: 1,
                dueDate: 1,
                priority: 1,
                auraplexStatus: 1,
                auraplexBlockedReason: 1,
                attachedTo: 1,
                attachedToClass: 1
              }
            }
          )
      return { domain, value: { todos: todos ?? [], people, mine } }
    }
    const statuses = ['backlog', 'todo', 'inProgress', 'blocked', 'done', 'cancelled']
    const reprioritize = args.op === 'priority'
    if (
      typeof args.id !== 'string' ||
      (reprioritize
        ? ![0, 1, 2, 4].includes(args.priority)
        : args.op !== 'move' ||
          !statuses.includes(args.status) ||
          (args.reason !== undefined && (typeof args.reason !== 'string' || args.reason.length > 500)))
    ) {
      forbidden()
    }
    const todo = (await this.next?.findAll(ctx, todoClass, { _id: args.id as Ref<BoardTodo> }, { limit: 1 }))?.[0]
    if (todo === undefined || (!owner && todo.user !== mine)) forbidden()
    const processTodo = 'process:class:ProcessToDo' as Ref<Class<Doc>>
    const hierarchy = this.context.hierarchy
    if (
      !reprioritize &&
      hierarchy.hasClass(processTodo) &&
      hierarchy.isDerived(todo._class, processTodo) &&
      (todo.doneOn != null || args.status === 'done' || args.status === 'cancelled')
    ) {
      forbidden()
    }
    const factory = new TxFactory(actor.primarySocialId)
    const batch = factory.createTxApplyIf(
      todo.space,
      todo._id,
      [{ _class: todoClass, query: { _id: todo._id, user: todo.user, modifiedOn: todo.modifiedOn } }],
      [],
      [
        factory.createTxUpdateDoc(
          todo._class,
          todo.space,
          todo._id,
          reprioritize
            ? { priority: args.priority }
            : {
                auraplexStatus: args.status,
                auraplexBlockedReason: args.status === 'blocked' ? (args.reason ?? '').trim() : '',
                doneOn: args.status === 'done' ? (todo.doneOn ?? Date.now()) : null
              }
        )
      ],
      'planner-board'
    )
    return { domain, value: await this.provideTx(ctx, [batch]) }
  }

  private async ownerApproval (
    ctx: MeasureContext<SessionData>,
    domain: OperationDomain,
    args: DomainParams
  ): Promise<DomainResult> {
    const actor = ctx.contextData?.account
    if (
      actor?.role !== AccountRole.Owner ||
      typeof args.id !== 'string' ||
      typeof args.approve !== 'boolean' ||
      (!args.approve && (typeof args.reason !== 'string' || args.reason.trim() === '' || args.reason.length > 4000))
    ) {
      forbidden()
    }
    type PersonRecord = Doc & { name: string, personUuid: string }
    type PendingRequest = Doc & {
      card: Ref<Doc>
      execution: Ref<Doc>
      group: string
      user: Ref<PersonRecord>
      doneOn: number | null
    }
    const requests = approveRequestClass as Ref<Class<PendingRequest>>
    const request = (
      await this.next?.findAll(ctx, requests, { _id: args.id as Ref<PendingRequest>, doneOn: null }, { limit: 1 })
    )?.[0]
    if (request === undefined || typeof request.group !== 'string' || request.group === '') forbidden()
    const execution = (
      await this.next?.findAll(
        ctx,
        executionClass as Ref<Class<Doc>>,
        {
          _id: request.execution,
          card: request.card,
          status: 'active'
        } as any,
        { limit: 1 }
      )
    )?.[0]
    const card = await this.findOne(ctx, cardBaseClass as Ref<Class<Doc>>, request.card)
    const people = 'contact:class:Person' as Ref<Class<PersonRecord>>
    const employee = (await this.next?.findAll(ctx, people, { personUuid: actor.uuid }, { limit: 1 }))?.[0]
    if (execution === undefined || card === undefined || employee === undefined) forbidden()
    const siblings =
      (await this.next?.findAll(ctx, requests, {
        group: request.group,
        execution: request.execution,
        card: request.card,
        doneOn: null
      })) ?? []
    const former =
      (await this.next?.findAll(ctx, people, { _id: { $in: [...new Set(siblings.map((row) => row.user))] } })) ?? []
    const factory = new TxFactory(actor.primarySocialId)
    const txes: TxCUD<Doc>[] = siblings
      .filter((row) => row._id !== request._id)
      .map((row) => factory.createTxRemoveDoc(row._class, row.space, row._id))
    const names = former.map((person) => person.name).join('、')
    const message = `超级管理员 ${employee.name} 代为处理（原审批人：${names}） / ${employee.name} handled this as workspace owner (original approvers: ${names}).`
    if (this.context.hierarchy.hasClass('chunter:class:ChatMessage' as Ref<Class<Doc>>)) {
      txes.push(
        factory.createTxCreateDoc('chunter:class:ChatMessage' as Ref<Class<Doc>>, card.space, {
          attachedTo: card._id,
          attachedToClass: card._class,
          collection: 'comments',
          message: JSON.stringify({
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: message }] }]
          })
        } as any)
      )
    }
    txes.push(
      factory.createTxUpdateDoc(request._class, request.space, request._id, {
        user: employee._id,
        approved: args.approve,
        reason: args.approve ? undefined : args.reason.trim(),
        doneOn: Date.now(),
        ownerTakeover: true
      } as any)
    )
    const batch = factory.createTxApplyIf(
      request.space,
      'approval-group:' + request.group,
      [
        { _class: requests, query: { _id: request._id, doneOn: null } },
        { _class: executionClass as Ref<Class<Doc>>, query: { _id: execution._id, status: 'active' } as any }
      ],
      [],
      txes,
      'owner-approval'
    )
    const result = await this.provideTx(ctx, [batch])
    this.invalidateApplicationIds(txes)
    return { domain, value: result }
  }

  /** Super admins and company admins see order prices, others only when a department or a personal grant opens them. */
  private async priceLevel (ctx: MeasureContext<SessionData>): Promise<'none' | 'view' | 'edit'> {
    const account = ctx.contextData.account
    if (isOwner(account, ctx) || account.role === AccountRole.Maintainer) return 'edit'
    if ((await this.moduleAccess(ctx))?.('orders') === 'none') return 'none'
    return (await this.moduleAccess(ctx, true))?.(orderPriceModule) ?? 'none'
  }

  override async findAll<T extends Doc>(
    ctx: MeasureContext<SessionData>,
    _class: Ref<Class<T>>,
    query: DocumentQuery<T>,
    options?: FindOptions<T>
  ): Promise<FindResult<T>> {
    if (ctx.contextData === undefined || isSystem(ctx.contextData.account, ctx)) {
      return await this.provideFindAll(ctx, _class, query, options)
    }
    if (isOwner(ctx.contextData.account, ctx)) return await this.findWithoutPrices(ctx, _class, query, options)
    // Whoever has the key of the TV link sees the screen without signing in: only super admins read it.
    const settings = (_class as string) === tvSettingsClass
    const history = _class.startsWith('core:class:Tx')
    if ((settings || history) && asksForTvKey([query, options?.sort])) {
      return toFindResult([])
    }
    const result = await this.findWithoutPrices(ctx, _class, query, options)
    // Every read passes here, so only the ones that can bring the settings along are looked through.
    const linked =
      options?.associations !== undefined ||
      (options?.lookup !== undefined && JSON.stringify(options.lookup).includes(tvSettingsClass))
    if (!settings && !history && !linked) return result
    return toFindResult(
      result.map((it) => withoutTvKey(it, settings) as T),
      result.total,
      withoutTvKey(result.lookupMap, false) as typeof result.lookupMap
    )
  }

  private async findWithoutPrices<T extends Doc>(
    ctx: MeasureContext<SessionData>,
    _class: Ref<Class<T>>,
    query: DocumentQuery<T>,
    options?: FindOptions<T>
  ): Promise<FindResult<T>> {
    const history = _class.startsWith('core:class:Tx')
    if (
      !history &&
      _class !== orderClass &&
      _class !== orderActionClass &&
      options?.associations === undefined &&
      (options?.lookup === undefined || !JSON.stringify(options.lookup).includes('departments:'))
    ) {
      return await this.checkedFindAll(ctx, _class, query, options)
    }
    // Searching by a price would tell what it is.
    const asked = JSON.stringify([query, options?.sort, options?.lookup, options?.associations]) ?? ''
    if (asked.includes(orderPriceClass) || asked.includes(orderShareClass)) return toFindResult([])
    const keepAmounts = (await this.priceLevel(ctx)) !== 'none'
    if (!keepAmounts && asked.includes('paidAmount')) return toFindResult([])
    const result = await this.checkedFindAll(ctx, _class, query, options)
    const text = JSON.stringify([result, result.lookupMap])
    if (
      !text.includes(orderPriceClass) &&
      !text.includes(orderShareClass) &&
      (keepAmounts || !text.includes('"paidAmount"'))
    ) {
      return result
    }
    const visible = withoutPrices([...result], keepAmounts) as T[]
    return toFindResult(
      visible,
      result.total === -1 ? -1 : result.total - (result.length - visible.length),
      withoutPrices(result.lookupMap, keepAmounts) as typeof result.lookupMap
    )
  }

  private async checkedFindAll<T extends Doc>(
    ctx: MeasureContext<SessionData>,
    _class: Ref<Class<T>>,
    query: DocumentQuery<T>,
    options?: FindOptions<T>
  ): Promise<FindResult<T>> {
    // Internal loads (e.g. space security init) run without a user context.
    if (ctx.contextData === undefined || isSystem(ctx.contextData.account, ctx)) {
      return await this.provideFindAll(ctx, _class, query, options)
    }
    if (
      _class === problemClass ||
      isOrderSecret(_class) ||
      _class === quotationSettingsClass ||
      _class === 'departments:class:DashboardLayout' ||
      _class === 'departments:class:CustomerWork'
    ) {
      return toFindResult([])
    }
    const allowed = await this.moduleAccess(ctx)
    const canSeeAll = isOwner(ctx.contextData.account, ctx) || ctx.contextData.account.role === AccountRole.Maintainer
    const joins = options?.lookup !== undefined || options?.associations !== undefined
    const hidden =
      !canSeeAll && (joins || this.applicationReadClass(_class))
        ? await this.hiddenApplications(ctx)
        : new Set<string>()
    if (allowed === undefined && hidden.size === 0 && !joins) {
      return await this.provideFindAll(ctx, _class, query, options)
    }
    const canRead = (cls: Ref<Class<Doc>>): boolean => {
      if (cls === problemClass || isOrderSecret(cls) || cls === quotationSettingsClass) return false
      const alias = this.protectedModule(cls)
      return alias === undefined || allowed?.(alias) !== 'none'
    }
    if (!canRead(_class)) return toFindResult([])
    let deniedLookup = false
    const filterLookup = (entry: unknown): unknown => {
      if (typeof entry === 'string') {
        if (canRead(entry as Ref<Class<Doc>>)) return entry
        deniedLookup = true
        return undefined
      }
      if (Array.isArray(entry)) {
        const target = filterLookup(entry[0])
        if (target === undefined) return undefined
        return typeof entry[1] === 'string' ? [target, entry[1]] : [target, filterLookup(entry[1])]
      }
      if (entry == null || typeof entry !== 'object') return entry
      return Object.fromEntries(
        Object.entries(entry).flatMap(([key, value]) => {
          const safe = filterLookup(value)
          return safe === undefined ? [] : [[key, safe]]
        })
      )
    }
    const lookup = filterLookup(options?.lookup) as FindOptions<T>['lookup']
    // A filter or sort on a removed join must not expose matching rows or counts.
    if (
      (deniedLookup || (hidden.size > 0 && joins)) &&
      /\$(lookup|associations)\./.test(JSON.stringify([query, options?.sort]))
    ) {
      return toFindResult([])
    }
    const filterAssociations = (entries: AssociationQuery[] | undefined): AssociationQuery[] | undefined =>
      entries?.flatMap((entry): AssociationQuery[] => {
        const [id, direction, nested] = entry
        const association = this.context.modelDb.findObject(id)
        if (association === undefined || !canRead(direction === -1 ? association.classA : association.classB)) return []
        const safeNested = filterAssociations(nested)
        return [safeNested === undefined ? [id, direction] : [id, direction, safeNested]]
      })
    const associations = filterAssociations(options?.associations)
    // Filter before applying the client's limit so a count or empty first page cannot disclose hidden rows.
    const filterRoot = hidden.size > 0 && this.applicationReadClass(_class)
    const result = await this.provideFindAll(
      ctx,
      _class,
      query,
      options === undefined
        ? undefined
        : {
            ...options,
            lookup,
            associations,
            ...(filterRoot ? { limit: undefined, projection: undefined } : {})
          }
    )
    if (!filterRoot && lookup === undefined && options?.associations === undefined) return result

    const clean = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(clean).filter((item) => item !== undefined)
      if (value == null || typeof value !== 'object') return value
      if (referencesHiddenApplication(value, hidden)) return undefined
      const doc = value as WithLookup<Doc>
      if (typeof doc._class === 'string') {
        if (
          !canRead(doc._class) ||
          referencesHiddenApplication((doc as unknown as TxCreateDoc<Doc>).attributes, hidden) ||
          referencesHiddenApplication((doc as unknown as TxUpdateDoc<Doc>).operations, hidden)
        ) {
          return undefined
        }
        return {
          ...doc,
          ...(doc.$lookup === undefined ? {} : { $lookup: clean(doc.$lookup) }),
          ...(doc.$associations === undefined ? {} : { $associations: clean(doc.$associations) })
        }
      }
      return Object.fromEntries(
        Object.entries(value).flatMap(([key, item]) => {
          const safe = clean(item)
          return safe === undefined ? [] : [[key, safe]]
        })
      )
    }
    const safeLookupMap = clean(result.lookupMap) as typeof result.lookupMap
    const visible = result.map((doc) => clean(doc) as T).filter((doc) => doc !== undefined)
    if (!filterRoot) return toFindResult(visible, result.total, safeLookupMap)
    const page = options?.limit === undefined ? visible : visible.slice(0, options.limit)
    // Application reads keep the metadata used by the existing client even for projected requests.
    if (options?.projection !== undefined) {
      const inclusion = Object.values(options.projection).some((flag) => flag === 1)
      const keys = new Set(['_id', '_class', ...Object.keys(options.projection)])
      return toFindResult(
        page.map(
          (doc) =>
            Object.fromEntries(
              Object.entries(doc).filter(
                ([key]) => (!inclusion || keys.has(key)) && options.projection?.[key as keyof T] !== 0
              )
            ) as T
        ),
        visible.length,
        safeLookupMap
      )
    }
    return toFindResult(page, visible.length, safeLookupMap)
  }

  override async groupBy<T, P extends Doc>(
    ctx: MeasureContext<SessionData>,
    domain: Domain,
    field: string,
    query?: DocumentQuery<P>
  ): Promise<Map<T, number>> {
    if (
      (domain === problemDomain || domain === orderPriceDomain) &&
      ctx.contextData !== undefined &&
      !isSystem(ctx.contextData.account, ctx)
    ) {
      return new Map()
    }
    if (
      /(^|\.)key$/.test(field) &&
      ctx.contextData !== undefined &&
      !isSystem(ctx.contextData.account, ctx) &&
      !isOwner(ctx.contextData.account, ctx)
    ) {
      return new Map()
    }
    return await super.groupBy(ctx, domain, field, query)
  }

  override async searchFulltext (
    ctx: MeasureContext<SessionData>,
    query: SearchQuery,
    options: SearchOptions
  ): Promise<SearchResult> {
    // Auraplex: remove private application hits before sending search snippets to the browser.
    if (ctx.contextData === undefined || isSystem(ctx.contextData.account, ctx)) {
      return await super.searchFulltext(ctx, query, options)
    }
    const [allowed, hidden] = await Promise.all([this.moduleAccess(ctx), this.hiddenApplications(ctx)])
    if (allowed === undefined && hidden.size === 0) return await super.searchFulltext(ctx, query, options)
    const canRead = (cls: Ref<Class<Doc>>): boolean => {
      if (cls === problemClass || isOrderSecret(cls) || cls === quotationSettingsClass) return false
      const alias = this.protectedModule(cls)
      return alias === undefined || allowed?.(alias) !== 'none'
    }
    const classes = query.classes?.filter(canRead)
    if (classes?.length === 0 && query.classes?.length !== 0) return { docs: [], total: 0 }
    const result = await super.searchFulltext(ctx, { ...query, classes }, options)
    const docs = result.docs.filter(
      ({ doc, id }) =>
        !hidden.has(id) &&
        !referencesHiddenApplication(doc, hidden) &&
        canRead(doc._class) &&
        (doc.attachedToClass === undefined || canRead(doc.attachedToClass))
    )
    return { docs, total: docs.length }
  }

  private async checkModuleConfiguration (ctx: MeasureContext<SessionData>, tx: TxCUD<Doc>): Promise<void> {
    const account = ctx.contextData.account
    const owner = isOwner(account, ctx)
    if (tx.objectSpace !== core.space.Workspace) forbidden()
    const creating = tx._class === core.class.TxCreateDoc
    if (!creating && tx._class !== core.class.TxUpdateDoc) forbidden()
    const fields = (creating ? (tx as TxCreateDoc<Doc>).attributes : (tx as TxUpdateDoc<Doc>).operations) as Record<
    string,
    unknown
    >
    if (tx.objectClass === moduleSettings) {
      if (
        !owner ||
        tx.objectId !== settingsId ||
        Object.keys(fields).length === 0 ||
        Object.keys(fields).some((key) => key !== 'enabled' && key !== 'companyDefaults') ||
        ((creating || 'enabled' in fields) && typeof fields.enabled !== 'boolean')
      ) {
        forbidden()
      }
      if ('companyDefaults' in fields) {
        const defaults = fields.companyDefaults
        if (defaults === null || typeof defaults !== 'object' || Array.isArray(defaults)) forbidden()
        for (const [role, levels] of Object.entries(defaults)) {
          if (
            (role !== 'employee' && role !== 'supervisor' && role !== 'maintainer') ||
            levels === null ||
            typeof levels !== 'object' ||
            Array.isArray(levels) ||
            Object.entries(levels).some(
              ([alias, level]) => alias.trim() === '' || (level !== 'none' && level !== 'view' && level !== 'edit')
            )
          ) {
            forbidden()
          }
        }
      }
      return
    }
    const existing = creating ? undefined : await this.findOne(ctx, moduleGrant, tx.objectId)
    if (!creating && existing === undefined) forbidden()
    const before = existing as (Doc & DepartmentModuleException & { person: string }) | undefined
    const person = creating ? fields.person : before?.person
    if (
      typeof person !== 'string' ||
      tx.objectId !== grantId(person) ||
      Object.keys(fields).some((key) => key !== 'extra' && key !== 'blocked' && !(creating && key === 'person'))
    ) {
      forbidden()
    }
    const extra = fields.extra
    const blocked = fields.blocked
    if (
      extra === null ||
      typeof extra !== 'object' ||
      Array.isArray(extra) ||
      Object.entries(extra).some(([alias, level]) => alias.trim() === '' || (level !== 'view' && level !== 'edit')) ||
      !Array.isArray(blocked) ||
      blocked.some((alias) => typeof alias !== 'string' || alias.trim() === '')
    ) {
      forbidden()
    }
    if (
      !owner &&
      !canChangeDepartmentModuleException(
        account.uuid,
        person,
        this.moduleDefaults(),
        (await this.moduleAccess(ctx, true)) ?? (() => 'none'),
        before ?? { extra: {}, blocked: [] },
        { extra: extra as ModuleExtra, blocked }
      )
    ) {
      forbidden()
    }
  }

  private touchesDepartments (tx: Tx): boolean {
    if (tx._class === core.class.TxApplyIf) return (tx as TxApplyIf).txes.some((it) => this.touchesDepartments(it))
    return TxProcessor.isExtendsCUD(tx._class) && (tx as TxCUD<Doc>).objectClass === departmentClass
  }

  private invalidateModules (tx: Tx): void {
    if (tx._class === core.class.TxApplyIf) {
      for (const child of (tx as TxApplyIf).txes) this.invalidateModules(child)
      return
    }
    if (!TxProcessor.isExtendsCUD(tx._class)) return
    const cud = tx as TxCUD<Doc>
    if (cud.objectClass === moduleSettings) this.moduleConfiguration = undefined
    if (cud.objectClass === moduleGrant) this.grants.clear()
  }

  async tx (ctx: MeasureContext<SessionData>, txes: Tx[]): Promise<TxMiddlewareResult> {
    const account = ctx.contextData.account
    if (!isSystem(account, ctx)) {
      await this.load(ctx)
      for (const tx of txes) await this.check(ctx, tx)
      if (txes.some(hasTvKey)) {
        // The new key goes back to the super admin who made it and to nobody else.
        ctx.contextData.broadcast.targets ??= {}
        ctx.contextData.broadcast.targets.tvKey = async (tx) => (hasTvKey(tx) ? { target: [account.uuid] } : undefined)
      }
    }
    const result = await this.provideTx(ctx, txes)
    // Space ids are written back by the sync trigger as derived transactions.
    if ([...txes, ...ctx.contextData.broadcast.txes].some((tx) => this.touchesDepartments(tx))) this.dirty = true
    this.invalidateApplicationIds([...txes, ...ctx.contextData.broadcast.txes])
    for (const tx of [...txes, ...ctx.contextData.broadcast.txes]) this.invalidateModules(tx)
    return result
  }

  private async check (ctx: MeasureContext<SessionData>, tx: Tx, newDepartments?: Set<Ref<Doc>>): Promise<void> {
    if (tx._class === core.class.TxApplyIf) {
      const pending = new Set<Ref<Doc>>()
      const { txes: children, match, notMatch } = tx as TxApplyIf
      if (
        [...(match ?? []), ...(notMatch ?? [])].some(
          (entry) => entry._class === problemClass || isOrderSecret(entry._class)
        )
      ) {
        forbidden()
      }
      for (const it of children) {
        await this.check(ctx, it, pending)
        if (it._class === core.class.TxCreateDoc && (it as TxCreateDoc<Doc>).objectClass === departmentClass) {
          pending.add((it as TxCreateDoc<Doc>).objectId)
        }
      }
      if (ctx.contextData.account.role === AccountRole.Maintainer && pending.size !== 0) forbidden()
      return
    }
    if (!TxProcessor.isExtendsCUD(tx._class)) return
    const cud = tx as TxCUD<Doc>
    if (
      cud._class === core.class.TxMixin &&
      (cud as TxMixin<Doc, Doc>).mixin === 'departments:mixin:DepartmentAutoMembers'
    ) {
      forbidden()
    }
    if (cud.objectClass === problemClass || cud.attachedToClass === problemClass) forbidden()
    if (isOrderSecret(cud.objectClass) || isOrderSecret(cud.attachedToClass)) forbidden()
    if (workOrderClasses.includes(cud.objectClass)) forbidden()
    if (
      cud.objectClass === quotationSettingsClass ||
      cud.objectClass === quotationClass ||
      cud.objectClass === purchaseClass ||
      cud.attachedToClass === purchaseClass
    ) {
      forbidden()
    }
    const hierarchy = this.context.hierarchy
    const inMaterialsDomain =
      cud.objectClass === materialClass ||
      (typeof hierarchy.findDomain === 'function' &&
        hierarchy.hasClass(materialClass) &&
        hierarchy.findDomain(cud.objectClass) === hierarchy.findDomain(materialClass))
    if (inMaterialsDomain) {
      const payload =
        cud._class === core.class.TxCreateDoc
          ? (cud as TxCreateDoc<Doc>).attributes
          : cud._class === core.class.TxUpdateDoc
            ? (cud as TxUpdateDoc<Doc>).operations
            : cud._class === core.class.TxMixin
              ? (cud as TxMixin<Doc, Doc>).attributes
              : undefined
      if (payload !== undefined && touchesReferencePrices(payload)) forbidden()
      if (
        (hierarchy.hasClass(purchaseClass) && (await this.findOne(ctx, purchaseClass, cud.objectId)) !== undefined) ||
        (hierarchy.hasClass(quotationClass) && (await this.findOne(ctx, quotationClass, cud.objectId)) !== undefined)
      ) {
        forbidden()
      }
    }
    const isPhotoDomain =
      cud.objectClass === purchasePhotoClass ||
      (typeof hierarchy.findDomain === 'function' &&
        hierarchy.hasClass(purchasePhotoClass) &&
        hierarchy.findDomain(cud.objectClass) === hierarchy.findDomain(purchasePhotoClass))
    if (
      isPhotoDomain &&
      ((await this.findOne(ctx, purchasePhotoClass, cud.objectId)) as { attachedToClass?: unknown } | undefined)
        ?.attachedToClass === purchaseClass
    ) {
      forbidden()
    }
    if (cud._class === core.class.TxRemoveDoc) await this.checkMaterialRemoval(ctx, cud)
    await this.checkApplicationVisibility(ctx, cud)
    await this.checkApplications(ctx, cud)
    if (cud.objectClass === moduleSettings || cud.objectClass === moduleGrant) {
      await this.checkModuleConfiguration(ctx, cud)
      return
    }
    // People can record their own audit events without permission to read tracking.
    if (cud.objectClass === auditEventClass) {
      await this.checkAudit(ctx, cud)
      return
    }
    const alias =
      this.protectedModule(cud.objectClass) ??
      (cud.attachedToClass === undefined ? undefined : this.protectedModule(cud.attachedToClass))
    if (alias !== undefined) {
      const level = (await this.moduleAccess(ctx))?.(alias) ?? 'edit'
      if (
        level === 'none' ||
        (level === 'view' && cud.objectClass !== orderActionClass && cud.objectClass !== orderPhotoClass)
      ) {
        forbidden()
      }
    }
    // Automation rules: run records are written by the server only; rules by admins (see checkRule).
    if (cud.objectClass === ruleRunClass) forbidden()
    if (cud.objectClass === orderRuleClass) {
      await this.checkRule(ctx, cud)
      return
    }
    if (
      cud.objectClass === 'departments:class:DashboardLayout' ||
      cud.objectClass === 'departments:class:CustomerWork'
    ) {
      forbidden()
    }
    if (cud.objectClass === 'prospects:class:MailAutomation') forbidden()
    if (cud.objectClass === 'prospects:class:ProspectMail') {
      if (cud._class !== core.class.TxUpdateDoc) forbidden()
      const ops = (cud as TxUpdateDoc<Doc>).operations as Record<string, unknown>
      // Merging two cards moves the mail history onto the card that is kept (module editors only, checked above).
      if (
        Object.keys(ops).length === 1 &&
        typeof ops.attachedTo === 'string' &&
        (await this.findOne(ctx, 'prospects:class:Prospect' as Ref<Class<Doc>>, ops.attachedTo as Ref<Doc>)) !==
          undefined
      ) {
        return
      }
      const entry = (await this.findOne(ctx, cud.objectClass, cud.objectId)) as
        | (Doc & {
          direction?: string
          delivery?: string
        })
        | undefined
      if (
        Object.keys(ops).length !== 1 ||
        (ops.delivery !== 'sent' && ops.delivery !== 'failed') ||
        entry?.direction !== 'outgoing' ||
        (entry.delivery !== 'sending' && entry.delivery !== 'uncertain')
      ) {
        forbidden()
      }
    }
    if (cud.objectClass === 'prospects:class:Prospect') {
      const payload =
        cud._class === core.class.TxCreateDoc
          ? (cud as TxCreateDoc<Doc>).attributes
          : cud._class === core.class.TxUpdateDoc
            ? (cud as TxUpdateDoc<Doc>).operations
            : undefined
      const fields = Object.entries(payload ?? {}).flatMap(([key, value]) =>
        key.startsWith('$') && value !== null && typeof value === 'object' ? Object.keys(value) : [key]
      )
      if (fields.some((field) => field.split('.')[0] === 'followUp')) forbidden()
    }
    if (cud.objectClass === 'prospects:class:ProspectTemplate') {
      // The workspace upgrade creates the singleton. Editors may only replace its field definitions.
      if (
        cud.objectId !== 'prospects:template:Default' ||
        cud.objectSpace !== core.space.Workspace ||
        cud._class !== core.class.TxUpdateDoc
      ) {
        forbidden()
      }
      const operations = (cud as TxUpdateDoc<Doc>).operations as Record<string, unknown>
      const { fields, removedFields } = operations
      if (
        Object.keys(operations).some((key) => key !== 'fields' && key !== 'removedFields') ||
        !Array.isArray(fields) ||
        !['name', 'company'].every(
          (key) =>
            fields.filter((field) => field?.key === key).length === 1 &&
            fields.some((field) => field?.key === key && field.builtin === true && field.hidden === false)
        ) ||
        (removedFields !== undefined && !Array.isArray(removedFields))
      ) {
        forbidden()
      }
      return
    }
    if (cud.objectClass === trackingSettingsClass) {
      await this.checkAudit(ctx, cud)
      return
    }
    if (cud.objectClass === tvSettingsClass || cud.objectClass === tvCardClass) {
      this.checkTv(ctx, cud)
      return
    }
    if (cud.objectClass === orderPhotoClass) {
      await this.checkOrderPhoto(ctx, cud)
      return
    }
    if (cud.objectClass === orderClass || cud.objectClass === orderActionClass || cud.objectClass === orderFlowClass) {
      await this.checkOrders(ctx, cud)
      return
    }
    if (cud.objectClass === departmentClass) {
      await this.checkDepartment(ctx, cud, newDepartments)
      return
    }
    const owner = isOwner(ctx.contextData.account, ctx)
    const ownSpace = this.bySpace.get(cud.objectId as Ref<Space>)
    if (ownSpace !== undefined) {
      // Changing a department space itself: only the issue counter, only for members who may create.
      if (owner) return
      if (!isCounterUpdate(cud)) forbidden()
      this.require(ctx, ownSpace, 'create')
      return
    }
    const target = this.bySpace.get(cud.objectSpace)
    const movedTo =
      cud._class === core.class.TxUpdateDoc
        ? this.bySpace.get((cud as TxUpdateDoc<Doc>).operations.space as Ref<Space>)
        : undefined
    if (movedTo !== undefined && !owner) this.require(ctx, movedTo, 'create')
    if (target === undefined || owner) return
    const permission = await this.classify(ctx, cud)
    if (permission === undefined) forbidden()
    this.require(ctx, target, permission)
  }

  private async checkMaterialRemoval (ctx: MeasureContext<SessionData>, tx: TxCUD<Doc>): Promise<void> {
    if (tx.objectClass !== materialClass) {
      // Storage deletes by id within a domain, so verify that another class cannot delete a material.
      const hierarchy = this.context.hierarchy
      if (
        typeof hierarchy.findDomain === 'function' &&
        hierarchy.hasClass(materialClass) &&
        hierarchy.findDomain(tx.objectClass) === hierarchy.findDomain(materialClass) &&
        (await this.findOne(ctx, materialClass, tx.objectId)) !== undefined
      ) {
        forbidden()
      }
      return
    }
    if (!this.isMaterialManager(ctx)) forbidden()
    materialRemovalPermissions.set(tx, async (includeSupervisors) => {
      await this.load(ctx)
      return this.isMaterialManager(ctx, includeSupervisors)
    })
  }

  private isMaterialManager (ctx: MeasureContext<SessionData>, includeSupervisors = true): boolean {
    const { account } = ctx.contextData
    return (
      isOwner(account, ctx) ||
      account.role === AccountRole.Maintainer ||
      (hasAccountRole(account, AccountRole.User) &&
        this.departments.some(
          (department) =>
            !department.archived &&
            (department.members.admin.includes(account.uuid) ||
              (includeSupervisors && department.members.supervisor.includes(account.uuid)))
        ))
    )
  }

  private async materialsWrite (ctx: MeasureContext<SessionData>, write = true): Promise<MaterialsWrite> {
    const account = ctx.contextData?.account
    if (account === undefined || (write && !hasAccountRole(account, AccountRole.User))) forbidden()
    const level = (await this.moduleAccess(ctx))?.('materials') ?? 'edit'
    if (level === 'none' || (write && level !== 'edit')) forbidden()
    await this.load(ctx)
    return {
      actor: account.uuid,
      factory: new TxFactory(account.primarySocialId),
      findOne: async (cls, query, options) =>
        (await this.next?.findAll(ctx, cls, query, { ...options, limit: 1 }))?.[0],
      findAll: async (cls, query, options) => (await this.next?.findAll(ctx, cls, query, options)) ?? [],
      apply: async (batch) => {
        const result = await this.provideTx(ctx, [batch])
        return (Array.isArray(result) ? result[0] : result)?.success === true
      }
    }
  }

  private require (
    ctx: MeasureContext<SessionData>,
    department: DepartmentRecord,
    permission: DepartmentPermission
  ): void {
    const allowed = effectivePermissions(department.members, department.policy, ctx.contextData.account.uuid)
    if (department.archived || !allowed.has(permission)) forbidden()
  }

  private async checkApplicationVisibility (ctx: MeasureContext<SessionData>, tx: TxCUD<Doc>): Promise<void> {
    const account = ctx.contextData.account
    if (isOwner(account, ctx) || account.role === AccountRole.Maintainer) return
    if (!this.applicationReadClass(tx.objectClass) && tx.attachedTo === undefined) return
    const hidden = await this.hiddenApplications(ctx)
    if (hidden.size === 0) return
    const options = tx as TxCUD<Doc> & { attributes?: unknown, operations?: unknown }
    if (
      referencesHiddenApplication(tx, hidden) ||
      referencesHiddenApplication(options.attributes, hidden) ||
      referencesHiddenApplication(options.operations, hidden)
    ) {
      forbidden()
    }
    if (tx._class !== core.class.TxCreateDoc) {
      const existing = await this.findOne(ctx, tx.objectClass, tx.objectId)
      if (referencesHiddenApplication(existing, hidden)) forbidden()
    }
  }

  /** Applications: approved content stays fixed, steps are decided by their own approver, the applicant withdraws. */
  private async checkApplications (ctx: MeasureContext<SessionData>, tx: TxCUD<Doc>): Promise<void> {
    const account = ctx.contextData.account
    const hierarchy = this.context.hierarchy
    if (tx.objectClass === approveRequestClass) {
      const payload =
        tx._class === core.class.TxUpdateDoc
          ? (tx as TxUpdateDoc<Doc>).operations
          : tx._class === core.class.TxCreateDoc
            ? (tx as TxCreateDoc<Doc>).attributes
            : undefined
      if (
        payload !== undefined &&
        Object.entries(payload).some(
          ([key, value]) =>
            key.split('.')[0] === 'ownerTakeover' ||
            (key.startsWith('$') &&
              value !== null &&
              typeof value === 'object' &&
              Object.keys(value).some((field) => field.split('.')[0] === 'ownerTakeover'))
        )
      ) {
        forbidden()
      }
    }
    if (tx.objectClass === attachmentClass) {
      // Files of an approved application stay as they were approved.
      if (isOwner(account, ctx) || account.role === AccountRole.Maintainer) return
      const attachedTo =
        tx.attachedTo ??
        (
          (tx._class === core.class.TxCreateDoc
            ? undefined
            : await this.findOne(ctx, tx.objectClass, tx.objectId)) as any
        )?.attachedTo
      if (attachedTo === undefined) return
      const parent = await this.findOne(ctx, cardBaseClass as Ref<Class<Doc>>, attachedTo)
      if (parent !== undefined && (await this.applicationLocked(ctx, parent._id))) forbidden()
      return
    }
    if (tx._class !== core.class.TxUpdateDoc && tx._class !== core.class.TxMixin) return
    if (isOwner(account, ctx) || account.role === AccountRole.Maintainer) return
    const operations = ((tx as TxUpdateDoc<Doc>).operations ?? (tx as TxMixin<Doc, Doc>).attributes ?? {}) as Record<
    string,
    unknown
    >
    const isCard = (): boolean =>
      hierarchy.hasClass(tx.objectClass) && hierarchy.isDerived(tx.objectClass, cardBaseClass as Ref<Class<Doc>>)
    if (tx.objectClass === executionClass) {
      if (!('status' in operations)) return
      const execution = (await this.findOne(ctx, executionClass as Ref<Class<Doc>>, tx.objectId)) as
        (Doc & { card: Ref<Doc> }) | undefined
      const card = await this.findOne(ctx, cardBaseClass as Ref<Class<Doc>>, execution?.card)
      const applicant = card?.createdBy !== undefined && account.socialIds.includes(card.createdBy)
      if (!canChangeExecutionStatus(operations, applicant)) forbidden()
    } else if (tx.objectClass === approveRequestClass) {
      const request = (await this.findOne(ctx, approveRequestClass as Ref<Class<Doc>>, tx.objectId)) as
        (Doc & RequestLike) | undefined
      if (request === undefined) return
      const person = (
        await this.next?.findAll(ctx, 'contact:class:Person' as Ref<Class<Doc>>, { personUuid: account.uuid } as any, {
          limit: 1
        })
      )?.[0]
      if (!canChangeRequest(operations, person?._id, request)) forbidden()
    } else if (touchesApplicationContent(operations) && isCard()) {
      if (await this.applicationLocked(ctx, tx.objectId)) forbidden()
    }
  }

  private async applicationLocked (ctx: MeasureContext, card: Ref<Doc>): Promise<boolean> {
    const requests = ((await this.next?.findAll(
      ctx,
      approveRequestClass as Ref<Class<Doc>>,
      { card, approved: true } as any
    )) ?? []) as unknown as Array<Doc & RequestLike>
    if (requests.length === 0) return false
    const executions =
      (await this.next?.findAll(
        ctx,
        executionClass as Ref<Class<Doc>>,
        { _id: { $in: requests.map((it) => it.execution) } } as any
      )) ?? []
    const cancelled = new Set<string>(executions.filter((it) => (it as any).status === 'cancelled').map((it) => it._id))
    return isApplicationLocked(requests, cancelled)
  }

  private async findOne (
    ctx: MeasureContext,
    _class: Ref<Class<Doc>> | undefined,
    _id: Ref<Doc> | undefined
  ): Promise<Doc | undefined> {
    if (_class === undefined || _id === undefined) return undefined
    return (await this.next?.findAll(ctx, _class, { _id }, { limit: 1 }))?.[0]
  }

  private async classify (ctx: MeasureContext<SessionData>, tx: TxCUD<Doc>): Promise<DepartmentPermission | undefined> {
    const hierarchy = this.context.hierarchy
    const action =
      tx._class === core.class.TxCreateDoc
        ? 'create'
        : tx._class === core.class.TxUpdateDoc
          ? 'update'
          : tx._class === core.class.TxRemoveDoc
            ? 'remove'
            : tx._class === core.class.TxMixin
              ? 'mixin'
              : 'unknown'
    // Author and parent always come from storage, never from the transaction.
    const existing = action === 'create' ? undefined : await this.findOne(ctx, tx.objectClass, tx.objectId)
    const parent =
      action === 'create'
        ? await this.findOne(ctx, (tx as TxCreateDoc<Doc>).attachedToClass ?? tx.attachedToClass, tx.attachedTo)
        : undefined
    const sameSpaceParent = parent !== undefined && parent.space === tx.objectSpace ? parent._class : undefined
    return classifyDepartmentAction({
      action,
      objectClass: tx._class === core.class.TxMixin ? (tx as TxMixin<Doc, Doc>).objectClass : tx.objectClass,
      parentClass: sameSpaceParent,
      existingAuthor: existing?.createdBy,
      actorIdentities: new Set<string>(ctx.contextData.account.socialIds),
      isDerived: (child, ancestor) =>
        hierarchy.hasClass(child as Ref<Class<Doc>>) &&
        hierarchy.hasClass(ancestor as Ref<Class<Doc>>) &&
        hierarchy.isDerived(child as Ref<Class<Doc>>, ancestor as Ref<Class<Doc>>)
    })
  }

  private readonly roleOf: RoleOf = (department, person) => {
    const record = this.departments.find((it) => it._id === department)
    if (record === undefined || record.archived) return undefined
    return departmentRoles.find((role) => record.members[role].includes(person))
  }

  /**
   * Tracking records: people only add their own (and bump the count of their own repeated
   * page opens); nobody edits or deletes them except the system. Settings are for super admins.
   */
  private async checkAudit (ctx: MeasureContext<SessionData>, tx: TxCUD<Doc>): Promise<void> {
    const owner = isOwner(ctx.contextData.account, ctx)
    const actor = ctx.contextData.account.uuid
    if (tx.objectId?.startsWith(priceImportAuditPrefix)) forbidden()
    if (tx.objectClass === trackingSettingsClass) {
      if (!owner || tx._class === core.class.TxRemoveDoc) forbidden()
      return
    }
    if (tx._class === core.class.TxCreateDoc) {
      const attributes = (tx as TxCreateDoc<Doc>).attributes as unknown as Record<string, unknown>
      if (attributes.actor !== actor || !auditKinds.includes(attributes.kind as string)) forbidden()
      if (attributes.count !== 1) forbidden()
      return
    }
    if (tx._class !== core.class.TxUpdateDoc) forbidden()
    const ops = (tx as TxUpdateDoc<Doc>).operations as Record<string, unknown>
    if (Object.keys(ops).some((key) => key !== 'count' && key !== 'lastOn')) forbidden()
    const event = (await this.findOne(ctx, auditEventClass, tx.objectId)) as unknown as
      { actor: string, count: number, kind: string } | undefined
    if (event === undefined || event.actor !== actor || event.kind === 'delete') forbidden()
    if (ops.count !== undefined && ops.count !== event.count + 1) forbidden()
  }

  /** The TV screen: super admins and department admins edit it; only super admins control the link. */
  private checkTv (ctx: MeasureContext<SessionData>, tx: TxCUD<Doc>): void {
    const account = ctx.contextData.account
    const owner = isOwner(account, ctx)
    if (!owner && !this.departments.some((d) => !d.archived && d.members.admin.includes(account.uuid))) forbidden()
    const settings = tx.objectClass === tvSettingsClass
    const valid = (values: unknown, create: boolean): boolean =>
      settings
        ? validTvSettings(values as Record<string, unknown>, owner)
        : validTvCard(values as Record<string, unknown>, create)
    if (settings && tx.objectId !== tvSettingsId) forbidden()
    if (tx._class === core.class.TxCreateDoc) {
      if (tx.objectSpace !== core.space.Workspace || !valid((tx as TxCreateDoc<Doc>).attributes, true)) forbidden()
      return
    }
    if (tx._class === core.class.TxRemoveDoc && !settings) return
    if (tx._class !== core.class.TxUpdateDoc || !valid((tx as TxUpdateDoc<Doc>).operations, false)) forbidden()
  }

  /** Every employee may add photos to an order; the author and admins may keep them off the TV, only admins delete them. */
  private async checkOrderPhoto (ctx: MeasureContext<SessionData>, tx: TxCUD<Doc>): Promise<void> {
    const account = ctx.contextData.account
    if (!hasAccountRole(account, AccountRole.User)) forbidden()
    if (tx._class === core.class.TxCreateDoc) {
      const values = (tx as TxCreateDoc<Doc>).attributes as unknown as Record<string, unknown>
      const order = (await this.findOne(ctx, orderClass, values.order as Ref<Doc>)) as unknown as
        (OrderLike & { state: string }) | undefined
      if (
        tx.objectSpace !== core.space.Workspace ||
        order === undefined ||
        order.state === 'cancelled' ||
        !validOrderPhoto(
          values,
          account.uuid,
          order.stages.map((it) => it.id)
        )
      ) {
        forbidden()
      }
      return
    }
    const photo = await this.findOne(ctx, orderPhotoClass, tx.objectId)
    if (photo === undefined) forbidden()
    const admin =
      isOwner(account, ctx) ||
      account.role === AccountRole.Maintainer ||
      this.departments.some((d) => !d.archived && d.members.admin.includes(account.uuid))
    if (tx._class === core.class.TxRemoveDoc) {
      if (!admin) forbidden()
      return
    }
    if (!admin && (photo as unknown as { actor: string }).actor !== account.uuid) forbidden()
    if (tx._class !== core.class.TxUpdateDoc) forbidden()
    const ops = (tx as TxUpdateDoc<Doc>).operations as Record<string, unknown>
    if (Object.keys(ops).some((key) => key !== 'hidden') || typeof ops.hidden !== 'boolean') forbidden()
  }

  /** Orders move only through checked OrderAction records; the system applies them. */
  /** Super admins and company admins manage every rule; department admins only rules limited to their departments. */
  private async checkRule (ctx: MeasureContext<SessionData>, tx: TxCUD<Doc>): Promise<void> {
    const account = ctx.contextData.account
    if (isOwner(account, ctx) || account.role === AccountRole.Maintainer) {
      if (tx._class === core.class.TxCreateDoc && !validRule((tx as TxCreateDoc<Doc>).attributes as any)) forbidden()
      return
    }
    const adminOf = new Set<string>(
      this.departments.filter((d) => !d.archived && d.members.admin.includes(account.uuid)).map((d) => d._id)
    )
    const inside = (rule: Partial<RuleLike> | undefined): boolean => {
      if (rule === undefined) return false
      const limited = ruleDepartments({ condition: rule.condition ?? {}, action: rule.action ?? ({} as any) })
      return limited.length > 0 && limited.every((id) => adminOf.has(id))
    }
    if (tx._class === core.class.TxCreateDoc) {
      const rule = (tx as TxCreateDoc<Doc>).attributes as unknown as RuleLike
      if (!validRule(rule as any) || !inside(rule)) forbidden()
      return
    }
    const existing = (await this.findOne(ctx, orderRuleClass, tx.objectId)) as unknown as RuleLike | undefined
    if (!inside(existing)) forbidden()
    if (tx._class === core.class.TxUpdateDoc) {
      const ops = (tx as TxUpdateDoc<Doc>).operations as Record<string, unknown>
      if (Object.keys(ops).some((key) => !['name', 'enabled', 'trigger', 'condition', 'action'].includes(key))) {
        forbidden()
      }
      const after = { ...existing, ...ops } as unknown as RuleLike
      if (!validRule(after as any) || !inside(after)) forbidden()
      return
    }
    if (tx._class !== core.class.TxRemoveDoc) forbidden()
  }

  private async checkOrders (ctx: MeasureContext<SessionData>, tx: TxCUD<Doc>): Promise<void> {
    const owner = isOwner(ctx.contextData.account, ctx)
    const actor = ctx.contextData.account.uuid
    const create = tx._class === core.class.TxCreateDoc
    const attributes = create ? ((tx as TxCreateDoc<Doc>).attributes as unknown as Record<string, unknown>) : {}
    const live = this.departments.filter((d) => !d.archived)
    const ids = live.map((d) => d._id as string)
    if (tx.objectClass === orderActionClass) {
      // The history is never edited, not even by super admins.
      if (
        !create ||
        attributes.actor !== actor ||
        attributes.auto !== undefined ||
        attributes.previousAssignee !== undefined
      ) {
        forbidden()
      }
      const order = await this.findOne(ctx, orderClass, attributes.order as Ref<Doc>)
      if (order === undefined) forbidden()
      const ok = canOrderAction(order as unknown as OrderLike, attributes as any, actor, owner, this.roleOf, {
        adminSomewhere: live.some((d) => d.members.admin.includes(actor)),
        departments: ids,
        maintainer: ctx.contextData.account.role === AccountRole.Maintainer
      })
      if (!ok) {
        if (orderPaymentBlocksAction(order as unknown as OrderLike, attributes as any)) {
          throw new PlatformError(
            new Status(
              Severity.ERROR,
              'departments:string:OrderPaymentRequired' as typeof platform.status.Forbidden,
              {}
            )
          )
        }
        forbidden()
      }
      return
    }
    if (tx.objectClass === orderClass) {
      if (create) {
        const works = this.departments.some(
          (d) => !d.archived && departmentRoles.some((r) => r !== 'reader' && d.members[r].includes(actor))
        )
        const addedFlow =
          typeof attributes.flow === 'string' &&
          attributes.flow.length > 0 &&
          !isPresetFlow(attributes.flow) &&
          (await this.findOne(ctx, orderFlowClass, attributes.flow as Ref<Doc>)) !== undefined
        if (!canCreateOrder(attributes, actor, owner, works, ids, this.roleOf, addedFlow)) forbidden()
        return
      }
      if (tx._class !== core.class.TxUpdateDoc) {
        if (!owner) forbidden()
        return
      }
      const order = await this.findOne(ctx, orderClass, tx.objectId)
      if (order === undefined) forbidden()
      const ops = (tx as TxUpdateDoc<Doc>).operations as Record<string, unknown>
      const like = order as unknown as OrderLike
      const involved = like.stages.some(
        (stage) =>
          stage.assignee === actor ||
          departmentRoles.some((role) => role !== 'reader' && this.roleOf(stage.department, actor) === role)
      )
      if (!canEditOrder(ops, actor, owner, like, involved)) forbidden()
      return
    }
    // Order flow template
    if (create) {
      if (
        !owner ||
        !validFlowName(tx.objectId, attributes.name) ||
        !Array.isArray(attributes.stages) ||
        !canChangeFlow([], attributes.stages, actor, owner, this.roleOf, ids)
      ) {
        forbidden()
      }
      return
    }
    if (tx._class === core.class.TxRemoveDoc) {
      // Orders keep their own copy of the stages, so an added flow can go; the presets stay.
      if (!owner || isPresetFlow(tx.objectId)) forbidden()
      return
    }
    if (tx._class !== core.class.TxUpdateDoc) forbidden()
    const ops = (tx as TxUpdateDoc<Doc>).operations as Record<string, unknown>
    if (Object.keys(ops).some((key) => key !== 'stages' && key !== 'name') || !Array.isArray(ops.stages)) forbidden()
    if ('name' in ops && (!owner || !validFlowName(tx.objectId, ops.name))) forbidden()
    const flow = await this.findOne(ctx, orderFlowClass, tx.objectId)
    if (flow === undefined) forbidden()
    const before = ((flow as unknown as { stages?: unknown[] } | undefined)?.stages ?? []) as any[]
    if (!canChangeFlow(before, ops.stages, actor, owner, this.roleOf, ids)) forbidden()
  }

  private async checkDepartment (
    ctx: MeasureContext<SessionData>,
    tx: TxCUD<Doc>,
    newDepartments?: Set<Ref<Doc>>
  ): Promise<void> {
    const owner = isOwner(ctx.contextData.account, ctx)
    const before = this.departments.find((d) => d._id === tx.objectId)
    const account = ctx.contextData.account
    if (tx._class === core.class.TxCreateDoc) {
      if (owner) return
      const attributes = (tx as TxCreateDoc<Doc>).attributes
      if (
        account.role !== AccountRole.Maintainer ||
        newDepartments === undefined ||
        tx.objectSpace !== core.space.Workspace ||
        Object.keys(attributes).some(
          (key) => !['name', 'description', 'parent', 'teamLead', 'members', 'managers'].includes(key)
        ) ||
        (await this.findOne(ctx, departmentClass, tx.objectId)) !== undefined
      ) {
        forbidden()
      }
      return
    }
    if (tx._class !== core.class.TxMixin || (tx as TxMixin<Doc, Doc>).mixin !== departmentAccessMixin) {
      // Renaming, moving or removing a managed department belongs to the super admins.
      if (before !== undefined && !owner) forbidden()
      return
    }
    const mixinTx = tx as TxMixin<Doc, Doc>
    const attributes = mixinTx.attributes as Record<string, unknown>
    // Space links are written only by the sync trigger.
    if (spaceFields.some((field) => field in attributes)) forbidden()
    // The page creates the department and its access in one step, so it may not be stored yet;
    // a department that does not exist has no members, which only super admins may change.
    const doc =
      (await this.findOne(ctx, departmentClass, tx.objectId)) ??
      ({ _id: tx.objectId, _class: departmentClass, space: tx.objectSpace } as unknown as Doc)
    const changedDepartment = TxProcessor.updateMixin4Doc(clone(doc) as Doc, mixinTx)
    const next = readDepartment(changedDepartment)
    if (next === undefined) forbidden()
    // Auraplex: company administrators may assign forms without gaining other department settings.
    const stored = (doc as unknown as Record<string, Record<string, unknown> | undefined>)[departmentAccessMixin]
    const updated = (changedDepartment as unknown as Record<string, Record<string, unknown>>)[departmentAccessMixin]
    if (JSON.stringify(stored?.applicationTypes) !== JSON.stringify(updated.applicationTypes)) {
      if (!owner && account.role !== AccountRole.Maintainer) forbidden()
      if (
        !Array.isArray(updated.applicationTypes) ||
        updated.applicationTypes.some((id: unknown) => typeof id !== 'string' || id === '') ||
        new Set(updated.applicationTypes).size !== updated.applicationTypes.length
      ) {
        forbidden()
      }
      if (before !== undefined && Object.keys(attributes).every((key) => key === 'applicationTypes')) return
    }
    const initializing =
      !owner &&
      account.role === AccountRole.Maintainer &&
      before === undefined &&
      newDepartments?.has(tx.objectId) === true
    if (initializing) {
      newDepartments?.delete(tx.objectId)
      if (
        next.members.admin.length !== 1 ||
        next.members.admin[0] !== account.uuid ||
        next.members.supervisor.length !== 0 ||
        next.members.employee.length !== 0 ||
        next.members.reader.length !== 0 ||
        next.autoJoin !== undefined ||
        next.archived ||
        next.supervisorsSeeTracking ||
        next.employeesSeeTracking
      ) {
        forbidden()
      }
    }
    const trustedConfiguration = owner || initializing
    const members: DepartmentMembers = { admin: [], supervisor: [], employee: [], reader: [] }
    const policy: DepartmentPolicy = { admin: [], supervisor: [], employee: [], reader: [] }
    const old = before ?? { members, policy, archived: false }
    if (!owner && next.archived !== old.archived) forbidden()
    // Whether supervisors see tracking is decided by super admins; staff by the department admin.
    const before2 = before ?? { supervisorsSeeTracking: false, employeesSeeTracking: false }
    if (!owner && next.supervisorsSeeTracking !== before2.supervisorsSeeTracking) forbidden()
    if (
      !owner &&
      next.employeesSeeTracking !== before2.employeesSeeTracking &&
      !old.members.admin.includes(ctx.contextData.account.uuid)
    ) {
      forbidden()
    }
    if (
      !canChangeDepartmentOptions(
        trustedConfiguration,
        old.members.admin.includes(ctx.contextData.account.uuid),
        before ?? {},
        next
      )
    ) {
      forbidden()
    }
    if (JSON.stringify(next.autoJoin) !== JSON.stringify(before?.autoJoin)) {
      const actor = ctx.contextData.account.uuid
      if (!owner && !old.members.admin.includes(actor)) forbidden()
      if (next.autoJoin === null || typeof next.autoJoin !== 'object' || Array.isArray(next.autoJoin)) forbidden()
      const previous = (before?.autoJoin ?? {}) as Record<string, string[]>
      for (const [alias, ids] of Object.entries(next.autoJoin)) {
        const cls = departmentAutoJoinClasses[alias] as Ref<Class<Doc>> | undefined
        if (cls === undefined || !Array.isArray(ids) || new Set(ids).size !== ids.length) forbidden()
        for (const id of ids) {
          if (typeof id !== 'string') forbidden()
          if (previous[alias]?.includes(id)) continue
          const space = (await this.findOne(ctx, cls, id as Ref<Doc>)) as Space | undefined
          if (space === undefined || space.archived || (!owner && space.owners?.includes(actor) !== true)) forbidden()
        }
      }
    }
    if ((next.orderAssignee ?? null) !== (before?.orderAssignee ?? null)) {
      // The default order owner is picked by the department admins or super admins, among the members.
      if (!owner && !old.members.admin.includes(ctx.contextData.account.uuid)) forbidden()
      const value = next.orderAssignee
      if (
        value !== undefined &&
        value !== null &&
        (typeof value !== 'string' ||
          !departmentRoles.some((role) => role !== 'reader' && next.members[role].includes(value)))
      ) {
        forbidden()
      }
    }
    const matrix = next.moduleAccess
    if (JSON.stringify(matrix) !== JSON.stringify(before?.moduleAccess)) {
      if (!trustedConfiguration || matrix === null || typeof matrix !== 'object' || Array.isArray(matrix)) forbidden()
      for (const [alias, row] of Object.entries(matrix)) {
        if (
          alias.trim() === '' ||
          row === null ||
          typeof row !== 'object' ||
          Object.keys(row).length !== moduleRoles.length ||
          !moduleRoles.every((role) => ['none', 'view', 'edit'].includes(row[role]))
        ) {
          forbidden()
        }
      }
    }
    const ok = canChangeDepartment(
      ctx.contextData.account.uuid,
      trustedConfiguration,
      old.members,
      next.members,
      old.policy,
      next.policy
    )
    if (!ok) forbidden()
  }
}
