<!--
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
-->
<script lang="ts">
  import { AccountRole, Class, Doc, getCurrentAccount, Ref } from '@hcengineering/core'
  import notification, { BrowserNotification, type CommonInboxNotification } from '@hcengineering/notification'
  import { createQuery, getClient } from '@hcengineering/presentation'
  import {
    addNotification,
    getCurrentResolvedLocation,
    languageStore,
    Location,
    NotificationSeverity
  } from '@hcengineering/ui'
  import view from '@hcengineering/view'
  import { parseLinkId } from '@hcengineering/view-resources'
  import { Analytics } from '@hcengineering/analytics'
  import workbench, { Application } from '@hcengineering/workbench'
  import { getResource, translate, type IntlString } from '@hcengineering/platform'
  import { get } from 'svelte/store'

  import { canAskPopups, checkPermission, pushAllowed, showPopupNotification, subscribePush } from '../utils'
  import PopupPermission from './PopupPermission.svelte'
  import Notification from './Notification.svelte'

  async function check (allowed: boolean): Promise<void> {
    if (allowed) {
      query.unsubscribe()
      return
    }
    const res = await checkPermission(true)
    if (res) {
      query.unsubscribe()
      return
    }
    const isSubscribed = await subscribePush()
    if (isSubscribed) {
      query.unsubscribe()
      return
    }
    query.query(
      notification.class.BrowserNotification,
      {
        user: getCurrentAccount().uuid
      },
      (res) => {
        if (res.length > 0) {
          void notify(res[0])
        }
      }
    )
  }

  const account = getCurrentAccount()
  const client = getClient()
  const linkProviders = client.getModel().findAllSync(view.mixin.LinkIdProvider, {})

  async function getObjectIdFromLocation (loc: Location): Promise<string | undefined> {
    const appAlias = loc.path[2]
    const application = client.getModel().findAllSync<Application>(workbench.class.Application, { alias: appAlias })[0]

    if (application?.locationDataResolver != null) {
      const resolver = await getResource(application.locationDataResolver)
      const data = await resolver(loc)
      return data.objectId
    } else {
      if (loc.fragment == null) return
      const [, id, _class] = decodeURIComponent(loc.fragment).split('|')
      if (_class == null) return
      try {
        return await parseLinkId(linkProviders, id, _class as Ref<Class<Doc>>)
      } catch (err: any) {
        Analytics.handleError(err)
      }
    }
  }

  // Auraplex: some server-made popups carry fixed English text; show them in the user's language.
  const knownTexts: Record<string, IntlString> = {
    'Action Item': 'time:string:ToDo' as IntlString,
    'Approve request': 'process:string:ApproveRequest' as IntlString,
    'whatsapp:string:NewMessage': 'whatsapp:string:NewMessage' as IntlString
  }
  async function localize (text: string): Promise<string> {
    const id = knownTexts[text]
    if (id === undefined) return text
    const language = get(languageStore)
    const label = await translate(id, {}, language)
    if (label === id && id === 'whatsapp:string:NewMessage') {
      return language === 'zh' ? '新的 WhatsApp 消息' : 'New WhatsApp message'
    }
    return label
  }

  /** The server writes the title in English; the inbox message has the same title for every language. */
  async function localTitle (value: BrowserNotification): Promise<string> {
    const message = await client.findOne(notification.class.CommonInboxNotification, {
      _id: value.tag as Ref<CommonInboxNotification>
    })
    if (message?.header === undefined || !/^(departments|materials):/.test(message.header)) {
      return await localize(value.title)
    }
    return await translate(message.header, { ...message.intlParams, ...message.props }, get(languageStore))
  }

  async function notify (value: BrowserNotification): Promise<void> {
    const _id: Ref<Doc> | undefined = value.objectId

    const getSidebarObject = await getResource(workbench.function.GetSidebarObject)
    const sidebarObjectId = getSidebarObject()?._id

    const looking = !document.hidden && document.hasFocus()
    if (looking && _id && _id === sidebarObjectId) {
      await removeNotification(value)
      return
    }

    const locObjectId = await getObjectIdFromLocation(getCurrentResolvedLocation())

    if (looking && _id && _id === locObjectId) {
      await removeNotification(value)
      return
    }
    value = { ...value, title: await localTitle(value), body: await localize(value.body) }
    showPopupNotification(value)
    addNotification(
      value.title,
      value.body,
      Notification,
      { value },
      NotificationSeverity.Info,
      `notification-${value.objectId}`
    )
    await removeNotification(value)
  }

  async function removeNotification (value: BrowserNotification): Promise<void> {
    if (account.role !== AccountRole.ReadOnlyGuest) {
      await client.remove(value)
    }
  }

  const query = createQuery()

  // Ask once whether messages may pop up on the computer, also when this page is in the background.
  const askedKey = 'auraplex.popups.asked'
  if (canAskPopups() && account.role !== AccountRole.ReadOnlyGuest && localStorage.getItem(askedKey) === null) {
    localStorage.setItem(askedKey, '1')
    const zh = get(languageStore) === 'zh'
    addNotification(
      zh ? '要不要打开电脑提醒？' : 'Show pop-ups on this computer?',
      zh
        ? '有新消息、新任务时，电脑右下角会弹出来。这个网页要开着，可以放在后台。'
        : 'New messages and tasks pop up on your screen while this page is open, even in the background.',
      PopupPermission,
      undefined,
      NotificationSeverity.Info,
      'popup-permission'
    )
  }

  $: void check($pushAllowed)
</script>
