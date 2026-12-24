// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { createHash } from 'crypto'
import contact, { formatName } from '@hcengineering/contact'
import core, { AccountRole, SocialIdType, type AccountUuid, type Ref, type TxOperations } from '@hcengineering/core'
import departments, {
  workOrderHtml,
  workOrderKindName,
  type WorkOrder,
  type WorkOrderMail
} from '@hcengineering/departments'
import type { Transporter } from 'nodemailer'
import { MailUserError } from './errors'
import { prospectDepartments } from './prospectPermissions'

export interface WorkOrderMailRequest {
  id: string
  requestId: string
  people: AccountUuid[]
  emails: string[]
  message: string
  zh: boolean
}

const emailPattern = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/
const maxRecipients = 10

export function readWorkOrderMail (value: any): WorkOrderMailRequest | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const { id, requestId, people, emails, message, zh } = value
  if (
    typeof id !== 'string' ||
    !/^[a-zA-Z0-9:_-]{1,150}$/.test(id) ||
    typeof requestId !== 'string' ||
    !/^[a-f0-9-]{36}$/i.test(requestId)
  ) {
    return undefined
  }
  if (!Array.isArray(people) || !people.every((it) => typeof it === 'string' && it.length <= 100)) return undefined
  if (
    !Array.isArray(emails) ||
    !emails.every((it) => typeof it === 'string' && it.length <= 200 && emailPattern.test(it))
  ) {
    return undefined
  }
  if (typeof message !== 'string' || message.length > 3000 || typeof zh !== 'boolean') return undefined
  const count = people.length + emails.length
  return count === 0 || count > maxRecipients
    ? undefined
    : { id, requestId, people, emails, message: message.trim(), zh }
}

/** Sends the work order as a PDF, to each person separately. Nothing is ever sent again on its own. */
export async function sendWorkOrder (
  client: TxOperations,
  transport: Pick<Transporter, 'sendMail'>,
  address: string,
  pdf: (html: string) => Promise<Buffer>,
  actor: AccountUuid,
  role: AccountRole,
  request: WorkOrderMailRequest,
  now = Date.now()
): Promise<Array<{ name: string, state: string }>> {
  const L = (zh: string, en: string): string => (request.zh ? zh : en)
  const id = ('work-order-mail-' + createHash('sha256').update(request.requestId).digest('hex')) as Ref<WorkOrderMail>
  const result = (mail: WorkOrderMail): Array<{ name: string, state: string }> =>
    mail.to.map(({ name, state }) => ({ name, state }))
  const before = await client.findOne(departments.class.WorkOrderMail, { _id: id })
  if (before !== undefined) return result(before)

  const item = await client.findOne(departments.class.WorkOrder, { _id: request.id as Ref<WorkOrder> })
  if (item === undefined) throw new MailUserError(L('找不到这张工作单', 'This work order no longer exists'))
  const admin = role === AccountRole.Owner || role === AccountRole.Maintainer
  if (
    !admin &&
    item.actor !== actor &&
    item.assignee !== actor &&
    !(await prospectDepartments(client)).some((team) => !team.archived && team.administrators?.includes(actor))
  ) {
    throw new MailUserError(
      L('只有建单人、负责人和管理员可以发送', 'Only its author, the person in charge and admins can send it')
    )
  }

  const to: WorkOrderMail['to'] = []
  const add = (name: string, email: string): void => {
    if (!to.some((it) => it.email.toLowerCase() === email.toLowerCase())) to.push({ name, email, state: 'sending' })
  }
  for (const uuid of request.people) {
    const person = await client.findOne(contact.class.Person, { personUuid: uuid })
    const social =
      person === undefined
        ? undefined
        : (
            await client.findAll(contact.class.SocialIdentity, {
              attachedTo: person._id,
              type: SocialIdType.EMAIL,
              verifiedOn: { $gt: 0 },
              isDeleted: { $ne: true }
            })
          )[0]?.value
    const name = person === undefined ? '' : formatName(person.name)
    if (social === undefined || !emailPattern.test(social)) {
      throw new MailUserError(
        L(
          `${name !== '' ? name : '这个同事'} 没有验证过的邮箱，什么都还没发`,
          `${name !== '' ? name : 'This person'} has no verified email. Nothing was sent.`
        )
      )
    }
    add(name, social)
  }
  for (const email of request.emails) add(email, email)

  const [media, assignee] = await Promise.all([
    client.findAll(departments.class.WorkOrderMedia, { workOrder: item._id }),
    client.findOne(contact.class.Person, { personUuid: item.assignee })
  ])
  const html = workOrderHtml(item, media, {
    zh: request.zh,
    assignee: assignee === undefined ? '' : formatName(assignee.name)
  })
  const file = await pdf(html).catch(() => {
    throw new MailUserError(
      L(
        '现在做不出 PDF，什么都还没发，请等一下再试',
        'The PDF could not be made. Nothing was sent, please try again later.'
      )
    )
  })

  const ops = client.apply('work-order-mail:' + item._id)
  // The sheet in the PDF is the one that is stored now.
  ops.match(departments.class.WorkOrder, { _id: item._id, modifiedOn: item.modifiedOn })
  ops.notMatch(departments.class.WorkOrderMail, { _id: id })
  await ops.createDoc(
    departments.class.WorkOrderMail,
    core.space.Workspace,
    { workOrder: item._id, actor, at: now, to, pdf: true },
    id
  )
  if (!(await ops.commit()).result) {
    throw new MailUserError(
      L(
        '工作单刚被改过，什么都还没发，请再按一次发送',
        'The work order was just changed. Nothing was sent, please press send again.'
      )
    )
  }

  const subject = `${L('工作单', 'Work order')} ${item.number} · ${item.title}`.replace(/[\r\n]+/g, ' ')
  const text = [
    request.message,
    `${L('工作单', 'Work order')} ${item.number}`,
    `${L('类型', 'Type')}: ${workOrderKindName(item.kind, request.zh)}`,
    `${L('客户', 'Customer')}: ${item.customer}`,
    item.signature === null ? L('还没有签名', 'Not signed yet') : `${L('已签名', 'Signed by')}: ${item.signature.name}`,
    L('详细内容在附件的 PDF。', 'The details are in the attached PDF.')
  ]
    .filter((it) => it !== '')
    .join('\n')
  for (const [index, person] of to.entries()) {
    try {
      await transport.sendMail({
        from: address,
        to: person.email,
        subject,
        text,
        messageId: `<${request.requestId}.${index}@auraplex.local>`,
        attachments: [{ filename: `${item.number}.pdf`, content: file, contentType: 'application/pdf' }]
      })
      person.state = 'sent'
    } catch (err) {
      // Only a refusal, or never having reached the mail server, means it did not go out. A connection that broke later may have delivered it.
      const { responseCode, code } = (err ?? {}) as { responseCode?: number, code?: string }
      person.state =
        (responseCode ?? 0) >= 400 || ['EDNS', 'ENOTFOUND', 'ECONNREFUSED', 'EAUTH'].includes(code ?? '')
          ? 'failed'
          : 'uncertain'
    }
    const mail = await client.findOne(departments.class.WorkOrderMail, { _id: id })
    if (mail !== undefined) await client.update(mail, { to: to.map((it) => ({ ...it })) })
  }
  return to.map(({ name, state }) => ({ name, state }))
}
