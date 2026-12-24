// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import type { MeetingMinutes, MeetingRecording } from '@hcengineering/love'
import type { Ref, WorkspaceUuid } from '@hcengineering/core'
import { S3Service, type S3Config } from '@hcengineering/s3'
import { recordingKey } from './recordingAccess'

export interface PrivateRecording extends MeetingRecording {
  room: string
  complete: boolean
}

export class RecordingStore {
  private readonly s3: S3Service

  constructor (
    readonly config: S3Config,
    readonly bucket: string
  ) {
    this.s3 = new S3Service({ ...config, forcePathStyle: true, allowPresign: 'false' })
  }

  private async get (key: string): Promise<{ stream: Readable, size?: number } | undefined> {
    try {
      const response = await this.s3.client.getObject({ Bucket: this.bucket, Key: key })
      if (response.Body === undefined) return undefined
      return {
        stream: Readable.fromWeb(response.Body.transformToWebStream() as ReadableStream<Uint8Array>),
        size: response.ContentLength
      }
    } catch (err: any) {
      if (err?.$metadata?.httpStatusCode === 404) return undefined
      throw err
    }
  }

  async save (workspace: WorkspaceUuid, meeting: Ref<MeetingMinutes>, recording: PrivateRecording): Promise<void> {
    const key = recordingKey(workspace, meeting, recording.id)
    await this.s3.client.putObject({
      Bucket: this.bucket,
      Key: key + '.json',
      Body: JSON.stringify(recording),
      ContentType: 'application/json'
    })
  }

  async details (
    workspace: WorkspaceUuid,
    meeting: Ref<MeetingMinutes>,
    id: string
  ): Promise<PrivateRecording | undefined> {
    const stored = await this.get(recordingKey(workspace, meeting, id) + '.json')
    if (stored === undefined) return undefined
    let body = ''
    for await (const chunk of stored.stream) {
      body += String(chunk)
      if (body.length > 8000) throw new Error('Invalid recording metadata')
    }
    const recording = JSON.parse(body) as PrivateRecording
    return recording.id === id ? recording : undefined
  }

  async list (workspace: WorkspaceUuid, meeting: Ref<MeetingMinutes>): Promise<MeetingRecording[]> {
    const prefix = recordingKey(workspace, meeting, 'index').slice(0, -5)
    const rows: MeetingRecording[] = []
    let cursor: string | undefined
    do {
      const page = await this.s3.client.listObjectsV2({
        Bucket: this.bucket,
        Prefix: prefix,
        ContinuationToken: cursor
      })
      for (const item of page.Contents ?? []) {
        const id = item.Key?.slice(prefix.length)
        if (id === undefined || !/^[0-9a-f-]{36}\.json$/.test(id)) continue
        const recording = await this.details(workspace, meeting, id.slice(0, -5))
        if (recording?.complete === true) {
          rows.push({ id: recording.id, name: recording.name, startedOn: recording.startedOn })
        }
      }
      cursor = page.NextContinuationToken
    } while (cursor !== undefined)
    return rows.sort((a, b) => b.startedOn - a.startedOn)
  }

  async markAttendance (workspace: WorkspaceUuid, meeting: Ref<MeetingMinutes>, account: string): Promise<void> {
    await this.s3.client.putObject({
      Bucket: this.bucket,
      Key: recordingKey(workspace, meeting, 'attendee-' + account),
      Body: '1'
    })
  }

  async wasPresent (workspace: WorkspaceUuid, meeting: Ref<MeetingMinutes>, account: string): Promise<boolean> {
    try {
      await this.s3.client.headObject({
        Bucket: this.bucket,
        Key: recordingKey(workspace, meeting, 'attendee-' + account)
      })
      return true
    } catch (err: any) {
      if (err?.$metadata?.httpStatusCode === 404) return false
      throw err
    }
  }

  async open (
    workspace: WorkspaceUuid,
    meeting: Ref<MeetingMinutes>,
    id: string
  ): Promise<{ stream: Readable, size?: number } | undefined> {
    return await this.get(recordingKey(workspace, meeting, id) + '.mp4')
  }
}
