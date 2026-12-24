// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { callConfirmationId, incomingCallQuery } from './whatsappCalls'
import type { DashboardCardId, DashboardRow } from '@hcengineering/core'

interface Options {
  find: (cls: string, query?: Record<string, unknown>, scopedApplications?: boolean) => Promise<any[]>
  allowed: ReadonlySet<DashboardCardId>
  actor: string
  people: ReadonlySet<string> | undefined
  byEmployee: ReadonlyMap<string, string>
  now: number
  earliest: number
  /** Readable name of a card type (approval breakdown); falls back to the class id. */
  typeName?: (cls: string) => string | undefined
}

const dayMs = 86_400_000
const orderPanel = (id: string): string =>
  '#' + encodeURIComponent(['departments:component:OrderPanel', id, 'departments:class:Order', 'content'].join('|'))
const todoPanel = (id: string, cls: string): string =>
  '#' + encodeURIComponent(['time:component:EditToDo', id, cls, 'content'].join('|'))
const prospectPanel = (id: string): string =>
  '#' + encodeURIComponent(['prospects:component:ProspectPanel', id, 'prospects:class:Prospect', 'content'].join('|'))

export async function dashboardData (options: Options): Promise<Map<DashboardCardId, DashboardRow[]>> {
  const { find, allowed, actor, people, byEmployee, now, earliest } = options
  const result = new Map<DashboardCardId, DashboardRow[]>()
  const visible = (person: string | undefined): boolean =>
    people === undefined || (person !== undefined && people.has(person))
  const push = (id: DashboardCardId, row: DashboardRow): void => {
    if (!allowed.has(id) || !visible(row.person) || row.at < earliest) return
    const rows = result.get(id)
    if (rows === undefined) result.set(id, [row])
    else rows.push(row)
  }
  await Promise.all([
    (async () => {
      if (
        ![...allowed].some(
          (id) => id.includes('Approval') || id === 'approved' || id === 'rejected' || id === 'approvalTime'
        )
      ) {
        return
      }
      const requests = await find('process:class:ApproveRequest', {}, true)
      const cards = await find(
        'card:class:Card',
        { _id: { $in: [...new Set(requests.map((item) => item.card))] } },
        true
      )
      const byCard = new Map(cards.map((card) => [card._id, card]))
      const totals = new Set<string>()
      for (const request of requests) {
        const doc = byCard.get(request.card)
        if (doc === undefined) continue
        const person = byEmployee.get(request.user)
        if (!visible(person)) continue
        const row = {
          id: request._id,
          title: doc.title,
          at: request.doneOn ?? request.createdOn ?? request.modifiedOn,
          person,
          group: options.typeName?.(doc._class) ?? doc._class,
          href: '#' + encodeURIComponent(['card:component:EditCard', doc._id, doc._class, 'content'].join('|'))
        }
        const key = request.group + ':' + (request.approved ?? 'pending')
        if (request.doneOn == null && person === actor) push('mineApproval', row)
        if (totals.has(key)) continue
        totals.add(key)
        if (request.doneOn == null) push('pendingApproval', row)
        else {
          if (request.approved === true) push('approved', row)
          else if (request.approved === false) push('rejected', row)
          if (request.createdOn !== undefined) {
            push('approvalTime', { ...row, value: Math.max(0, request.doneOn - request.createdOn) / 3600000 })
          }
        }
      }
    })(),
    (async () => {
      if (![...allowed].some((id) => id.startsWith('order'))) return
      const prices = new Map(
        allowed.has('orderPaid')
          ? (await find('departments:class:OrderPrice')).map((item) => [item._id, item.paid])
          : []
      )
      for (const order of await find('departments:class:Order')) {
        const row = {
          id: order._id,
          title: [order.number, order.title].filter(Boolean).join(' '),
          href: orderPanel(order._id)
        }
        const stage = order.stages?.[order.current]
        const when = order.createdOn ?? order.modifiedOn
        push('orderNew', { ...row, at: when, person: order.salesOwner })
        if (order.workPriority === 'urgent') push('orderUrgent', { ...row, at: when, person: order.salesOwner })
        if (order.paidOn !== undefined) {
          const amount = Number(String(prices.get(order._id) ?? order.paidAmount ?? '').replace(/[, ]/g, ''))
          if (Number.isFinite(amount)) {
            push('orderPaid', { ...row, at: order.paidOn, person: order.salesOwner, value: amount })
          }
        }
        if (stage === undefined || order.state !== 'active') continue
        const stageRow = {
          ...row,
          at: stage.startedOn ?? when,
          person: stage.assignee ?? order.salesOwner,
          group: stage.name
        }
        push('orderStages', stageRow)
        if (stageRow.person === actor) push('orderMine', stageRow)
        if (
          (stage.status === 'active' || stage.status === 'approval') &&
          stage.startedOn != null &&
          stage.limitDays > 0 &&
          stage.startedOn + stage.limitDays * dayMs < now
        ) {
          push('orderLate', { ...stageRow, at: stage.startedOn + stage.limitDays * dayMs })
        }
      }
    })(),
    (async () => {
      if (!['customerNew', 'mailSent', 'mailReceived', 'cardReview'].some((id) => allowed.has(id as DashboardCardId))) {
        return
      }
      const [customers, mail] = await Promise.all([
        find('prospects:class:Prospect'),
        find('prospects:class:ProspectMail', { sentAt: { $gte: earliest } })
      ])
      const byId = new Map(customers.map((card) => [card._id, card]))
      for (const card of customers) {
        const row = {
          id: card._id,
          title: (card.name ?? '') !== '' ? card.name : card.company,
          href: prospectPanel(card._id),
          at: card.createdOn ?? card.modifiedOn,
          person: card.owner,
          group: [card.country, card.source].filter(Boolean).join(' · ')
        }
        push('customerNew', row)
        if (Array.isArray(card.review) && card.review.length > 0) push('cardReview', row)
      }
      for (const entry of mail) {
        const card = byId.get(entry.attachedTo)
        if (card === undefined) continue
        const row = {
          id: entry._id,
          title: (card.name ?? '') !== '' ? card.name : card.company,
          at: entry.sentAt,
          person: entry.direction === 'outgoing' ? (entry.actor ?? card.owner) : card.owner,
          href: prospectPanel(card._id)
        }
        if (entry.direction === 'outgoing' && entry.delivery === 'sent') push('mailSent', row)
        if (entry.direction === 'incoming') push('mailReceived', row)
      }
    })(),
    (async () => {
      if (!allowed.has('todoDone') && !allowed.has('todoLate') && !allowed.has('employeeRank')) return
      const employeeIds = [...byEmployee].filter(([, account]) => visible(account)).map(([id]) => id)
      if (people !== undefined && employeeIds.length === 0) return
      for (const item of await find('time:class:ToDo', people === undefined ? {} : { user: { $in: employeeIds } })) {
        const row = {
          id: item._id,
          title: item.title,
          at: item.doneOn ?? item.dueDate ?? item.createdOn ?? item.modifiedOn,
          person: byEmployee.get(item.user),
          href: todoPanel(item._id, item._class)
        }
        if (item.doneOn != null) {
          push('todoDone', row)
          push('employeeRank', row)
        } else if (item.dueDate != null && item.dueDate < now && item.auraplexStatus !== 'cancelled') {
          push('todoLate', row)
        }
      }
    })(),
    (async () => {
      if (allowed.has('customerCalls')) {
        for (const call of await find('departments:class:CustomerWork', { kind: 'call', time: { $gte: earliest } })) {
          push('customerCalls', {
            id: call._id,
            title: call.title ?? '',
            at: call.time,
            person: call.actor,
            group: call.outcome
          })
        }
        const incoming = await find('whatsapp:class:Message', {
          ...incomingCallQuery,
          sendOn: { $gte: earliest },
          ...(people === undefined ? {} : { owner: { $in: [...people] } })
        })
        if (incoming.length > 0) {
          const confirmations = new Map(
            (
              await find('departments:class:CustomerWork', {
                kind: 'incoming-call',
                _id: { $in: incoming.map((call) => callConfirmationId(call._id)) }
              })
            ).map((row) => [row._id, row.outcome])
          )
          for (const call of incoming) {
            push('customerCalls', {
              id: call._id,
              title: call.phone,
              at: call.sendOn,
              person: call.owner,
              group: confirmations.get(callConfirmationId(call._id)) ?? 'pending'
            })
          }
        }
      }
      if (!allowed.has('whatsapp')) return
      for (const item of await find('whatsapp:class:Message', {
        sendOn: { $gte: earliest },
        ...(people === undefined ? {} : { owner: { $in: [...people] } })
      })) {
        if (typeof item.wamid === 'string' && item.wamid.startsWith('call:') === true) continue
        push('whatsapp', {
          id: item._id,
          title: item.direction,
          at: item.sendOn,
          person: item.owner,
          group: item.direction
        })
      }
    })()
  ])
  return result
}
