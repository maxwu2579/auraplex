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
import { ConnectMeetingRequest } from '@hcengineering/ai-bot'
import chunter from '@hcengineering/chunter'
import contact, { getName, Person, type SocialIdentityRef } from '@hcengineering/contact'
import core, {
  concatLink,
  Doc,
  Markup,
  MeasureContext,
  PersonId,
  Ref,
  TxCreateDoc,
  TxCUD,
  TxOperations,
  TxProcessor,
  TxUpdateDoc,
  SortingOrder,
  WorkspaceUuid,
  pickPrimarySocialId,
  AccountUuid
} from '@hcengineering/core'
import love, {
  getFreeRoomPlace,
  MeetingMinutes,
  MeetingStatus,
  type MeetingSummary,
  ParticipantInfo,
  Room,
  RoomLanguage,
  TranscriptionStatus
} from '@hcengineering/love'
import { jsonToMarkup, MarkupNodeType } from '@hcengineering/text'

import { markupToMarkdown } from '@hcengineering/text-markdown'
import { markupToJSON } from '@hcengineering/text'
import config from '../config'
import { summarizeMeeting } from '../utils/meetingSummary'

export class LoveController {
  private readonly connectedRooms = new Set<Ref<Room>>()

  private participantsInfo: ParticipantInfo[] = []
  private rooms: Room[] = []
  private readonly socialIdByPerson = new Map<Ref<Person>, PersonId>()
  private meetingMinutes: MeetingMinutes[] = []
  private readonly poll: ReturnType<typeof setInterval>
  private summarizing = false

  constructor (
    private readonly workspace: WorkspaceUuid,
    private readonly ctx: MeasureContext,
    private readonly token: string,
    private readonly client: TxOperations,
    private readonly currentPerson: Person
  ) {
    void this.initData()
    this.poll = setInterval(() => {
      void this.checkConnection().catch(() => this.ctx.error('Meeting connection check failed'))
      void this.checkSummaries().catch(() => this.ctx.error('Meeting summary check failed'))
    }, 10 * 1000)
  }

  close (): void {
    clearInterval(this.poll)
  }

  getIdentity (): { identity: Ref<Person>, name: string } {
    return {
      identity: this.currentPerson._id,
      name: this.currentPerson.name
    }
  }

  txHandler (txes: TxCUD<Doc>[]): void {
    const hierarchy = this.client.getHierarchy()
    for (const etx of txes) {
      if (!hierarchy.isDerived(etx._class, core.class.TxCUD)) continue
      if (etx._class === core.class.TxCreateDoc) {
        if (etx.objectClass === love.class.ParticipantInfo) {
          this.participantsInfo.push(TxProcessor.createDoc2Doc(etx as TxCreateDoc<ParticipantInfo>))
        } else if (etx.objectClass === love.class.Room) {
          this.rooms.push(TxProcessor.createDoc2Doc(etx as TxCreateDoc<Room>))
        }
      } else if (etx._class === core.class.TxRemoveDoc) {
        if (etx.objectClass === love.class.ParticipantInfo) {
          this.participantsInfo = this.participantsInfo.filter((p) => p._id !== etx.objectId)
        } else if (etx.objectClass === love.class.Room) {
          this.rooms = this.rooms.filter((r) => r._id !== etx.objectId)
        }
      } else if (etx._class === core.class.TxUpdateDoc) {
        if (etx.objectClass === love.class.ParticipantInfo) {
          this.participantsInfo = this.participantsInfo.map((p) => {
            if (p._id === etx.objectId) {
              return TxProcessor.updateDoc2Doc(p, etx as TxUpdateDoc<ParticipantInfo>)
            }
            return p
          })
        } else if (etx.objectClass === love.class.Room) {
          this.rooms = this.rooms.map((r) => {
            if (r._id === etx.objectId) {
              return TxProcessor.updateDoc2Doc(r, etx as TxUpdateDoc<Room>)
            }
            return r
          })
        }
      }
    }
  }

  async initData (): Promise<void> {
    this.participantsInfo = await this.client.findAll(love.class.ParticipantInfo, {})
    this.rooms = await this.client.findAll(love.class.Room, {})

    for (const p of this.participantsInfo) {
      if (p.person === this.currentPerson._id) {
        await this.client.remove(p)
      }
    }
  }

  async checkConnection (): Promise<void> {
    if (this.connectedRooms.size === 0) return

    for (const room of this.connectedRooms) {
      const roomParticipants = this.participantsInfo.filter(
        (p) => p.room === room && p.person !== this.currentPerson._id
      )
      if (roomParticipants.length === 0) {
        void this.disconnect(room)
      }
    }
  }

