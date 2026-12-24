// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, {
  SortingOrder,
  type AccountUuid,
  type Class,
  type Doc,
  type DocumentClassQuery,
  type DomainParams,
  type Ref,
  type TxCUD
} from '@hcengineering/core'
import type { DepartmentRecord } from './departmentGuard'
import type { MaterialsWrite } from './materialPurchases'

interface Source {
  id: Ref<Doc>
  kind: 'todo' | 'issue' | 'order'
  stage?: string
  title: string
  href: string
}

interface ProblemEvent {
  kind: 'report' | 'resolve' | 'transfer'
  actor: AccountUuid
  time: number
  note: string
  department: Ref<Doc>
  departmentName: string
  assignee?: AccountUuid
  recipients: AccountUuid[]
  informed?: AccountUuid[]
  notifyOwners?: boolean
}

interface Problem extends Doc {
  number: string
  sequence: number
  reporter: AccountUuid
  description: string
  status: 'open' | 'resolved'
  reporterDepartment?: Ref<Doc>
  department: Ref<Doc>
  departmentName: string
  previousDepartments: Array<Ref<Doc>>
  informed: AccountUuid[]
  assignee?: AccountUuid | null
  source?: Source
  attachments: Array<{ file: string, name: string }>
  files: string[]
  resolvedBy?: AccountUuid
  resolution?: string
  history: ProblemEvent[]
  revision: number
}

interface Task extends Doc {
  user?: Ref<Doc>
  assignee?: Ref<Doc>
  title: string
  identifier?: string
  doneOn?: number | null
}
interface Stage {
  id: string
  name: string
  department?: Ref<Doc>
  status: string
  assignee?: AccountUuid
}
interface Order extends Doc {
  title: string
  number: string
  current: number
  state: string
  stages: Stage[]
}
interface Person extends Doc {
  personUuid?: AccountUuid
  active?: boolean
}

export const problemClass = 'departments:class:Problem' as Ref<Class<Problem>>
export const problemDomain = 'problems'
const orderClass = 'departments:class:Order' as Ref<Class<Order>>
const todoClass = 'time:class:ToDo' as Ref<Class<Task>>
const issueClass = 'tracker:class:Issue' as Ref<Class<Task>>
const personClass = 'contact:class:Person' as Ref<Class<Person>>
const employeeClass = 'contact:mixin:Employee' as Ref<Class<Person>>
const filePrefix = 'problem-file-'
const recentMs = 30 * 24 * 60 * 60 * 1000

type ProblemTeam = Pick<DepartmentRecord, '_id' | 'archived' | 'createdOn' | 'name' | 'members' | 'spaces'>

type Access = MaterialsWrite & {
  teams: readonly ProblemTeam[]
  owner: boolean
  approval: (cls: Ref<Class<Doc>>) => boolean
  blobExists: (file: string) => Promise<boolean>
}

interface SourceMatch {
  source: Source
  doc: Doc
  defaultDepartment?: Ref<Doc>
}
const text = (value: unknown, max = 250): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max
const unique = <T>(values: readonly T[]): T[] => [...new Set(values)]

function members (team: ProblemTeam): AccountUuid[] {
  return unique([
    ...team.members.admin,
    ...team.members.supervisor,
    ...team.members.employee,
    ...team.members.reader
  ]) as AccountUuid[]
}

function leads (team?: ProblemTeam): AccountUuid[] {
  return unique([...(team?.members.admin ?? []), ...(team?.members.supervisor ?? [])]) as AccountUuid[]
}

export function reporterTeams (teams: readonly ProblemTeam[], reporter: AccountUuid): ProblemTeam[] {
  return teams
    .filter((team) => !team.archived && members(team).includes(reporter))
    .sort((a, b) => {
      const age = (a.createdOn ?? 0) - (b.createdOn ?? 0)
      return age !== 0 ? age : a._id.localeCompare(b._id)
    })
}

export function defaultProblemDepartment (
  teams: readonly ProblemTeam[],
  own: ProblemTeam | undefined,
  target: Ref<Doc> | undefined
): Ref<Doc> | undefined {
  return teams.find((team) => team._id === target && !team.archived)?._id ?? own?._id
}

