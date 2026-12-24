// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { setTimeout as delay } from 'node:timers/promises'
import { AccountRole, type WorkspaceUuid } from '@hcengineering/core'
import type { Express, Response } from 'express'
import type { Config } from './config'
import type { ConnectionStore } from './integrations'
import { WahaClient, sessionName } from './waha'
import { applyProfile, profileTemplate, withWahaControlKey } from './wahaProfile'
import { FeatureError, invalid, supports, unsupported, wahaEngine } from './wahaFeatures'

export interface WahaAdminContext {
  app: Express
  store: ConnectionStore
  request: typeof fetch
  workspaceConfig: (workspace: WorkspaceUuid) => Promise<Config>
  employeeName: (workspace: WorkspaceUuid, socialId: string) => Promise<string>
  audit: (res: Response, action: string) => Promise<void>
}

export function wahaFailure (res: Response, err: unknown): void {
  if (err instanceof FeatureError) res.status(err.status).json({ code: err.code })
  else res.status(503).json({ code: 'Unavailable' })
}

export async function workspaceBindings (
  store: ConnectionStore,
  workspace: WorkspaceUuid
): Promise<Awaited<ReturnType<ConnectionStore['list']>>> {
  return (await store.list(workspace)).filter(
    (entry) => entry.workspaceUuid === workspace && entry.data?.wahaSession === sessionName(workspace, entry.socialId)
  )
}

export function safeSessionStatus (status: unknown): string {
  const value = String(status ?? '')
  return ['WORKING', 'SCAN_QR_CODE', 'STARTING', 'STOPPED', 'FAILED', 'PASSKEY_CONFIRMATION_REQUIRED'].includes(value)
    ? value
    : 'UNKNOWN'
}

export function canScreenshot (status: unknown): boolean {
  return ['SCAN_QR_CODE', 'STARTING', 'FAILED', 'STOPPED', 'PASSKEY_CONFIRMATION_REQUIRED'].includes(String(status))
}

export function maskedPhone (phone: unknown): string | undefined {
  return typeof phone === 'string' && /^\d{5,20}$/.test(phone) ? '•••• ' + phone.slice(-4) : undefined
}

type Binding = Awaited<ReturnType<typeof workspaceBindings>>[number]
interface Job {
  done: boolean
  total: number
  results: Array<{ phone?: string, outcome: 'ok' | 'failed' | 'unsupported' }>
  startedAt: number
}

class WorkspaceJobs {
  private readonly jobs = new Map<string, Job>()

  get (key: string): Job | undefined {
    return this.jobs.get(key)
  }

  start (key: string, entries: Binding[], apply: (entry: Binding) => Promise<void>, interval = 2000): Job {
    if (this.jobs.get(key)?.done === false) throw new FeatureError(409, 'JobInProgress')
    if (this.jobs.size >= 250) {
      for (const [id, job] of this.jobs) if (job.done && Date.now() - job.startedAt > 60 * 60_000) this.jobs.delete(id)
      if (this.jobs.size >= 250 && !this.jobs.has(key)) throw new FeatureError(429, 'TooFast')
    }
    const job: Job = { done: false, total: entries.length, results: [], startedAt: Date.now() }
    this.jobs.set(key, job)
    void (async () => {
      for (const [i, entry] of entries.entries()) {
        if (i > 0) await delay(interval)
        let outcome: Job['results'][number]['outcome'] = 'ok'
        try {
          await apply(entry)
        } catch (err) {
          outcome = err instanceof FeatureError && err.code === 'Unsupported' ? 'unsupported' : 'failed'
        }
        job.results.push({ phone: maskedPhone(entry.data?.wahaPhone), outcome })
      }
      job.done = true
    })()
    return job
  }
}

