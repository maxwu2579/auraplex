// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { type AttachedDoc, type Class, type Doc, type Ref } from '@hcengineering/core'

export interface IncomingWhatsappCall extends AttachedDoc {
  owner: string
  direction: string
  wamid?: string
  phone: string
  sendOn: number
}

export const whatsappMessage = 'whatsapp:class:Message' as Ref<Class<IncomingWhatsappCall>>
export const incomingCallQuery = {
  direction: 'incoming',
  wamid: { $like: 'call:%' },
  createdBy: core.account.System
}
// WAHA call records already have this provider ID prefix. Reuse it for existing data.
export const callConfirmationId = <T extends Doc>(message: string): Ref<T> =>
  ('wa-call-confirmation:' + message) as Ref<T>