export function reportRecipients (
  own: ProblemTeam[],
  destination: ProblemTeam
): Pick<ProblemEvent, 'recipients' | 'informed' | 'notifyOwners'> {
  const recipients = leads(destination)
  const same = own.some((team) => team._id === destination._id)
  const informed = same
    ? []
    : (unique(own[0]?.members.supervisor ?? []).filter(
        (user) => !recipients.includes(user as AccountUuid)
      ) as AccountUuid[])
  return { recipients, informed, notifyOwners: recipients.length === 0 }
}

function canHandle (problem: Problem, access: Access): boolean {
  return (
    access.owner ||
    problem.assignee === access.actor ||
    leads(access.teams.find((team) => team._id === problem.department)).includes(access.actor)
  )
}

function canSee (problem: Problem, access: Access): boolean {
  return (
    canHandle(problem, access) ||
    problem.reporter === access.actor ||
    problem.informed.includes(access.actor) ||
    access.teams.some((team) => problem.previousDepartments.includes(team._id) && leads(team).includes(access.actor))
  )
}

function view (
  problem: Problem,
  access: Access
): Omit<Problem, 'informed' | 'previousDepartments' | 'files' | 'history'> & { canHandle: boolean, history: object[] } {
  const { informed, previousDepartments, history, files, ...fields } = problem
  return {
    ...fields,
    canHandle: canHandle(problem, access),
    history: history.map(({ recipients, informed, notifyOwners, ...event }) => event)
  }
}

function panel (app: string, component: string, doc: Doc): string {
  return '/' + app + '#' + encodeURIComponent([component, doc._id, doc._class, 'content'].join('|'))
}

async function matchSource (input: DomainParams, access: Access): Promise<SourceMatch | undefined> {
  if (!text(input.id)) return
  const id = input.id as Ref<Doc>
  if (input.kind === 'order') {
    const order = await access.findOne(orderClass, { _id: id as Ref<Order> })
    const stage = order?.stages[order.current]
    if (
      order === undefined ||
      order.state !== 'active' ||
      stage?.status !== 'active' ||
      stage.id !== input.stage ||
      (!access.owner && stage.assignee !== access.actor)
    ) {
      return
    }
    const previous = order.current === 0 ? stage : order.stages[order.current - 1]
    return {
      doc: order,
      defaultDepartment: previous?.department,
      source: {
        id,
        kind: 'order',
        stage: stage.id,
        title: order.number + ' ' + order.title + ' · ' + stage.name,
        href: panel('orders', 'departments:component:OrderPanel', order)
      }
    }
  }
  if (input.kind !== 'todo' && input.kind !== 'issue') return
  const issue = input.kind === 'issue'
  const doc = await access.findOne(issue ? issueClass : todoClass, { _id: id as Ref<Task> })
  if (doc === undefined || (!issue && (doc.doneOn != null || access.approval(doc._class)))) return
  const assigned = issue ? doc.assignee : doc.user
  if (!access.owner) {
    if (assigned == null) return
    const person = await access.findOne(personClass, { _id: assigned as Ref<Person>, personUuid: access.actor })
    if (person === undefined) return
  }
  if (issue) {
    const team = access.teams.find((team) => !team.archived && team.spaces.includes(doc.space))
    const identifier = doc.identifier ?? doc._id
    return {
      doc,
      defaultDepartment: team?._id,
      source: {
        id,
        kind: 'issue',
        title: identifier + ' ' + doc.title,
        href: '/tracker/' + encodeURIComponent(identifier)
      }
    }
  }
  return { doc, source: { id, kind: 'todo', title: doc.title, href: panel('time', 'time:component:EditToDo', doc) } }
}

export function validateProblemAttachments (value: unknown, actor: AccountUuid): value is Problem['attachments'] {
  if (!Array.isArray(value) || value.length > 5) return false
  const prefix = filePrefix + actor + '-'
  return (
    value.every(
      (item) =>
        item != null &&
        text(item.name) &&
        typeof item.file === 'string' &&
        item.file.startsWith(prefix) === true &&
        /^[a-zA-Z0-9-]{20,80}$/.test(item.file.slice(prefix.length))
    ) && new Set(value.map((item) => item.file)).size === value.length
  )
}

function activeTeam (access: Access, id: unknown): ProblemTeam | undefined {
  return access.teams.find((team) => team._id === id && !team.archived)
}

const scope = 'departments-problems'
const space = core.space.Workspace

