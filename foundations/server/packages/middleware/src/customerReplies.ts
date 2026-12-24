// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
export interface CustomerReply {
  customer: string
  cls: string
  name: string
  company?: string
  message: string
  at: number
  source: 'mail' | 'whatsapp'
}

interface Options {
  find: (cls: string, query?: Record<string, unknown>) => Promise<any[]>
  actor: string
  owner: boolean
  teams: Array<{ members: Set<string>, managers: string[], prospects: boolean }>
  employees: Set<string>
  mail: boolean
  whatsapp: boolean
}

export async function unownedReplies (options: Options): Promise<CustomerReply[]> {
  const { find, owner, teams, actor, employees } = options
  const related = teams.filter((team) => team.managers.includes(actor))
  if (!owner && related.length === 0) return []
  const assignments = await find('departments:class:CustomerWork', { kind: 'assignment' })
  const assigned = new Map(assignments.map((entry) => [entry.customer, entry.assignee]))
  const activeOwner = (id: unknown): boolean =>
    typeof id === 'string' && employees.has(id) && teams.some((team) => team.members.has(id))
  const results: CustomerReply[] = []
  if (options.mail && (owner || related.some((team) => team.prospects))) {
    const [cards, mail] = await Promise.all([
      find('prospects:class:Prospect'),
      find('prospects:class:ProspectMail', { direction: 'incoming' })
    ])
    const eligible = new Map(
      cards
        .filter(
          (card) =>
            !activeOwner(card.owner) &&
            !employees.has(assigned.get(card._id)) &&
            !['bounced', 'do-not-send'].includes(card.status === 'converted' ? card.mailStatus : card.status)
        )
        .map((card) => [card._id, card])
    )
    for (const entry of mail) {
      const card = eligible.get(entry.attachedTo)
      if (card === undefined) continue
      if (
        !owner &&
        card.owner != null &&
        teams.some((team) => team.members.has(card.owner)) &&
        !related.some((team) => team.members.has(card.owner))
      ) {
        continue
      }
      results.push({
        customer: card._id,
        cls: card._class,
        name: card.name,
        company: card.company,
        source: 'mail',
        message: String(entry.body ?? entry.subject ?? '')
          .split(/\r?\n/)[0]
          .slice(0, 240),
        at: entry.sentAt
      })
    }
  }
  if (options.whatsapp) {
    const messages = await find('whatsapp:class:Message', { direction: 'incoming' })
    const relevant = messages.filter(
      (item) =>
        (owner || related.some((team) => team.members.has(item.owner))) &&
        typeof item.wamid === 'string' &&
        item.wamid.startsWith('call:') !== true
    )
    const channels = await find('contact:class:Channel', {
      _id: { $in: [...new Set(relevant.map((item) => item.attachedTo))] }
    })
    const byChannel = new Map(channels.map((channel) => [channel._id, channel]))
    const customers = await find('contact:class:Contact', {
      _id: { $in: [...new Set(channels.map((item) => item.attachedTo))] }
    })
    const byCustomer = new Map(customers.map((item) => [item._id, item]))
    for (const item of relevant) {
      const contact = byCustomer.get(byChannel.get(item.attachedTo)?.attachedTo)
      if (contact === undefined || employees.has(assigned.get(contact._id))) continue
      results.push({
        customer: contact._id,
        cls: contact._class,
        name: contact.name,
        source: 'whatsapp',
        message: String(item.content ?? '')
          .split(/\r?\n/)[0]
          .slice(0, 240),
        at: item.sendOn
      })
    }
  }
  const latest = new Map<string, CustomerReply>()
  for (const row of results.sort((a, b) => b.at - a.at)) if (!latest.has(row.customer)) latest.set(row.customer, row)
  return [...latest.values()]
}

export function replyDue (now: number, days = 2): number {
  const day = 86400000
  const offset = 8 * 3600000
  let midnight = Math.floor((now + offset) / day) * day
  let workdays = 0
  while (workdays < days) {
    midnight += day
    const weekday = new Date(midnight).getUTCDay()
    if (weekday > 0 && weekday < 6) workdays++
  }
  return midnight + day - offset - 1
}
