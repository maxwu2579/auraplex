//
// Copyright © 2024 Hardcore Engineering Inc.
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
//
// See the License for the specific language governing permissions and
// limitations under the License.
//
import {
  getClient as getAccountClientRaw,
  isWorkspaceLoginInfo,
  type AccountClient,
  type WorkspaceLoginInfo
} from '@hcengineering/account-client'
import { createOpenTelemetryMetricsContext, SplitLogger } from '@hcengineering/analytics-service'
import { newMetrics } from '@hcengineering/core'
import { RoomMetadata, TranscriptionStatus } from '@hcengineering/love'
import { setMetadata } from '@hcengineering/platform'
import serverClient from '@hcengineering/server-client'
import { initStatisticsContext, StorageConfiguration } from '@hcengineering/server-core'
import { storageConfigFromEnv } from '@hcengineering/server-storage'
import serverToken, { decodeToken, Token } from '@hcengineering/server-token'
import cors from 'cors'
import express, { type Request } from 'express'
import { IncomingHttpHeaders } from 'http'
import { AccessToken, EgressClient, RoomServiceClient, WebhookReceiver } from 'livekit-server-sdk'
import { join } from 'path'
import { saveLiveKitEgressBilling, updateLiveKitSessions } from './billing'
import config from './config'
import { RecordingStore } from './storage'
import { attendanceMarker } from './recordingAccess'
import { recordingRoutes } from './recording'
import type { S3Config } from '@hcengineering/s3'

const extractToken = (header: IncomingHttpHeaders): string | undefined =>
  /^Bearer (\S+)$/i.exec(header.authorization ?? '')?.[1]

function getAccountClient (token?: string): AccountClient {
  return getAccountClientRaw(config.AccountsURL, token)
}

async function authenticate (req: Request): Promise<WorkspaceLoginInfo | undefined> {
  const token = extractToken(req.headers)
  if (token === undefined) return undefined
  try {
    const decoded = decodeToken(token)
    const login = await getAccountClient(token).getLoginInfoByToken()
    if (isWorkspaceLoginInfo(login) && login.workspace === decoded.workspace && login.account === decoded.account) {
      return login
    }
  } catch {
    return undefined
  }
  return undefined
}

