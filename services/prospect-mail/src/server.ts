// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import express, { type NextFunction, type Request, type Response } from 'express'
import { getClient, isWorkspaceLoginInfo } from '@hcengineering/account-client'
import { AccountRole, type AccountUuid, type WorkspaceUuid } from '@hcengineering/core'
import { MailUserError } from './errors'
import { parseDigestSettings, type DigestSettings } from './taskDigest'
import { readWorkOrderMail, type WorkOrderMailRequest } from './workOrderMail'

export interface MailConfig {
  accountsUrl: string
  workspace?: string
  address?: string
  password?: string
}
export interface MailBackend {
  send: (
    workspace: WorkspaceUuid,
    actor: AccountUuid,
    prospectId: string,
    requestId: string,
    subject: string,
    body: string
  ) => Promise<void>
  forward: (
    workspace: WorkspaceUuid,
    actor: AccountUuid,
    prospectId: string,
    replyId: string,
    requestId: string
  ) => Promise<void>
}
export interface TaskMailBackend {
  get: (
    workspace: WorkspaceUuid
  ) => Promise<{ settings: DigestSettings, smtpConfigured: boolean, linkConfigured: boolean }>
  save: (workspace: WorkspaceUuid, settings: DigestSettings) => Promise<void>
  test: (workspace: WorkspaceUuid, actor: AccountUuid) => Promise<void>
}

export interface AutomationBackend {
  access: (workspace: WorkspaceUuid, actor: AccountUuid, role: AccountRole) => Promise<boolean>
  get: (workspace: WorkspaceUuid) => Promise<Record<string, unknown>>
  action: (workspace: WorkspaceUuid, actor: AccountUuid, input: unknown) => Promise<void>
}

export type WorkOrderBackend = (
  workspace: WorkspaceUuid,
  actor: AccountUuid,
  role: AccountRole,
  request: WorkOrderMailRequest
) => Promise<Array<{ name: string, state: string }>>