  async connect (request: ConnectMeetingRequest): Promise<void> {
    const room = await this.getRoom(request.roomId)

    if (room === undefined) {
      this.ctx.error('Room not found', request)
      this.connectedRooms.delete(request.roomId)
      return
    }

    this.connectedRooms.add(request.roomId)

    this.ctx.info('Connecting', { room: room.name, roomId: room._id })

    if (request.transcription) {
      await this.requestTranscription(room, request.language)
    }

    await this.createAiParticipant(room)
  }

  async requestTranscription (room: Room, language: RoomLanguage): Promise<void> {
    const roomTokenName = getTokenRoomName(this.workspace, room.name, room._id)
    if (await startTranscription(this.token, roomTokenName, room.name, language)) {
      const meeting = await this.getMeetingMinutes(room)
      if (meeting !== undefined && meeting.summaryRequestedOn === undefined) {
        await this.client.update(meeting, { summaryRequestedOn: Date.now() })
      }
    }
  }

  async disconnect (roomId: Ref<Room>): Promise<void> {
    this.ctx.info('Disconnecting', { roomId })

    const participant = await this.getRoomParticipant(roomId, this.currentPerson._id)
    if (participant !== undefined) {
      await this.client.remove(participant)
    }

    const room = await this.getRoom(roomId)

    if (room !== undefined) {
      await stopTranscription(this.token, getTokenRoomName(this.workspace, room.name, room._id), room.name)
    }

    this.meetingMinutes = this.meetingMinutes.filter((m) => m.attachedTo !== roomId)
    this.connectedRooms.delete(roomId)
  }

  async getSocialId (person: Ref<Person>): Promise<PersonId | undefined> {
    if (!this.socialIdByPerson.has(person)) {
      const identities = await this.client.findAll(contact.class.SocialIdentity, {
        attachedTo: person,
        attachedToClass: contact.class.Person,
        verifiedOn: { $gt: 0 }
      })
      if (identities.length > 0) {
        const id = pickPrimarySocialId(identities)._id
        this.socialIdByPerson.set(person, id)
      }
    }

    const socialId = this.socialIdByPerson.get(person)
    if (socialId === undefined) {
      return
    }

    this.socialIdByPerson.set(person, socialId)

    return socialId
  }

  async processTranscript (text: string, person: Ref<Person>, roomId: Ref<Room>, timestamp?: number): Promise<void> {
    const room = await this.getRoom(roomId)
    if (room === undefined || (timestamp === undefined && (await this.getRoomParticipant(roomId, person)) === undefined)) {
      return
    }

    const socialId = await this.getSocialId(person)
    if (socialId === undefined) return

    // The authenticated worker can finish a buffered segment after its speaker leaves.
    const doc = timestamp === undefined
      ? await this.getMeetingMinutes(room)
      : (await this.client.findAll(love.class.MeetingMinutes, {
        attachedTo: roomId,
        createdOn: { $lte: timestamp },
        $or: [{ status: MeetingStatus.Active }, { meetingEnd: { $gte: timestamp } }]
      }, { sort: { createdOn: SortingOrder.Descending }, limit: 1 }))[0]
    if (doc === undefined) return

    const op = this.client.apply(undefined, undefined, true)

    await op.addCollection(
      chunter.class.ChatMessage,
      core.space.Workspace,
      doc._id,
      doc._class,
      'transcription',
      {
        message: this.transcriptToMarkup(text)
      },
      undefined,
      timestamp,
      socialId
    )
    if (doc.summaryRequestedOn === undefined) await op.update(doc, { summaryRequestedOn: Date.now() })
    await op.commit()
  }

  private async checkSummaries (): Promise<void> {
    if (this.summarizing) return
    this.summarizing = true
    try {
      const now = Date.now()
      const meetings = await this.client.findAll(love.class.MeetingMinutes, {
        status: MeetingStatus.Finished,
        summaryRequestedOn: { $gt: 0 },
        meetingEnd: { $gt: now - 24 * 60 * 60 * 1000, $lte: now - 60 * 1000 }
      })
      for (const meeting of meetings) {
        const transcriptCount = meeting.transcription ?? 0
        const previous = meeting.meetingSummary
        if (previous?.transcriptCount === transcriptCount) continue
        if (transcriptCount === 0 && (meeting.meetingEnd ?? now) > now - 6 * 60 * 1000) continue
        const summary = await this.buildSummary(meeting, transcriptCount)
        await this.client.update(meeting, { meetingSummary: summary })
      }
    } finally {
      this.summarizing = false
    }
  }