async function write (
  access: Access,
  tx: TxCUD<Doc>,
  match: DocumentClassQuery<Doc>[] = [],
  absent: DocumentClassQuery<Doc>[] = []
): Promise<boolean> {
  return await access.apply(access.factory.createTxApplyIf(space, scope, match, absent, [tx], scope))
}

async function createProblem (args: DomainParams, access: Access): Promise<unknown> {
  const team = activeTeam(access, args.department)
  const name = team?.name ?? team?._id
  const attachments: unknown = args.attachments ?? []
  if (
    team === undefined ||
    name === undefined ||
    !text(args.description, 1000) ||
    !validateProblemAttachments(attachments, access.actor)
  ) {
    return { error: 'invalid' }
  }
  const description = args.description.trim()
  const linked = args.source === undefined ? undefined : await matchSource(args.source ?? {}, access)
  if (args.source !== undefined && linked === undefined) return { error: 'denied' }
  const source = linked?.source
  const sourceOpen =
    source === undefined
      ? undefined
      : ({
          'source.kind': source.kind,
          'source.id': source.id,
          'source.stage': source.stage ?? { $exists: false },
          status: 'open'
        } as const)
  if (sourceOpen !== undefined && (await access.findOne(problemClass, sourceOpen)) !== undefined) {
    return { error: 'duplicate' }
  }
  for (const attachment of attachments) {
    if (!(await access.blobExists(attachment.file))) return { error: 'invalid' }
    if ((await access.findOne(problemClass, { files: { $in: [attachment.file] } })) !== undefined) {
      return { error: 'invalid' }
    }
  }
  const own = reporterTeams(access.teams, access.actor)
  const route = reportRecipients(own, team)
  const event: ProblemEvent = {
    kind: 'report',
    actor: access.actor,
    time: Date.now(),
    note: description,
    department: team._id,
    departmentName: name,
    ...route
  }
  const match: DocumentClassQuery<Doc>[] =
    linked === undefined
      ? []
      : [
          {
            _class: linked.doc._class,
            query: { _id: linked.doc._id, modifiedOn: linked.doc.modifiedOn }
          }
        ]
  for (let attempt = 0; attempt < 3; attempt++) {
    const latest = await access.findOne(problemClass, {}, { sort: { sequence: SortingOrder.Descending } })
    const sequence = (latest?.sequence ?? 0) + 1
    const absent: DocumentClassQuery<Doc>[] = [
      { _class: problemClass, query: { sequence } as unknown as DocumentClassQuery<Doc>['query'] },
      ...attachments.map(({ file }) => ({ _class: problemClass, query: { files: { $in: [file] } } }))
    ]
    if (sourceOpen !== undefined) absent.push({ _class: problemClass, query: sourceOpen })
    const tx = access.factory.createTxCreateDoc(problemClass, space, {
      sequence,
      number: 'PRB-' + String(sequence).padStart(4, '0'),
      reporter: access.actor,
      reporterDepartment: own[0]?._id,
      department: team._id,
      departmentName: name,
      previousDepartments: [],
      informed: route.informed ?? [],
      source,
      attachments: attachments.map(({ file, name }) => ({ file, name })),
      files: attachments.map(({ file }) => file),
      description,
      history: [event],
      status: 'open',
      revision: 0
    })
    if (await write(access, tx, match, absent)) return { id: tx.objectId }
    if (sourceOpen !== undefined && (await access.findOne(problemClass, sourceOpen)) !== undefined) {
      return { error: 'duplicate' }
    }
  }
  return { error: 'conflict' }
}

