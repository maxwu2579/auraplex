//
// Copyright © 2026 Auraplex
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

import { recordWhatsappExchange } from './audit'
import contact, { type Channel, type PersonSpace } from '@hcengineering/contact'
import core, { type Ref, type Tx, type TxCUD, type TxOperations, type WorkspaceUuid } from '@hcengineering/core'
import whatsapp, { isValidTemplateParameter, type WhatsappMessage } from '@hcengineering/whatsapp'
import type { Config } from './config'
import type { ConnectionStore } from './integrations'
import type { WorkspaceReceiver } from './workspaceClient'
import { normalizePhone } from './webhook'
import { MetaProvider, SendError } from './graph'
import { runtimeConfig } from './serviceSettings'
import { FeatureError } from './wahaFeatures'
import { withinNewChatQuota } from './wahaQuota'
import { WahaClient, sessionName } from './waha'

export function outgoingMessageId (tx: Tx): Ref<WhatsappMessage> | undefined {
  const cud = tx as TxCUD<WhatsappMessage>
  if (
    (tx._class === core.class.TxCreateDoc || tx._class === core.class.TxUpdateDoc) &&
    cud.objectClass === whatsapp.class.Message
  ) {
    return cud.objectId
  }
  return undefined
}

function validTemplate (message: WhatsappMessage): boolean {
  const parameters = message.templateParameters ?? []
  return (
    typeof message.templateName === 'string' &&
    /^[a-z0-9_]{1,512}$/.test(message.templateName) &&
    typeof message.templateLanguage === 'string' &&
    /^[A-Za-z_]{2,15}$/.test(message.templateLanguage) &&
    Array.isArray(parameters) &&
    parameters.length <= 20 &&
    parameters.every((value) => typeof value === 'string' && isValidTemplateParameter(value))
  )
}

export class OutgoingService {
  private timer: NodeJS.Timeout | undefined
  private scanning: Promise<void> | undefined
  private stopped = false
  private recoveryErrorReported = false
  private readonly active = new Set<Promise<void>>()

  constructor (
    private readonly store: ConnectionStore,
    private readonly receiver: Pick<WorkspaceReceiver, 'getClient'>,
    private readonly config: Config,
    private readonly request: typeof fetch = fetch
  ) {}

  start (): void {
    this.timer = setInterval(() => {
      this.scheduleRecovery()
    }, 30000)
    this.scheduleRecovery()
  }

  private scheduleRecovery (): void {
    if (this.stopped || this.scanning !== undefined) return
    this.scanning = this.recover()
      .catch(() => {
        if (!this.recoveryErrorReported) console.error('WhatsApp pending message recovery is temporarily unavailable')
        this.recoveryErrorReported = true
      })
      .finally(() => {
        this.scanning = undefined
      })
  }

  async handle (workspace: WorkspaceUuid, id: Ref<WhatsappMessage>): Promise<void> {
    if (this.stopped) return
    const task = this.process(workspace, id)
    this.active.add(task)
    try {
      await task
    } finally {
      this.active.delete(task)
    }
  }

  private async process (workspace: WorkspaceUuid, id: Ref<WhatsappMessage>): Promise<void> {
    const client = await this.receiver.getClient(workspace)
    const message = await client.findOne(whatsapp.class.Message, { _id: id, direction: 'outgoing', status: 'pending' })
    if (message !== undefined) await this.deliver(client, workspace, message)
  }