const requestIdPattern = /^[a-f0-9-]{36}$/i
const objectIdPattern = /^[a-zA-Z0-9:_-]{1,150}$/
export function createApp (
  config: MailConfig,
  backend: MailBackend,
  status: () => Record<string, unknown> = () => ({}),
  resolve?: (workspace: WorkspaceUuid) => Promise<MailConfig>,
  taskMail?: TaskMailBackend,
  automation?: AutomationBackend,
  workOrder?: WorkOrderBackend
): express.Express {
  const app = express()
  app.disable('x-powered-by')
  app.get('/health', (_req, res) => {
    res.json({ ok: true })
  })
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      const authorization = req.get('authorization')
      if (authorization === undefined || !authorization.startsWith('Bearer ')) {
        res.sendStatus(401)
        return
      }
      try {
        const account = getClient(config.accountsUrl, authorization.slice(7))
        const login = await account.getLoginInfoByToken()
        if (
          !isWorkspaceLoginInfo(login) ||
          ![AccountRole.User, AccountRole.Maintainer, AccountRole.Owner, AccountRole.Admin].includes(login.role)
        ) {
          res.sendStatus(403)
          return
        }
        const members = await account.getWorkspaceMembers()
        const member = members.find((entry) => entry.person === login.account)
        if (member === undefined) {
          res.sendStatus(403)
          return
        }
        if (config.workspace !== undefined && config.workspace !== '' && login.workspace !== config.workspace) {
          res.sendStatus(403)
          return
        }
        res.locals.workspace = login.workspace
        res.locals.actor = login.account
        res.locals.role = member.role
        next()
      } catch {
        res.sendStatus(401)
      }
    })()
  })
  app.use('/api', express.json({ limit: '80kb' }))
  const active = async (workspace: WorkspaceUuid): Promise<MailConfig> =>
    resolve === undefined ? config : await resolve(workspace)
  const configured = (config: MailConfig): boolean =>
    config.address !== undefined &&
    config.address !== '' &&
    config.password !== undefined &&
    config.password !== '' &&
    config.workspace !== undefined &&
    config.workspace !== ''
  app.get('/api/status', (_req, res) => {
    void active(res.locals.workspace)
      .then((value) => {
        res.json({ ...status(), configured: configured(value), address: configured(value) ? value.address : undefined })
      })
      .catch(() => res.sendStatus(503))
  })
  if (taskMail !== undefined) {
    app.use('/api/task-mail', (_req, res, next) => {
      if (res.locals.role !== AccountRole.Owner && res.locals.role !== AccountRole.Maintainer) {
        res.sendStatus(403)
        return
      }
      if (config.workspace === undefined || res.locals.workspace !== config.workspace) {
        res.sendStatus(503)
        return
      }
      next()
    })
    app.get('/api/task-mail', (_req, res) => {
      void taskMail
        .get(res.locals.workspace)
        .then((state) => {
          res.set('Cache-Control', 'no-store').json(state)
        })
        .catch(() => res.sendStatus(503))
    })
    app.post('/api/task-mail', (req, res) => {
      const settings = parseDigestSettings(req.body)
      if (settings === undefined) {
        res.sendStatus(400)
        return
      }
      void taskMail
        .save(res.locals.workspace, settings)
        .then(() => res.json({ ok: true }))
        .catch(() => res.sendStatus(503))
    })
    app.post('/api/task-mail/test', (_req, res) => {
      void taskMail
        .test(res.locals.workspace, res.locals.actor)
        .then(() => res.json({ ok: true }))
        .catch(() => res.sendStatus(503))
    })
  }
  if (automation !== undefined) {
    app.use('/api/mail-automation', (_req, res, next) => {
      if (config.workspace === undefined || res.locals.workspace !== config.workspace) {
        res.sendStatus(503)
        return
      }
      void automation
        .access(res.locals.workspace, res.locals.actor, res.locals.role)
        .then((allowed) => {
          if (allowed) next()
          else res.sendStatus(403)
        })
        .catch(() => res.sendStatus(503))
    })
    app.get('/api/mail-automation', (_req, res) => {
      void automation
        .get(res.locals.workspace)
        .then((state) => {
          res.set('Cache-Control', 'no-store').json(state)
        })
        .catch(() => res.sendStatus(503))
    })
    app.post('/api/mail-automation', (req, res) => {
      void automation
        .action(res.locals.workspace, res.locals.actor, req.body)
        .then(() => res.json({ ok: true }))
        .catch((err) => res.sendStatus(err instanceof MailUserError ? 400 : 503))
    })
  }
  if (workOrder !== undefined) {
    app.post('/api/work-order', (req, res) => {
      void (async () => {
        const request = readWorkOrderMail(req.body)
        if (request === undefined) {
          res.sendStatus(400)
          return
        }
        if (!configured(await active(res.locals.workspace))) {
          res.status(503).json({ error: request.zh ? '公司邮箱还没有设置' : 'The company mailbox is not set up' })
          return
        }
        res.json({ to: await workOrder(res.locals.workspace, res.locals.actor, res.locals.role, request) })
      })().catch((err) => {
        if (err instanceof MailUserError) res.status(400).json({ error: err.message })
        else res.sendStatus(503)
      })
    })
  }
  app.post('/api/send', (req, res) => {
    void (async () => {
      if (!configured(await active(res.locals.workspace))) {
        res.status(503).json({ error: '邮件未配置' })
        return
      }
      const { prospectId, requestId, subject, body } = req.body ?? {}
      if (
        typeof prospectId !== 'string' ||
        !objectIdPattern.test(prospectId) ||
        typeof requestId !== 'string' ||
        !requestIdPattern.test(requestId) ||
        typeof subject !== 'string' ||
        subject.trim() === '' ||
        subject.length > 200 ||
        /[\r\n]/.test(subject) ||
        typeof body !== 'string' ||
        body.trim() === '' ||
        body.length > 30000
      ) {
        res.status(400).json({ error: '邮件内容无效' })
        return
      }
      try {
        await backend.send(res.locals.workspace, res.locals.actor, prospectId, requestId, subject.trim(), body)
        res.json({ ok: true })
      } catch (err) {
        if (err instanceof MailUserError) res.status(400).json({ error: err.message })
        else {
          res.status(409).json({ error: '发送没完成或结果不确定，请先到 Gmail 的“已发送”里看看，再在发送记录里标记。' })
        }
      }
    })()
  })
  app.post('/api/forward', (req, res) => {
    void (async () => {
      if (!configured(await active(res.locals.workspace))) {
        res.status(503).json({ error: '邮件未配置' })
        return
      }
      const { prospectId, replyId, requestId } = req.body ?? {}
      if (
        typeof prospectId !== 'string' ||
        !objectIdPattern.test(prospectId) ||
        typeof replyId !== 'string' ||
        !objectIdPattern.test(replyId) ||
        typeof requestId !== 'string' ||
        !requestIdPattern.test(requestId)
      ) {
        res.status(400).json({ error: '转发请求无效' })
        return
      }
      try {
        await backend.forward(res.locals.workspace, res.locals.actor, prospectId, replyId, requestId)
        res.json({ ok: true })
      } catch (err) {
        if (err instanceof MailUserError) res.status(400).json({ error: err.message })
        else res.status(409).json({ error: '转发没完成或结果不确定，请先到 Gmail 的“已发送”里看看。' })
      }
    })()
  })
  app.use((_error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(400).json({ error: '请求无效' })
  })
  return app
}
