// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { randomInt, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { Integration } from '@hcengineering/account-client'
import contact, {
  type Channel,
  type Contact,
  type Employee,
  type PersonSpace,
  formatName
} from '@hcengineering/contact'
import core, {
  matchesWhatsappEvent,
  reserveWhatsappReply,
  type AccountUuid,
  type AttachedDoc,
  type Class,
  type Doc,
  type Ref,
  type Space,
  type TxOperations,
  type WhatsappCondition,
  type WhatsappReservation
} from '@hcengineering/core'
import notification, { type DocNotifyContext } from '@hcengineering/notification'
import whatsapp, { type WhatsappMessage, isReplyWindowOpen } from '@hcengineering/whatsapp'
import { MetaProvider } from './graph'
import { runtimeConfig } from './serviceSettings'
import { sessionName, WahaClient } from './waha'
import { stableId, type WorkspaceReceiver } from './workspaceClient'
import type { Config } from './config'
import type { ConnectionStore } from './integrations'
import type { IncomingMessage } from './webhook'

interface Rule extends Doc {
  enabled: boolean
  trigger: { kind: string }
  condition: WhatsappCondition & { department?: string }
  action: { kind: 'waReply' | 'notify' | 'todo', title: string, dueDays?: number }
}
interface Run extends Doc {
  rule: string
  target: string
  targetClass: string
  label: string
  key: string
  at: number
  result: 'done' | 'skipped' | 'failed'
  reason?: string
  recipients?: AccountUuid[]
}
interface Work extends Doc {
  kind: string
  customer?: string
  assignee?: AccountUuid
  revision?: string
  reservations?: WhatsappReservation[]
}
interface Team extends Doc {
  parent?: Ref<Team>
  'departments:mixin:DepartmentAccess'?: {
    archived?: boolean
    administrators?: AccountUuid[]
    supervisors?: AccountUuid[]
    employees?: AccountUuid[]
    readers?: AccountUuid[]
  }
}
interface Holiday extends Doc {
  date: { year: number, month: number, day: number }
  department: Ref<Team>
}
const holidayClass = 'hr:class:PublicHoliday' as Ref<Class<Holiday>>
const headDepartment = 'hr:ids:Head' as Ref<Team>

interface Event {
  client: TxOperations
  incoming: IncomingMessage
  entry: Integration
  message: WhatsappMessage
  channel: Channel
  customer: Contact
  employee: Employee
  assigned: Employee
}

const ruleClass = 'departments:class:OrderRule' as Ref<Class<Rule>>
const runClass = 'departments:class:RuleRun' as Ref<Class<Run>>
const workClass = 'departments:class:CustomerWork' as Ref<Class<Work>>
const departmentClass = 'hr:class:Department' as Ref<Class<Team>>
const todoClass = 'time:class:ToDo' as Ref<
Class<
AttachedDoc & {
  user: Ref<Employee>
  title: string
  description: string
  dueDate: number
  doneOn: null
  workslots: number
  visibility: string
  priority: number
  rank: string
}
>
>
const governor = 'whatsapp:automation-reservations' as Ref<Work>
const momentOf = (item: WhatsappMessage): number => item.createdOn ?? item.modifiedOn
const reservedId = (rule: string, id: string): Ref<Run> => stableId<Run>('rule-run', rule, id)

export function canTriggerAutomation (incoming: IncomingMessage): boolean {
  return (
    incoming.outgoing !== true &&
    incoming.historical !== true &&
    !incoming.wamid.startsWith('call:') &&
    /^\d+(?:@lid)?$/.test(incoming.phone)
  )
}

function dueDate (now: number, days: number): number {
  const date = new Date(now + 8 * 3600_000)
  for (let left = days; left > 0;) {
    date.setUTCDate(date.getUTCDate() + 1)
    const day = date.getUTCDay()
    if (day !== 0 && day !== 6) left--
  }
  date.setUTCHours(23, 59, 59, 999)
  return date.getTime() - 8 * 3600_000
}

export class WhatsappAutomation {
  constructor (
    private readonly config: Config,
    private readonly store: ConnectionStore,
    private readonly receiver: Pick<WorkspaceReceiver, 'receive'>
  ) {}

