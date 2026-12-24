// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { SortingOrder, type Ref, systemAccountUuid, TxOperations, type WorkspaceUuid } from '@hcengineering/core'
import love, { MeetingStatus, type MeetingMinutes, type Room } from '@hcengineering/love'
import { generateToken } from '@hcengineering/server-token'
import { getClient } from './client'

export class WorkspaceClient {
  static async run<T>(workspace: WorkspaceUuid, work: (client: WorkspaceClient) => Promise<T>): Promise<T> {
    const token = generateToken(systemAccountUuid, workspace, { service: 'love' })
    const raw = await getClient(token)
    const client = new WorkspaceClient(new TxOperations(raw, core.account.System))
    try {
      return await work(client)
    } finally {
      await raw.close()
    }
  }

  private constructor (private readonly client: TxOperations) {}

  async activeMeeting (room: Ref<Room>): Promise<MeetingMinutes | undefined> {
    return (
      await this.client.findAll(
        love.class.MeetingMinutes,
        {
          attachedTo: room,
          status: MeetingStatus.Active
        },
        { limit: 1, sort: { createdOn: SortingOrder.Descending } }
      )
    )[0]
  }
}
