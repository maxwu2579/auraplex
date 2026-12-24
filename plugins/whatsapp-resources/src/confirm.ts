// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { getEmbeddedLabel } from '@hcengineering/platform'
import { MessageBox } from '@hcengineering/presentation'
import { showPopup } from '@hcengineering/ui'

/** Site-styled confirmation instead of the browser's native confirm(). Resolves true only on OK. */
export async function confirmAction (message: string, title = 'WhatsApp', dangerous = false): Promise<boolean> {
  return await new Promise((resolve) => {
    showPopup(
      MessageBox,
      { label: getEmbeddedLabel(title), message: getEmbeddedLabel(message), dangerous },
      undefined,
      (result?: boolean) => {
        resolve(result === true)
      }
    )
  })
}