  async run (
    client: TxOperations,
    entry: Integration,
    incoming: IncomingMessage,
    id: Ref<WhatsappMessage>
  ): Promise<void> {
    if (!canTriggerAutomation(incoming) || entry.workspaceUuid == null || !client.getHierarchy().hasClass(ruleClass)) {
      return
    }
    const message = await client.findOne(whatsapp.class.Message, { _id: id, direction: 'incoming' })
    if (message?.owner === undefined) return
    const [rules, reply, hours] = await Promise.all([
      client.findAll(ruleClass, { enabled: true }),
      this.store.automaticReply(entry.workspaceUuid, message.owner),
      this.store.automationHours(entry.workspaceUuid)
    ])
    const candidates = rules.filter(
      (rule) => rule.trigger?.kind === 'waMessage' && (rule.createdOn ?? 0) <= momentOf(message)
    )
    if (reply?.enabled === true) {
      candidates.push({
        _id: stableId<Rule>('personal-after-hours', message.owner),
        condition: { waSchedule: 'offHours' },
        action: { kind: 'waReply', title: reply.text }
      } as unknown as Rule)
    }
    if (candidates.length === 0) return
    const [employee, channel, teams] = await Promise.all([
      client.findOne(contact.mixin.Employee, { active: true, personUuid: message.owner }),
      client.findOne(contact.class.Channel, { _id: message.attachedTo as Ref<Channel> }),
      client.findAll(departmentClass, {})
    ])
    if (employee === undefined || channel === undefined) return
    const [customer, assignment] = await Promise.all([
      client.findOne(contact.class.Contact, { _id: channel.attachedTo as Ref<Contact> }),
      client.findOne(workClass, { kind: 'assignment', customer: channel.attachedTo })
    ])
    if (customer === undefined) return
    const assigned =
      assignment?.assignee === undefined
        ? employee
        : ((await client.findOne(contact.mixin.Employee, { active: true, personUuid: assignment.assignee })) ??
          employee)
    const teamIds = new Set(
      teams.flatMap((team) => {
        const values = team['departments:mixin:DepartmentAccess']
        return values != null &&
          values.archived !== true &&
          [values.administrators, values.supervisors, values.employees, values.readers].some(
            (members) => members?.includes(message.owner as AccountUuid) === true
          )
          ? [team._id]
          : []
      })
    )
    const calendar =
      candidates.some((rule) => rule.condition.waSchedule !== undefined) &&
      (await this.isHoliday(client, teams, teamIds, message.sendOn))
    const first = candidates.some((rule) => rule.condition.waNew === true)
      ? (
          await client.findAll(
            whatsapp.class.Message,
            {
              owner: message.owner,
              phone: message.phone,
              phoneNumberId: message.phoneNumberId,
              direction: 'incoming',
              wamid: { $like: '%' }
            },
            { sort: { sendOn: 1, createdOn: 1, _id: 1 }, projection: { _id: 1, wamid: 1 } }
          )
        ).find((item) => item.wamid?.startsWith('call:') !== true)?._id === message._id
      : false
    const event = { client, entry, incoming, message, channel, customer, employee, assigned }
    await Promise.all(
      candidates
        .filter(
          (rule) =>
            (rule.condition.department === undefined || teamIds.has(rule.condition.department as Ref<Team>)) &&
            matchesWhatsappEvent(rule.condition, {
              text: incoming.content,
              first,
              hours,
              at: message.sendOn,
              holiday: calendar
            })
        )
        .map(async (rule) => {
          await this.apply(event, rule)
        })
    )
  }

  private async isHoliday (
    client: TxOperations,
    teams: Team[],
    employeeTeams: Set<Ref<Team>>,
    at: number
  ): Promise<boolean> {
    if (!client.getHierarchy().hasClass(holidayClass)) return false
    const departments = new Set([headDepartment])
    const byId = new Map(teams.map((team) => [team._id, team]))
    for (const team of employeeTeams) {
      let id: Ref<Team> | undefined = team
      while (id !== undefined && !departments.has(id)) {
        departments.add(id)
        id = byId.get(id)?.parent
      }
    }
    const local = new Date(at + 8 * 3600_000)
    const day = { year: local.getUTCFullYear(), month: local.getUTCMonth(), day: local.getUTCDate() }
    const holidays = await client.findAll(holidayClass, { department: { $in: [...departments] } })
    return holidays.some(({ date }) => date?.year === day.year && date.month === day.month && date.day === day.day)
  }