async function changeProblem (args: DomainParams, access: Access): Promise<unknown> {
  if (!text(args.id) || !text(args.note, 1000) || !Number.isSafeInteger(args.revision)) return { error: 'invalid' }
  const problem = await access.findOne(problemClass, { _id: args.id as Ref<Problem> })
  if (problem === undefined || !canHandle(problem, access)) return { error: 'denied' }
  if (problem.status !== 'open' || problem.revision !== args.revision) return { error: 'conflict' }
  const resolving = args.op === 'resolve'
  const team = activeTeam(access, args.department)
  if (
    !resolving &&
    (team === undefined ||
      team._id === problem.department ||
      (args.assignee !== undefined && !members(team).includes(args.assignee)))
  ) {
    return { error: 'invalid' }
  }
  if (
    !resolving &&
    args.assignee !== undefined &&
    (await access.findOne(employeeClass, { personUuid: args.assignee, active: true })) === undefined
  ) {
    return { error: 'invalid' }
  }
  const target = resolving ? undefined : team
  const note = args.note.trim()
  const assignee = target === undefined ? undefined : (args.assignee as AccountUuid | undefined)
  const to = assignee === undefined ? leads(target) : [assignee]
  const event: ProblemEvent = {
    kind: resolving ? 'resolve' : 'transfer',
    actor: access.actor,
    time: Date.now(),
    note,
    department: target?._id ?? problem.department,
    departmentName: target?.name ?? target?._id ?? problem.departmentName,
    assignee,
    recipients: unique(resolving ? [problem.reporter, ...problem.informed] : [...to, problem.reporter]),
    notifyOwners: !resolving && to.length === 0
  }
  const tx = access.factory.createTxUpdateDoc(problemClass, problem.space, problem._id, {
    ...(resolving
      ? { status: 'resolved', resolvedBy: access.actor, resolution: note }
      : {
          department: event.department,
          departmentName: event.departmentName,
          assignee: assignee ?? null,
          previousDepartments: unique([...problem.previousDepartments, problem.department])
        }),
    revision: problem.revision + 1,
    history: [...problem.history, event]
  })
  return (await write(access, tx, [{ _class: problemClass, query: { _id: problem._id, revision: problem.revision } }]))
    ? {}
    : { error: 'conflict' }
}

export async function problemsRequest (args: DomainParams, access: Access): Promise<unknown> {
  switch (args.op) {
    case 'create':
      return await createProblem(args, access)
    case 'resolve':
    case 'transfer':
      return await changeProblem(args, access)
    case 'default': {
      const own = reporterTeams(access.teams, access.actor)[0]
      const linked = args.source === undefined ? undefined : await matchSource(args.source ?? {}, access)
      if (args.source !== undefined && linked === undefined) return { error: 'denied' }
      return { department: defaultProblemDepartment(access.teams, own, linked?.defaultDepartment) }
    }
    case 'detail': {
      if (!text(args.id)) return { error: 'invalid' }
      const doc = await access.findOne(problemClass, { _id: args.id as Ref<Problem> })
      return doc !== undefined && canSee(doc, access) ? { problem: view(doc, access) } : { error: 'denied' }
    }
    case 'fileAccess': {
      if (!text(args.file) || !args.file.startsWith(filePrefix)) return { allowed: false }
      const doc = await access.findOne(problemClass, { files: { $in: [args.file] } })
      return { allowed: doc !== undefined && canSee(doc, access) }
    }
    case 'order': {
      if (!text(args.id)) return { problems: [] }
      const docs = await access.findAll(problemClass, { 'source.kind': 'order', 'source.id': args.id })
      return { problems: docs.filter((doc) => canSee(doc, access)).map((doc) => view(doc, access)) }
    }
    case 'overview': {
      const teams = access.teams
        .filter((team) => !team.archived)
        .map((team) => ({ id: team._id, name: team.name ?? team._id, people: members(team) }))
      const handling = access.teams.filter((team) => leads(team).includes(access.actor)).map((team) => team._id)
      const pendingQueries = access.owner
        ? [access.findAll(problemClass, { status: 'open' })]
        : [
            access.findAll(problemClass, { status: 'open', assignee: access.actor }),
            ...(handling.length === 0
              ? []
              : [access.findAll(problemClass, { status: 'open', department: { $in: handling } })])
          ]
      const [reported, ...pending] = await Promise.all([
        access.findAll(problemClass, { reporter: access.actor }),
        ...pendingQueries
      ])
      const active = [...new Map(pending.flat().map((doc) => [doc._id, doc])).values()]
      const linked = [
        ...new Map(
          [...reported, ...active].filter((doc) => doc.source !== undefined).map((doc) => [doc._id, doc])
        ).values()
      ]
      const views = (docs: Problem[]): Array<ReturnType<typeof view>> =>
        docs.sort((a, b) => b.sequence - a.sequence).map((doc) => view(doc, access))
      return {
        teams,
        manages: access.owner || handling.length > 0 || pending.some((docs) => docs.length > 0),
        mine: views(reported.filter((doc) => (doc.createdOn ?? doc.history[0]?.time ?? 0) >= Date.now() - recentMs)),
        linked: views(linked),
        pending: views(active)
      }
    }
    default:
      return { error: 'invalid' }
  }
}