export function registerWahaAdmin ({
  app,
  store,
  request,
  workspaceConfig,
  employeeName,
  audit
}: WahaAdminContext): void {
  const jobs = new WorkspaceJobs()
  app.get('/api/waha-profile-template', (_req, res) => {
    if (res.locals.role !== AccountRole.Owner) {
      res.status(403).json({ code: 'Forbidden' })
      return
    }
    void (async () => {
      const workspace = res.locals.workspace as WorkspaceUuid
      const [bindings, settings, config] = await Promise.all([
        workspaceBindings(store, workspace),
        store.serviceSettings(workspace, 'profile-template'),
        workspaceConfig(workspace)
      ])
      const engine = await wahaEngine(new WahaClient(config, request), workspace + ':profile')
      res.json({ template: settings.companyProfile, count: bindings.length, available: supports(engine, 'profile') })
    })().catch((err) => {
      wahaFailure(res, err)
    })
  })
  app.post('/api/waha-profile-template', (req, res) => {
    if (res.locals.role !== AccountRole.Owner) {
      res.status(403).json({ code: 'Forbidden' })
      return
    }
    void (async () => {
      const workspace = res.locals.workspace as WorkspaceUuid
      const value = profileTemplate(req.body)
      await store.saveServiceSettings(workspace, { companyProfile: value }, new Set(), 'profile-template')
      await audit(res, 'updated WhatsApp company profile template')
      res.json({ template: value })
    })().catch((err) => {
      wahaFailure(res, err)
    })
  })
  app.get('/api/waha-profile-bulk', (_req, res) => {
    if (res.locals.role !== AccountRole.Owner) {
      res.status(403).json({ code: 'Forbidden' })
      return
    }
    res.json({ job: jobs.get(res.locals.workspace + ':profile') })
  })
  app.post('/api/waha-profile-bulk', (req, res) => {
    if (res.locals.role !== AccountRole.Owner) {
      res.status(403).json({ code: 'Forbidden' })
      return
    }
    void (async () => {
      const workspace = res.locals.workspace as WorkspaceUuid
      const [entries, config, settings] = await Promise.all([
        workspaceBindings(store, workspace),
        workspaceConfig(workspace),
        store.serviceSettings(workspace, 'profile-template')
      ])
      if (entries.length === 0 || req.body?.count !== entries.length) throw new FeatureError(409, 'BindingsChanged')
      if (jobs.get(workspace + ':lifecycle')?.done === false) throw new FeatureError(409, 'JobInProgress')
      const template = settings.companyProfile
      if (template === undefined) throw new FeatureError(400, 'InvalidParameters')
      const api = new WahaClient(config, request)
      if (!supports(await wahaEngine(api, workspace + ':profile'), 'profile')) return unsupported()
      const job = jobs.start(workspace + ':profile', entries, async (entry) => {
        const current = await store.get(workspace, entry.socialId)
        const session = sessionName(workspace, entry.socialId)
        if (current?.data?.wahaSession !== session || current.data.wahaStatus !== 'WORKING') {
          throw new FeatureError(409, 'NotConnected')
        }
        await store.wahaRequest(current, config, request, async (scoped) => {
          await applyProfile(
            new WahaClient(scoped, request),
            session,
            template,
            await employeeName(workspace, entry.socialId)
          )
        })
        await audit(res, 'applied WhatsApp company profile · ' + (maskedPhone(current.data.wahaPhone) ?? 'unpaired'))
      })
      res.json({ job })
    })().catch((err) => {
      wahaFailure(res, err)
    })
  })
  app.get('/api/waha-sessions-bulk', (_req, res) => {
    if (res.locals.role !== AccountRole.Owner) {
      res.status(403).json({ code: 'Forbidden' })
      return
    }
    void (async () => {
      const workspace = res.locals.workspace as WorkspaceUuid
      const [entries, config] = await Promise.all([workspaceBindings(store, workspace), workspaceConfig(workspace)])
      const engine = await wahaEngine(new WahaClient(config, request), workspace + ':lifecycle')
      res.json({
        count: entries.length,
        available: supports(engine, 'sessionLifecycle'),
        job: jobs.get(workspace + ':lifecycle')
      })
    })().catch((err) => {
      wahaFailure(res, err)
    })
  })
  app.post('/api/waha-sessions-bulk', (req, res) => {
    if (res.locals.role !== AccountRole.Owner) {
      res.status(403).json({ code: 'Forbidden' })
      return
    }
    void (async () => {
      const { action, count } = req.body ?? {}
      if (action !== 'start' && action !== 'stop') return invalid()
      const workspace = res.locals.workspace as WorkspaceUuid
      const [entries, config] = await Promise.all([workspaceBindings(store, workspace), workspaceConfig(workspace)])
      if (entries.length === 0 || count !== entries.length) throw new FeatureError(409, 'BindingsChanged')
      const api = new WahaClient(config, request)
      if (!supports(await wahaEngine(api, workspace + ':lifecycle'), 'sessionLifecycle')) return unsupported()
      if (jobs.get(workspace + ':profile')?.done === false) throw new FeatureError(409, 'JobInProgress')
      const job = jobs.start(workspace + ':lifecycle', entries, async (entry) => {
        const current = await store.get(workspace, entry.socialId)
        const session = sessionName(workspace, entry.socialId)
        if (current?.data?.wahaSession !== session) throw new FeatureError(409, 'NotConnected')
        const phone = maskedPhone(current.data.wahaPhone) ?? 'unpaired'
        const label = 'WhatsApp session ' + action + ' · ' + phone
        try {
          const result = await withWahaControlKey(
            config,
            request,
            session,
            async (scoped) =>
              await scoped.feature<{ status?: string }>('/api/sessions/' + session + '/' + action, 'POST', {}, true)
          )
          const remote = safeSessionStatus(result?.status ?? (await api.status(session))?.status)
          if (remote !== 'UNKNOWN') await store.updateWaha(session, remote)
          await audit(res, label + ' · success')
        } catch (err) {
          await audit(res, label + ' · failed')
          throw err
        }
      })
      res.json({ job })
    })().catch((err) => {
      wahaFailure(res, err)
    })
  })
  app.get('/api/waha-service-status', (_req, res) => {
    if (res.locals.role !== AccountRole.Owner) {
      res.status(403).json({ code: 'Forbidden' })
      return
    }
    void (async () => {
      const workspace = res.locals.workspace as WorkspaceUuid
      const api = new WahaClient(await workspaceConfig(workspace), request)
      const [health, metadata, status, bindings] = await Promise.all([
        api
          .optionalFeature<{ status?: string }>('/health')
          .then(async (result) => result ?? (await api.optionalFeature<{ message?: string }>('/ping')))
          .catch(() => undefined),
        api.optionalFeature<{ version?: string, engine?: string }>('/api/server/version').catch(() => undefined),
        api.optionalFeature<{ uptime?: number }>('/api/server/status').catch(() => undefined),
        workspaceBindings(store, workspace)
      ])
      const version = String(metadata?.version ?? '')
      const engine = String(metadata?.engine ?? '').toUpperCase()
      await audit(res, 'checked WAHA service status')
      res.json({
        healthy:
          (health as { status?: string } | undefined)?.status === 'ok' ||
          (health as { message?: string } | undefined)?.message === 'pong',
        version: /^(?:[0-9]+(?:[.][0-9]+){1,3}(?:[-+][A-Za-z0-9.-]{1,35})?|mock)$/.test(version) ? version : undefined,
        engine: ['NOWEB', 'GOWS', 'WEBJS', 'WPP', 'MOCK'].includes(engine) ? engine : undefined,
        uptime:
          typeof status?.uptime === 'number' && Number.isFinite(status.uptime) && status.uptime >= 0
            ? status.uptime
            : undefined,
        sessions: bindings.map((entry) => ({
          phone: maskedPhone(entry.data?.wahaPhone),
          status: safeSessionStatus(entry.data?.wahaStatus)
        })),
        checkedAt: Date.now()
      })
    })().catch((err) => {
      wahaFailure(res, err)
    })
  })
}
