// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { AccountRole, type WorkspaceUuid } from '@hcengineering/core'
import type { Express, Response } from 'express'
import type { Config } from './config'
import type { ConnectionStore } from './integrations'
import { WahaClient, sessionName } from './waha'
import { FeatureError } from './wahaFeatures'

export interface WahaAdminContext {
  app: Express
  store: ConnectionStore
  request: typeof fetch
  workspaceConfig: (workspace: WorkspaceUuid) => Promise<Config>
  audit: (res: Response, action: string) => Promise<void>
}

export function wahaFailure (res: Response, err: unknown): void {
  if (err instanceof FeatureError) res.status(err.status).json({ code: err.code })
  else res.status(503).json({ code: 'Unavailable' })
}

export async function workspaceBindings (store: ConnectionStore, workspace: WorkspaceUuid): Promise<Awaited<ReturnType<ConnectionStore['list']>>> {
  return (await store.list(workspace)).filter((entry) =>
    entry.workspaceUuid === workspace && entry.data?.wahaSession === sessionName(workspace, entry.socialId))
}

export function safeSessionStatus (status: unknown): string {
  const value = String(status ?? '')
  return ['WORKING', 'SCAN_QR_CODE', 'STARTING', 'STOPPED', 'FAILED', 'PASSKEY_CONFIRMATION_REQUIRED'].includes(value) ? value : 'UNKNOWN'
}

export function maskedPhone (phone: unknown): string | undefined {
  return typeof phone === 'string' && /^\d{5,20}$/.test(phone) ? '•••• ' + phone.slice(-4) : undefined
}

export function registerWahaAdmin ({ app, store, request, workspaceConfig, audit }: WahaAdminContext): void {
  app.get('/api/waha-service-status', (_req, res) => {
    if (res.locals.role !== AccountRole.Owner) { res.status(403).json({ code: 'Forbidden' }); return }
    void (async () => {
      const workspace = res.locals.workspace as WorkspaceUuid
      const api = new WahaClient(await workspaceConfig(workspace), request)
      const [health, metadata, status, bindings] = await Promise.all([
        api.optionalFeature<{ status?: string }>('/health').then(async (result) =>
          result ?? await api.optionalFeature<{ message?: string }>('/ping')).catch(() => undefined),
        api.optionalFeature<{ version?: string, engine?: string }>('/api/server/version').catch(() => undefined),
        api.optionalFeature<{ uptime?: number }>('/api/server/status').catch(() => undefined),
        workspaceBindings(store, workspace)
      ])
      const version = String(metadata?.version ?? '')
      const engine = String(metadata?.engine ?? '').toUpperCase()
      await audit(res, 'checked WAHA service status')
      res.json({
        healthy: health !== undefined && (('status' in health && health.status === 'ok') || ('message' in health && health.message === 'pong')),
        version: /^(?:[0-9]+(?:[.][0-9]+){1,3}(?:[-+][A-Za-z0-9.-]{1,35})?|mock)$/.test(version) ? version : undefined,
        engine: ['NOWEB', 'GOWS', 'WEBJS', 'WPP', 'MOCK'].includes(engine) ? engine : undefined,
        uptime: typeof status?.uptime === 'number' && Number.isFinite(status.uptime) && status.uptime >= 0 ? status.uptime : undefined,
        sessions: bindings.map((entry) => ({ phone: maskedPhone(entry.data?.wahaPhone), status: safeSessionStatus(entry.data?.wahaStatus) })),
        checkedAt: Date.now()
      })
    })().catch((err) => wahaFailure(res, err))
  })
}