  async deliver (client: TxOperations, workspace: WorkspaceUuid, message: WhatsappMessage): Promise<void> {
    const claim = client.apply('whatsapp-send')
    claim.match(whatsapp.class.Message, { _id: message._id, direction: 'outgoing', status: 'pending' })
    await claim.update(message, { status: 'sending', attemptOn: Date.now() })
    if (!(await claim.commit()).result) return
    let wamid: string | undefined
    let failure: SendError | undefined
    try {
      const employee =
        message.owner === undefined
          ? undefined
          : await client.findOne(contact.mixin.Employee, { personUuid: message.owner, active: true })
      const space = await client.findOne(contact.class.PersonSpace, { _id: message.space as Ref<PersonSpace> })
      if (
        employee === undefined ||
        space?.person !== employee._id ||
        !space.private ||
        message.owner === undefined ||
        !space.members.includes(message.owner)
      ) {
        throw new SendError('INVALID_MESSAGE', '消息不属于发件人的私人空间。')
      }
      const identities = await client.findAll(contact.class.SocialIdentity, { attachedTo: employee._id })
      if (!identities.some((identity) => identity._id === message.createdBy)) {
        throw new SendError('INVALID_MESSAGE', '无法确认发件人身份。')
      }
      // Auraplex: validate the same owner, private space and recipient for either provider.
      const useWaha = this.config.provider === 'waha'
      const integration = (
        await Promise.all(identities.map(async (identity) => await this.store.get(workspace, identity._id)))
      ).find((entry) => (useWaha ? entry?.data?.wahaPhone : entry?.data?.phoneNumberId) === message.phoneNumberId)
      if (integration === undefined) throw new SendError('NOT_CONNECTED', 'WhatsApp 尚未连接，请管理员在设置中连接。')
      const phoneNumberId = useWaha ? integration.data?.wahaPhone : integration.data?.phoneNumberId
      const channel = await client.findOne(contact.class.Channel, { _id: message.attachedTo as Ref<Channel> })
      const phone = normalizePhone(channel?.value ?? '')
      if (
        channel?.provider !== contact.channelProvider.Whatsapp ||
        phone === '' ||
        channel.value.endsWith('@lid') ||
        message.phone !== phone ||
        typeof phoneNumberId !== 'string' ||
        !/^\d+$/.test(phoneNumberId) ||
        message.phoneNumberId !== phoneNumberId ||
        typeof message.content !== 'string' ||
        message.content.trim() === '' ||
        message.content.length > 4096 ||
        (message.templateName !== undefined && (useWaha || !validTemplate(message)))
      ) {
        throw new SendError('INVALID_MESSAGE', '消息或号码无效，请检查后重新发送。')
      }
      if (useWaha) {
        const session = integration.data?.wahaSession
        if (session !== sessionName(workspace, integration.socialId) || integration.data?.wahaStatus !== 'WORKING') {
          throw new SendError('NOT_CONNECTED', 'WhatsApp 已断开，请重新扫码。')
        }
        const settings = runtimeConfig(this.config, await this.store.serviceSettings(workspace))
        wamid = await this.store.wahaRequest(integration, settings, this.request, async (scoped) => {
          const api = new WahaClient(scoped, this.request)
          return await withinNewChatQuota(
            new WahaClient(settings, this.request),
            api,
            session,
            phone + '@c.us',
            async () => await api.send(session, phone, message.content)
          )
        })
      } else {
        const meta = new MetaProvider(this.config, this.store, this.request)
        wamid = await meta.send(
          {
            workspace,
            socialId: integration.socialId,
            phoneNumberId,
            token: await this.store.accessToken(integration)
          },
          phone,
          message.content,
          message.templateName === undefined
            ? undefined
            : {
                name: message.templateName,
                language: message.templateLanguage ?? '',
                parameters: message.templateParameters ?? []
              }
        )
      }
    } catch (err) {
      failure =
        err instanceof SendError
          ? err
          : err instanceof FeatureError && ['NewChatQuota', 'NewChatLocked'].includes(err.code)
            ? new SendError(
              err.code,
              err.code === 'NewChatLocked'
                ? '主动联系已锁定 / New conversations are locked'
                : '主动联系额度已用完 / New conversation quota exhausted'
            )
            : new SendError('SERVICE_UNAVAILABLE', '发送服务暂时不可用，请稍后重新发送。')
    }
    // Keep a failed persistence write in 'sending'. Recovery marks it uncertain instead of sending again.
    const finish = client.apply('whatsapp-send-result')
    finish.match(whatsapp.class.Message, { _id: message._id, status: 'sending' })
    await finish.update(
      message,
      failure === undefined
        ? { status: 'sent', wamid }
        : { status: 'failed', errorCode: failure.code, errorMessage: failure.message }
    )
    if (failure === undefined && message.owner !== undefined) {
      await recordWhatsappExchange(
        client,
        finish,
        message.owner,
        this.config.provider === 'waha' ? '•••• ' + message.phone.slice(-4) : message.phone,
        Date.now()
      )
    }
    if (!(await finish.commit()).result) throw new Error('Send result could not be saved')
  }

  private async recover (): Promise<void> {
    const integrations = await this.store.list()
    for (const integration of integrations) {
      if (this.stopped) break
      if (integration.workspaceUuid == null) continue
      try {
        const client = await this.receiver.getClient(integration.workspaceUuid)
        const pending = await client.findAll(whatsapp.class.Message, { direction: 'outgoing', status: 'pending' })
        for (const message of pending) await this.handle(integration.workspaceUuid, message._id)
        const interrupted = await client.findAll(whatsapp.class.Message, {
          direction: 'outgoing',
          status: 'sending',
          attemptOn: { $lt: Date.now() - 120000 }
        })
        for (const message of interrupted) {
          const ops = client.apply('whatsapp-send-interrupted')
          ops.match(whatsapp.class.Message, { _id: message._id, status: 'sending', attemptOn: message.attemptOn })
          await ops.update(message, {
            status: 'failed',
            errorCode: 'DELIVERY_UNKNOWN',
            errorMessage: '发送过程被中断，无法确认结果，请先核实客户是否收到，再决定是否重新发送。'
          })
          await ops.commit()
        }
      } catch {
        // A removed workspace must not prevent other workspaces from sending.
        continue
      }
    }
    this.recoveryErrorReported = false
  }

  async close (): Promise<void> {
    this.stopped = true
    if (this.timer !== undefined) clearInterval(this.timer)
    await this.scanning
    await Promise.allSettled(this.active)
  }
}