  private async buildSummary (meeting: MeetingMinutes, transcriptCount: number): Promise<MeetingSummary> {
    if (transcriptCount === 0) return { state: 'empty', transcriptCount }
    const messages = await this.client.findAll(chunter.class.ChatMessage, {
      attachedTo: meeting._id,
      collection: 'transcription'
    }, { sort: { createdOn: SortingOrder.Ascending, _id: SortingOrder.Ascending } })
    const authors = [...new Set(messages.map((message) => (message.createdBy ?? message.modifiedBy) as SocialIdentityRef))]
    const identities = await this.client.findAll(contact.class.SocialIdentity, { _id: { $in: authors } })
    const people = await this.client.findAll(contact.class.Person, { _id: { $in: identities.map((item) => item.attachedTo) } })
    const peopleById = new Map(people.map((person) => [person._id, getName(this.client.getHierarchy(), person)]))
    const speakers = new Map(identities.map((item) => [item._id as PersonId, peopleById.get(item.attachedTo)]))
    const lines = messages.flatMap((message) => {
      const text = markupToMarkdown(markupToJSON(message.message)).trim()
      if (text === '' || text === '（这段没识别出来）' || text === '(This segment could not be transcribed)') return []
      return [{ speaker: speakers.get(message.createdBy ?? message.modifiedBy) ?? 'Speaker', text }]
    })
    if (lines.length === 0) return { state: 'empty', transcriptCount }
    try {
      const date = new Date((meeting.createdOn ?? Date.now()) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
      const content = await summarizeMeeting(lines, date, {
        url: config.OpenAIBaseUrl,
        allowedOrigins: config.MeetingAiAllowedOrigins,
        key: config.OpenAIKey,
        model: config.MeetingSummaryModel
      })
      return { state: 'ready', transcriptCount, content }
    } catch {
      this.ctx.error('Local meeting summary service returned no valid minutes')
      return { state: 'unavailable', transcriptCount }
    }
  }

  hasActiveConnections (): boolean {
    return this.connectedRooms.size > 0 || this.summarizing
  }

  async getRoom (ref: Ref<Room>): Promise<Room | undefined> {
    return this.rooms.find(({ _id }) => _id === ref) ?? (await this.client.findOne(love.class.Room, { _id: ref }))
  }

  async getRoomParticipant (room: Ref<Room>, person: Ref<Person>): Promise<ParticipantInfo | undefined> {
    return (
      this.participantsInfo.find((p) => p.room === room && p.person === person) ??
      (await this.client.findOne(love.class.ParticipantInfo, { room, person }))
    )
  }

  async getMeetingMinutes (room: Room): Promise<MeetingMinutes | undefined> {
    const doc =
      this.meetingMinutes.find((m) => m.attachedTo === room._id && m.status === MeetingStatus.Active) ??
      (await this.client.findOne(love.class.MeetingMinutes, { attachedTo: room._id, status: MeetingStatus.Active }))

    if (doc === undefined) {
      return undefined
    }

    this.meetingMinutes.push(doc)
    return doc
  }

  async createAiParticipant (room: Room): Promise<Ref<ParticipantInfo>> {
    const participants = await this.client.findAll(love.class.ParticipantInfo, { room: room._id })
    const currentInfo = participants.find((p) => p.person === this.currentPerson._id)

    if (currentInfo !== undefined) return currentInfo._id

    const place = getFreeRoomPlace(room, participants, this.currentPerson._id)
    const x: number = place.x
    const y: number = place.y

    return await this.client.createDoc(love.class.ParticipantInfo, core.space.Workspace, {
      x,
      y,
      room: room._id,
      person: this.currentPerson._id,
      name: this.currentPerson.name,
      account: (this.currentPerson.personUuid as AccountUuid) ?? null,
      sessionId: null
    })
  }

  transcriptToMarkup (transcript: string): Markup {
    return jsonToMarkup({
      type: MarkupNodeType.doc,
      content: [
        {
          type: MarkupNodeType.paragraph,
          content: [
            {
              type: MarkupNodeType.text,
              text: transcript
            }
          ]
        }
      ]
    })
  }
}

function getTokenRoomName (workspace: WorkspaceUuid, roomName: string, roomId: Ref<Room>): string {
  return `${workspace}_${roomName}_${roomId}`
}

async function startTranscription (
  token: string,
  roomTokenName: string,
  roomName: string,
  language: RoomLanguage
): Promise<boolean> {
  try {
    const endpoint = config.LoveEndpoint
    const res = await fetch(concatLink(endpoint, '/transcription'), {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        roomName: roomTokenName,
        room: roomName,
        language,
        transcription: TranscriptionStatus.InProgress
      })
    })
    return res.ok
  } catch (err: any) {
    console.error('Failed to request start transcription', err)
    return false
  }
}

async function stopTranscription (token: string, roomTokenName: string, roomName: string): Promise<boolean> {
  try {
    const endpoint = config.LoveEndpoint
    const res = await fetch(concatLink(endpoint, '/transcription'), {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ roomName: roomTokenName, room: roomName, transcription: TranscriptionStatus.Idle })
    })
    return res.ok
  } catch (err: any) {
    console.error('Failed to request stop transcription', err)
    return false
  }
}