export const main = async (): Promise<void> => {
  setMetadata(serverClient.metadata.Endpoint, config.AccountsURL)
  setMetadata(serverClient.metadata.UserAgent, config.ServiceID)
  setMetadata(serverToken.metadata.Secret, config.Secret)
  setMetadata(serverToken.metadata.Service, 'love')

  const storageConfigs: StorageConfiguration = storageConfigFromEnv()
  const s3StorageConfigs: StorageConfiguration | undefined =
    config.S3StorageConfig !== undefined ? storageConfigFromEnv(config.S3StorageConfig) : undefined

  const ctx = initStatisticsContext('love', {
    factory: () =>
      createOpenTelemetryMetricsContext(
        'love',
        {},
        {},
        newMetrics(),
        new SplitLogger('love', {
          root: join(process.cwd(), 'logs'),
          enableConsole: (process.env.ENABLE_CONSOLE ?? 'true') === 'true'
        })
      )
  })

  const storageConfig = storageConfigs.storages.findLast((p) => p.name === config.StorageProviderName)
  const s3storageConfig =
    storageConfig?.kind === 's3' ? storageConfig : s3StorageConfigs?.storages.findLast((p) => p.kind === 's3')
  const sharedBucket = storageConfigs.storages.some(
    (provider) => provider.kind === 's3' && (provider as S3Config).rootBucket === config.RecordingBucket
  )
  const recordingStore =
    config.RecordingEnabled && config.RecordingBucket !== '' && !sharedBucket && s3storageConfig !== undefined
      ? new RecordingStore(s3storageConfig as S3Config, config.RecordingBucket)
      : undefined
  if (config.RecordingEnabled && recordingStore === undefined) {
    ctx.error('Private meeting recording storage is not configured')
  }

  const app = express()
  const port = config.Port
  app.use(cors())
  app.use(express.raw({ type: 'application/webhook+json' }))
  app.use(express.json())

  const receiver = new WebhookReceiver(config.ApiKey, config.ApiSecret)
  const roomClient = new RoomServiceClient(config.LiveKitHost, config.ApiKey, config.ApiSecret)
  const egressClient = new EgressClient(config.LiveKitHost, config.ApiKey, config.ApiSecret)
  const metadataQueue = new Map<string, Promise<void>>()
  async function setRoomMetadata (roomName: string, changes: Partial<RoomMetadata>): Promise<void> {
    const prior = metadataQueue.get(roomName) ?? Promise.resolve()
    const work = prior
      .catch(() => {})
      .then(async () => {
        await updateMetadata(roomClient, roomName, changes)
      })
    metadataQueue.set(roomName, work)
    try {
      await work
    } finally {
      if (metadataQueue.get(roomName) === work) metadataQueue.delete(roomName)
    }
  }
  const recording = recordingRoutes(recordingStore, roomClient, egressClient, authenticate, setRoomMetadata)
  app.use(recording.router)

  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  app.post('/webhook', async (req, res) => {
    let event
    try {
      event = await receiver.receive(req.body, req.get('Authorization'))
    } catch {
      res.sendStatus(401)
      return
    }
    try {
      await recording.webhook(event)
      if (event.event === 'egress_ended' && event.egressInfo !== undefined) {
        await saveLiveKitEgressBilling(ctx, event.egressInfo).catch(() => {})
      }
      res.sendStatus(200)
    } catch {
      ctx.error('Could not process LiveKit webhook', { event: event.event })
      res.sendStatus(503)
    }
  })

  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  app.post('/getToken', async (req, res) => {
    const roomName = req.body.roomName
    const _id = req.body._id
    const participantName = req.body.participantName

    if (typeof roomName !== 'string' || typeof _id !== 'string' || typeof participantName !== 'string') {
      res.status(400).send()
      return
    }
    if (!hasWorkspaceAccess(roomName, req)) {
      res.status(401).send()
      return
    }
    const token = extractToken(req.headers)
    const account = token === undefined ? undefined : decodeToken(token).account
    if (account === undefined) {
      res.sendStatus(401)
      return
    }
    res.send(await createToken(roomName, _id, participantName, account))
  })

  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  app.post('/transcription', async (req, res) => {
    const roomName = req.body.roomName
    const language = req.body.language
    const transcription = req.body.transcription as TranscriptionStatus

    if (typeof roomName !== 'string') {
      res.status(400).send()
      return
    }

    if (!hasWorkspaceAccess(roomName, req)) {
      res.status(401).send()
      return
    }

    const metadata = language != null ? { transcription, language } : { transcription }
    try {
      await setRoomMetadata(roomName, metadata)
      res.status(200).send()
    } catch (e) {
      console.error(e)
      res.status(500).send()
    }
  })

  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  app.post('/language', async (req, res) => {
    const roomName = req.body.roomName
    const language = req.body.language

    if (typeof roomName !== 'string' || language == null) {
      res.status(400).send()
      return
    }

    if (!hasWorkspaceAccess(roomName, req)) {
      res.status(401).send()
      return
    }

    try {
      await setRoomMetadata(roomName, { language })
      res.send()
    } catch (e) {
      console.error(e)
      res.status(500).send()
    }
  })

  const server = app.listen(port, () => {
    console.log(`Server listening on port ${port}`)
  })

  const shutdown = (): void => {
    server.close(() => process.exit())
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  process.on('uncaughtException', (e) => {
    console.error(e)
  })
  process.on('unhandledRejection', (e) => {
    console.error(e)
  })

  if (config.BillingUrl !== '') {
    setInterval(
      () => {
        void updateLiveKitSessions(ctx).catch((error) => {
          ctx.error('failed to update livekit sessions', { error })
        })
      },
      config.BillingPollInterval * 60 * 1000
    )
    try {
      void updateLiveKitSessions(ctx)
    } catch {}
  }
}

const createToken = async (roomName: string, id: string, participantName: string, account: string): Promise<string> => {
  const at = new AccessToken(config.ApiKey, config.ApiSecret, {
    identity: id,
    name: participantName,
    metadata: attendanceMarker(roomName, account, config.ApiSecret),
    ttl: '10m'
  })
  at.addGrant({ roomJoin: true, room: roomName, canUpdateOwnMetadata: false })
  return await at.toJwt()
}

function hasWorkspaceAccess (roomName: string, req: Request): boolean {
  const workspace = roomName.split('_')[0]
  const token = extractToken(req.headers)
  if (token === undefined) {
    return false
  }

  let decodedToken: Token | undefined
  try {
    decodedToken = decodeToken(token)
  } catch (e) {}

  if (
    decodedToken === undefined ||
    decodedToken.workspace !== workspace ||
    decodedToken.extra?.readonly === 'true' ||
    decodedToken.extra?.guest === 'true'
  ) {
    return false
  }
  return true
}

function parseMetadata (metadata?: string | null): RoomMetadata {
  if (metadata === '' || metadata == null) return {}

  try {
    return JSON.parse(metadata) as RoomMetadata
  } catch (e) {
    return {}
  }
}

async function updateMetadata (
  roomClient: RoomServiceClient,
  roomName: string,
  metadata: Partial<RoomMetadata>
): Promise<void> {
  const room = (await roomClient.listRooms([roomName]))[0]
  const currentMetadata = parseMetadata(room?.metadata)

  await roomClient.updateRoomMetadata(roomName, JSON.stringify({ ...currentMetadata, ...metadata }))
}
