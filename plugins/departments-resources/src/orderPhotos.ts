// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { OrderPhoto } from '@hcengineering/departments'
import { FilePreviewPopup } from '@hcengineering/presentation'
import { showPopup } from '@hcengineering/ui'

/** The full picture; it can be downloaded there. */
export function openOrderPhoto (photo: OrderPhoto, number: string): void {
  showPopup(
    FilePreviewPopup,
    { file: photo.file, name: `${number}.jpg`, contentType: 'image/jpeg', metadata: undefined, props: {} },
    'centered'
  )
}
