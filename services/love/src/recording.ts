// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { randomUUID } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { type WorkspaceLoginInfo } from '@hcengineering/account-client'
import { AccountRole, type Ref, type WorkspaceUuid } from '@hcengineering/core'
import type { MeetingMinutes, Room, RoomMetadata } from '@hcengineering/love'
import { Router, type Request, type Response } from 'express'
import {
  type EgressClient,
  EncodedFileOutput,
  EncodedFileType,
  EgressStatus,
  type RoomServiceClient,
  S3Upload,
  type WebhookEvent
} from 'livekit-server-sdk'
import { getRecordingPreset } from './preset'
import config from './config'
import { attendingAccount, canViewRecording, recordingKey } from './recordingAccess'
import type { RecordingStore } from './storage'
import { WorkspaceClient } from './workspaceClient'

type Authenticate = (req: Request) => Promise<WorkspaceLoginInfo | undefined>
type SetMetadata = (room: string, metadata: Partial<RoomMetadata>) => Promise<void>

export function recordingRoutes (
  store: RecordingStore | undefined,
  rooms: RoomServiceClient,
  egress: EgressClient,
  authenticate: Authenticate,
  setMetadata: SetMetadata
): { router: Router, webhook: (event: WebhookEvent) => Promise<void> } {
  const router = Router()
  const starting = new Set<string>()
  const ending = new Set<string>()
  const roomRefs = (roomName: string): [WorkspaceUuid, Ref<Room>] => {
    const parts = roomName.split('_')
    return [parts[0] as WorkspaceUuid, (parts.length > 2 ? parts.at(-1) : '') as Ref<Room>]
  }

  function handle (method: 'get' | 'post', path: string, run: (req: Request, res: Response) => Promise<void>): void {
    router[method](path, (req, res) => {
      void run(req, res).catch(() => {
        if (res.headersSent) res.destroy()
        else res.sendStatus(503)
      })
    })
  }

  const active = async (roomName: string): Promise<boolean> =>
    (await egress.listEgress({ active: true, roomName })).length > 0

  async function roomRequest (
    req: Request,
    res: Response
  ): Promise<
    | {
      roomName: string
      meeting: MeetingMinutes
      workspace: WorkspaceUuid
    }
    | undefined
    > {
    if (store === undefined) {
      res.sendStatus(503)
      return
    }
    const login = await authenticate(req)
    if (login === undefined) {
      res.sendStatus(401)
      return
    }
    const roomName = req.body?.roomName
    if (typeof roomName !== 'string') {
      res.sendStatus(400)
      return
    }
    const [workspace, room] = roomRefs(roomName)
    if (workspace !== login.workspace || (room ?? '') === '') {
      res.sendStatus(404)
      return
    }
    const meeting = await WorkspaceClient.run(workspace, async (client) => await client.activeMeeting(room))
    if (meeting === undefined) {
      res.sendStatus(404)
      return
    }
    const members = await rooms.listParticipants(roomName)
    const attendees = members.map((participant) => attendingAccount(roomName, participant.metadata, config.ApiSecret))
    if (!attendees.includes(login.account)) {
      res.sendStatus(403)
      return
    }
    for (const account of new Set(attendees)) {
      if (account !== undefined) await store.markAttendance(workspace, meeting._id, account)
    }
    return { roomName, meeting, workspace }
  }

  handle('get', '/checkRecordAvailable', async (_req, res) => {
    res.json(store !== undefined)
  })

  handle('post', '/startRecord', async (req, res) => {
    const scope = await roomRequest(req, res)
    if (scope === undefined || store === undefined) return
    const { roomName, workspace, meeting } = scope
    if (starting.has(roomName) || ending.has(roomName)) {
      res.sendStatus(409)
      return
    }
    starting.add(roomName)
    try {
      if (await active(roomName)) {
        res.sendStatus(409)
        return
      }
      const id = randomUUID()
      const startedOn = Date.now()
      const name = 'Meeting-' + new Date(startedOn).toISOString().slice(0, 19).replaceAll(':', '-') + '.mp4'
      await store.save(workspace, meeting._id, { id, name, startedOn, room: roomName, complete: false })
      const s3 = store.config
      const output = new EncodedFileOutput({
        fileType: EncodedFileType.MP4,
        filepath: recordingKey(workspace, meeting._id, id) + '.mp4',
        disableManifest: true,
        output: {
          case: 's3',
          value: new S3Upload({
            endpoint: Number.isInteger(s3.port) ? s3.endpoint + ':' + s3.port : s3.endpoint,
            accessKey: s3.accessKey,
            secret: s3.secretKey,
            region: s3.region ?? 'auto',
            bucket: store.bucket,
            forcePathStyle: true
          })
        }
      })
      await setMetadata(roomName, { recording: true })
      try {
        const result = await egress.startRoomCompositeEgress(
          roomName,
          { file: output },
          {
            layout: 'grid',
            encodingOptions: getRecordingPreset(config.RecordingPreset).preset
          }
        )
        if (result.status === EgressStatus.EGRESS_FAILED || result.status === EgressStatus.EGRESS_ABORTED) {
          throw new Error('Recording could not start')
        }
      } catch {
        await setMetadata(roomName, { recording: false })
        res.sendStatus(503)
        return
      }
      res.sendStatus(202)
    } finally {
      starting.delete(roomName)
    }
  })

  handle('post', '/stopRecord', async (req, res) => {
    const scope = await roomRequest(req, res)
    if (scope === undefined) return
    const { roomName } = scope
    if (starting.has(roomName) || ending.has(roomName)) {
      res.sendStatus(409)
      return
    }
    ending.add(roomName)
    try {
      for (const run of await egress.listEgress({ active: true, roomName })) await egress.stopEgress(run.egressId)
      // The signed end callback clears the banner after actual capture ends.
      res.sendStatus(202)
    } finally {
      ending.delete(roomName)
    }
  })

  async function authorize (
    req: Request,
    res: Response
  ): Promise<
    | {
      workspace: WorkspaceUuid
      meeting: Ref<MeetingMinutes>
    }
    | undefined
    > {
    if (store === undefined) {
      res.sendStatus(404)
      return
    }
    const login = await authenticate(req)
    if (login === undefined) {
      res.sendStatus(401)
      return
    }
    const meeting = req.params.meeting as Ref<MeetingMinutes>
    try {
      recordingKey(login.workspace, meeting, 'validate')
    } catch {
      res.sendStatus(404)
      return
    }
    const allowed = await canViewRecording(
      login.role === AccountRole.Owner,
      login.account,
      async (account) => await store.wasPresent(login.workspace, meeting, account)
    )
    if (!allowed) {
      res.sendStatus(404)
      return
    }
    res.setHeader('Cache-Control', 'private, no-store')
    return { workspace: login.workspace, meeting }
  }

  handle('get', '/recordings/:meeting', async (req, res) => {
    const scope = await authorize(req, res)
    if (scope !== undefined && store !== undefined) res.json(await store.list(scope.workspace, scope.meeting))
  })

  handle('get', '/recordings/:meeting/:id', async (req, res) => {
    const scope = await authorize(req, res)
    if (scope === undefined || store === undefined) return
    const id = req.params.id
    if (!/^[0-9a-f-]{36}$/.test(id)) {
      res.sendStatus(404)
      return
    }
    const { workspace, meeting } = scope
    const recording = await store.details(workspace, meeting, id)
    if (recording?.complete !== true) {
      res.sendStatus(404)
      return
    }
    const file = await store.open(workspace, meeting, id)
    if (file === undefined) {
      res.sendStatus(404)
      return
    }
    if (file.size !== undefined) res.setHeader('Content-Length', file.size)
    res.attachment(recording.name)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    await pipeline(file.stream, res)
  })

  async function webhook (event: WebhookEvent): Promise<void> {
    if (store === undefined) return
    if (event.event === 'participant_joined' && event.room?.name !== undefined && event.participant !== undefined) {
      const roomName = event.room.name
      const account = attendingAccount(roomName, event.participant.metadata, config.ApiSecret)
      if (account === undefined) return
      const [workspace, room] = roomRefs(roomName)
      if (workspace === undefined || room === undefined || (workspace as string) === '' || (room as string) === '') {
        return
      }
      const meeting = await WorkspaceClient.run(workspace, async (client) => await client.activeMeeting(room))
      const occurredOn = Number(event.createdAt) * 1000
      if (meeting !== undefined && (occurredOn === 0 || (meeting.createdOn ?? 0) <= occurredOn + 999)) {
        await store.markAttendance(workspace, meeting._id, account)
      }
    }
    if (event.event !== 'egress_ended' || event.egressInfo === undefined) return
    const run = event.egressInfo
    if (run.status === EgressStatus.EGRESS_COMPLETE) {
      for (const file of run.fileResults) {
        const match = /^([A-Za-z0-9_:-]+)\/([A-Za-z0-9_:-]+)\/([0-9a-f-]{36})\.mp4$/.exec(file.filename)
        if (match === null) continue
        const [, workspace, meeting, id] = match as unknown as [string, WorkspaceUuid, Ref<MeetingMinutes>, string]
        if (roomRefs(run.roomName)[0] !== workspace) continue
        const recording = await store.details(workspace, meeting, id)
        if (recording?.room === run.roomName && !recording.complete) {
          await store.save(workspace, meeting, { ...recording, complete: true })
        }
      }
    }
    if (
      !starting.has(run.roomName) &&
      !(await active(run.roomName)) &&
      (await rooms.listRooms([run.roomName])).length > 0
    ) {
      await setMetadata(run.roomName, { recording: false })
    }
  }

  return { router, webhook }
}