  private async apply (event: Event, rule: Rule): Promise<void> {
    const { client, message, channel, customer, employee, assigned } = event
    const id = reservedId(rule._id, message._id)
    if ((await client.findOne(runClass, { _id: id })) !== undefined) return
    const text = rule.action.title
      .replace(/\{(客户名|客户|customer|员工名|employee)\}/g, (_, name: string) =>
        ['员工名', 'employee'].includes(name) ? formatName(employee.name) : formatName(customer.name)
      )
      .trim()
      .slice(0, 500)
    const data: Omit<Run, keyof Doc> = {
      rule: rule._id,
      target: message._id,
      targetClass: message._class,
      label: 'WhatsApp · ' + formatName(customer.name),
      key: 'waMessage|' + message._id,
      at: Date.now(),
      result: 'done'
    }
    if (rule.action.kind === 'waReply') {
      if (text === '' || !/^\d+$/.test(message.phone)) {
        await this.log(client, id, { ...data, result: 'skipped', reason: '号码或内容无效 / Invalid recipient or text' })
        return
      }
      // Delay before taking capacity so concurrent rules cannot bunch reserved sends.
      await delay(randomInt(3000, 8001))
      let sent = false
      try {
        sent = await this.send(event, text, async () => await this.reserve(event, rule, id, data))
        if (!sent) return
      } catch {
        // A provider timeout can mean the send reached WhatsApp. Keep the reservation and never retry it.
      }
      const run = await client.findOne(runClass, { _id: id })
      const outcome: Pick<Run, 'result' | 'reason'> = sent
        ? { result: 'done', reason: '' }
        : { result: 'failed', reason: '发送未确认 / Send could not be confirmed' }
      if (run === undefined) await this.log(client, id, { ...data, ...outcome })
      else if (run.result !== 'skipped') await client.update(run, outcome)
      return
    }
    const ops = client.apply(id, 'whatsapp-action')
    ops.notMatch(runClass, { _id: id })
    if (assigned.personUuid === undefined) return
    data.recipients = [assigned.personUuid]
    if (rule.action.kind === 'todo') {
      await ops.addCollection(todoClass, 'time:space:ToDos' as Ref<Space>, customer._id, customer._class, 'ruleTodos', {
        user: assigned._id,
        title: text,
        description: '',
        dueDate: dueDate(data.at, rule.action.dueDays ?? 1),
        doneOn: null,
        workslots: 0,
        visibility: 'private',
        priority: 3,
        rank: '0|hzzzzz:'
      })
    } else {
      const space = (await client.findOne(contact.class.PersonSpace, { person: assigned._id })) as
        PersonSpace | undefined
      if (space === undefined || !space.private || !space.members.includes(assigned.personUuid)) {
        await this.log(client, id, { ...data, result: 'skipped', reason: '找不到通知收件人 / Recipient unavailable' })
        return
      }
      const existing = await client.findOne(notification.class.DocNotifyContext, {
        user: assigned.personUuid,
        objectId: channel._id
      })
      const context = existing?._id ?? stableId<DocNotifyContext>('context', channel._id, assigned.personUuid)
      if (existing === undefined) {
        ops.notMatch(notification.class.DocNotifyContext, { _id: context })
        await ops.createDoc(
          notification.class.DocNotifyContext,
          space._id,
          {
            user: assigned.personUuid,
            objectId: channel._id,
            objectClass: channel._class,
            objectSpace: channel.space,
            hidden: false,
            isPinned: false,
            lastUpdateTimestamp: data.at
          },
          context
        )
      } else {
        await ops.update(existing, {
          hidden: false,
          lastUpdateTimestamp: Math.max(existing.lastUpdateTimestamp ?? 0, data.at)
        })
      }
      await ops.createDoc(notification.class.CommonInboxNotification, space._id, {
        user: assigned.personUuid,
        objectId: channel._id,
        objectClass: channel._class,
        docNotifyContext: context,
        isViewed: false,
        archived: false,
        header: whatsapp.string.AutomationNotice,
        headerIcon: contact.icon.Whatsapp,
        messageHtml: JSON.stringify({
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
        })
      })
    }
    await ops.createDoc(runClass, core.space.Workspace, data, id)
    if (!(await ops.commit()).result && (await client.findOne(runClass, { _id: id })) === undefined) {
      throw new Error('WhatsApp automation transaction could not be saved')
    }
  }

