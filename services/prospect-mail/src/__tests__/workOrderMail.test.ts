// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { AccountRole } from '@hcengineering/core'
import { MailUserError } from '../errors'
import { readWorkOrderMail, sendWorkOrder } from '../workOrderMail'

const requestId = '11111111-2222-3333-4444-555555555555'
const request = (extra: any = {}): any => ({
  id: 'w1',
  requestId,
  people: [],
  emails: ['a@example.com'],
  message: '',
  zh: false,
  ...extra
})

function fake (extra: any = {}): any {
  const item = {
    _id: 'w1',
    number: 'WO-0001',
    title: 'Fix <b>',
    kind: 'repair',
    customer: 'Fake',
    contact: '',
    phone: '',
    address: '',
    orderNumber: '',
    date: 1,
    work: 'x',
    parts: [],
    showPhotos: false,
    signature: null,
    voided: [],
    actor: 'author',
    assignee: 'worker',
    modifiedOn: 7,
    ...extra
  }
  const mails: any[] = []
  const client = {
    getHierarchy: () => ({ hasMixin: () => false }),
    findOne: jest.fn(async (cls: string, query: any) =>
      cls.endsWith(':WorkOrder')
        ? item
        : cls.endsWith(':WorkOrderMail')
          ? mails.find((it) => it._id === query._id)
          : query.personUuid === 'known'
            ? { _id: 'p', name: 'Lee,Fake' }
            : query.personUuid === 'nomail'
              ? { _id: 'q', name: 'No,Mail' }
              : undefined
    ),
    findAll: jest.fn(async (cls: string, query: any) =>
      cls.endsWith('SocialIdentity') && query.attachedTo === 'p' ? [{ value: 'lee@example.com' }] : []
    ),
    update: jest.fn(async (doc: any, change: any) => Object.assign(doc, change)),
    apply: () => ({
      match: () => {},
      notMatch: () => {},
      createDoc: async (_c: any, _s: any, data: any, _id: string) => mails.push({ _id, ...data }),
      commit: async () => ({ result: true })
    })
  }
  return {
    client,
    mails,
    transport: { sendMail: jest.fn(async (_mail: any) => ({})) },
    pdf: jest.fn(async () => Buffer.from('pdf'))
  }
}
const send = async (it: any, actor = 'author', value = request(), role = AccountRole.User): Promise<any> =>
  await sendWorkOrder(it.client, it.transport, 'office@example.com', it.pdf, actor as any, role, value, 5)

test('requests are checked', () => {
  expect(readWorkOrderMail(request())).toBeDefined()
  for (const bad of [
    { emails: [] },
    { emails: ['a@b.com, c@d.com'] },
    { emails: ['a'] },
    { emails: ['x@y.zz\nBcc: b@c.dd'] },
    { requestId: '1' },
    { emails: Array(11).fill('a@b.cc') }
  ]) {
    expect(readWorkOrderMail(request(bad))).toBeUndefined()
  }
})

test('each person gets their own mail with the PDF, and the same request never sends twice', async () => {
  const it = fake()
  const value = request({ people: ['known'], emails: ['a@example.com', 'LEE@example.com'] })
  expect(await send(it, 'worker', value)).toEqual([
    { name: expect.stringContaining('Lee'), state: 'sent' },
    { name: 'a@example.com', state: 'sent' }
  ])
  expect(it.transport.sendMail.mock.calls.map(([mail]: any) => mail.to)).toEqual(['lee@example.com', 'a@example.com'])
  expect(it.transport.sendMail.mock.calls[0][0].attachments[0]).toMatchObject({
    filename: 'WO-0001.pdf',
    contentType: 'application/pdf'
  })
  expect(it.pdf.mock.calls[0][0]).toContain('Fix &lt;b&gt;')
  await send(it, 'worker', value)
  expect(it.transport.sendMail).toHaveBeenCalledTimes(2)
  expect(it.mails[0]).toMatchObject({ workOrder: 'w1', actor: 'worker', at: 5 })
})

test('nothing is sent by strangers, to people without email, or without the PDF', async () => {
  const it = fake()
  await expect(send(it, 'stranger')).rejects.toThrow(MailUserError)
  await expect(send(it, 'author', request({ people: ['nomail'] }))).rejects.toThrow('no verified email')
  it.pdf.mockRejectedValueOnce(new Error('down'))
  await expect(send(it)).rejects.toThrow(MailUserError)
  expect(it.transport.sendMail).not.toHaveBeenCalled()
  expect(it.mails).toHaveLength(0)
  await send(it, 'stranger', request(), AccountRole.Owner)
  expect(it.transport.sendMail).toHaveBeenCalledTimes(1)
})

test('a refusal is told apart from an unclear result', async () => {
  const it = fake()
  it.transport.sendMail
    .mockRejectedValueOnce(Object.assign(new Error('no such user'), { responseCode: 550 }))
    .mockRejectedValueOnce(new Error('socket closed'))
    .mockRejectedValueOnce(Object.assign(new Error('no server'), { code: 'EDNS' }))
  expect(
    (await send(it, 'author', request({ emails: ['a@example.com', 'b@example.com', 'c@example.com'] }))).map(
      (row: any) => row.state
    )
  ).toEqual(['failed', 'uncertain', 'failed'])
  expect(it.mails[0].to.map((row: any) => row.state)).toEqual(['failed', 'uncertain', 'failed'])
})
