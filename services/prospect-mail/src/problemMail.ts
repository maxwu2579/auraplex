// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { AccountUuid, TxOperations } from '@hcengineering/core'
import contact, { formatName } from '@hcengineering/contact'
import departments, { problemLink, problemNoticeText, problemRecentMs } from '@hcengineering/departments'
import type { ScheduledRecords } from './scheduledRecords'
import type { SendTaskMail } from './taskReminders'

export async function sendProblemMail (
  client: TxOperations,
  records: Pick<ScheduledRecords, 'claim'>,
  send: SendTaskMail,
  owners: () => Promise<AccountUuid[]>,
  workspace: string,
  front: string | undefined,
  now: number,
  onFailure: (channel: string) => void
): Promise<void> {
  const threshold = now - problemRecentMs
  const problems = await client.findAll(departments.class.Problem, { modifiedOn: { $gte: threshold } })
  let fallback: AccountUuid[] | undefined
  for (const problem of problems) {
    const person = await client.findOne(contact.class.Person, { personUuid: problem.reporter })
    const reporter = person === undefined ? String(problem.reporter) : formatName(person.name)
    const link = (front?.replace(/\/+$/, '') ?? '') + problemLink(workspace, problem._id)
    for (const [index, event] of problem.history.entries()) {
      if (event.time < threshold) continue
      if (event.notifyOwners === true) fallback ??= await owners()
      const to = new Set([...event.recipients, ...(event.notifyOwners === true ? (fallback ?? []) : [])])
      const cc = new Set(event.informed?.filter((person) => !to.has(person)) ?? [])
      const text = problemNoticeText(problem, event, reporter) + '\n' + link
      for (const recipient of new Set([...to, ...cc])) {
        try {
          const date = new Date(event.time).toISOString().slice(0, 10)
          if (!(await records.claim('problem-mail', date, problem._id, String(index), recipient))) continue
          const subject = 'Auraplex · ' + problem.number + (cc.has(recipient) ? ' · 知会 / FYI' : '')
          await send(recipient, subject, text)
        } catch {
          onFailure('problem-mail')
        }
      }
    }
  }
}