  private async log (client: TxOperations, id: Ref<Run>, data: Omit<Run, keyof Doc>): Promise<void> {
    const action = client.apply(id, 'whatsapp-rule-log')
    action.notMatch(runClass, { _id: id })
    await action.createDoc(runClass, core.space.Workspace, data, id)
    if (!(await action.commit()).result && (await client.findOne(runClass, { _id: id })) === undefined) {
      throw new Error('Could not save rule run')
    }
  }

  private async reserve (event: Event, rule: Rule, id: Ref<Run>, data: Omit<Run, keyof Doc>): Promise<boolean> {
    const { client, message, entry } = event
    const digits: string = (entry.data?.wahaPhone ?? entry.data?.displayPhone ?? message.phoneNumberId).replace(
      /\D/g,
      ''
    )
    const phone = digits !== '' ? digits : message.phoneNumberId
    for (let attempt = 0; attempt < 12; attempt++) {
      if ((await client.findOne(runClass, { _id: id })) !== undefined) return false
      const state = await client.findOne(workClass, { _id: governor })
      const result = reserveWhatsappReply(state?.reservations ?? [], {
        phone,
        customer: message.phone,
        rule: rule._id,
        at: Date.now()
      })
      if ('block' in result) {
        await this.log(client, id, {
          ...data,
          result: 'skipped',
          reason:
            result.block === 'cooldown'
              ? '超过上限：12 小时内已回复 / Limit: already replied within 12 hours'
              : '超过上限：每小时最多 30 条 / Limit: 30 replies per hour'
        })
        return false
      }
      const ops = client.apply(governor, 'whatsapp-reply-limit')
      ops.notMatch(runClass, { _id: id })
      const values = { revision: randomUUID(), reservations: result.history }
      if (state === undefined) {
        ops.notMatch(workClass, { _id: governor })
        await ops.createDoc(workClass, core.space.Workspace, { kind: 'whatsapp-reservations', ...values }, governor)
      } else {
        ops.match(workClass, { _id: governor, revision: state.revision })
        await ops.update(state, values)
      }
      await ops.createDoc(
        runClass,
        core.space.Workspace,
        { ...data, result: 'failed', reason: '发送未确认 / Send could not be confirmed' },
        id
      )
      if ((await ops.commit()).result) return true
    }
    throw new Error('Could not reserve a WhatsApp auto-reply')
  }

  private async send (event: Event, text: string, reserve: () => Promise<boolean>): Promise<boolean> {
    const { client, entry, message, incoming } = event
    const workspace = entry.workspaceUuid
    if (workspace == null) throw new Error('Missing workspace')
    const fresh = await this.store.get(workspace, entry.socialId)
    if (fresh === undefined) throw new Error('Connection removed')
    let wamid: string | undefined
    if (incoming.session !== undefined) {
      const session = sessionName(workspace, entry.socialId)
      if (
        incoming.session !== session ||
        fresh.data?.wahaSession !== session ||
        fresh.data?.wahaStatus !== 'WORKING' ||
        fresh.data?.wahaPhone !== message.phoneNumberId
      ) {
        throw new Error('Connection changed')
      }
      const settings = runtimeConfig(this.config, await this.store.serviceSettings(workspace))
      let reserved = false
      wamid = await this.store.wahaRequest(fresh, settings, fetch, async (scoped) => {
        // wahaRequest can refresh an explicitly rejected key and retry once.
        if (!reserved) reserved = await reserve()
        return reserved ? await new WahaClient(scoped, fetch).send(session, message.phone, text) : undefined
      })
    } else {
      if (
        fresh.data?.phoneNumberId !== message.phoneNumberId ||
        !isReplyWindowOpen(message.sendOn, Date.now(), this.config.replyWindowMs)
      ) {
        throw new Error('Reply window closed')
      }
      const token = await this.store.accessToken(fresh)
      if (!(await reserve())) return false
      wamid = await new MetaProvider(this.config, this.store, fetch).send(
        {
          workspace,
          socialId: fresh.socialId,
          phoneNumberId: message.phoneNumberId,
          token
        },
        message.phone,
        text
      )
    }
    if (wamid === undefined) return false
    await this.receiver.receive(client, fresh, {
      ...incoming,
      wamid,
      content: text,
      outgoing: true,
      automatic: true,
      timestamp: Date.now()
    })
    return true
  }
}
