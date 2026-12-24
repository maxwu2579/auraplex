// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { concatLink } from '@hcengineering/core'
import { getMetadata } from '@hcengineering/platform'
import { getCurrentWorkspaceUuid } from './file'
import presentation from './plugin'

interface Preview {
  file: string
  width?: number
  height?: number
}

export async function fetchAuthorizedImage (input: Preview, signal: AbortSignal): Promise<Blob> {
  const token = getMetadata(presentation.metadata.Token)
  const workspace = getCurrentWorkspaceUuid()
  if ((token ?? '') === '' || (workspace ?? '') === '') throw new Error('Image requires a workspace session')
  const base = getMetadata(presentation.metadata.FrontUrl) ?? window.location.origin
  const url = new URL(concatLink(base, '/files/' + encodeURIComponent(workspace)), window.location.origin)
  url.searchParams.set('file', input.file)
  const size =
    Math.max(input.width ?? 0, input.height ?? 0) * (window.devicePixelRatio > 0 ? window.devicePixelRatio : 1)
  if (size > 0) url.searchParams.set('size', String(Math.min(2400, Math.ceil(size))))
  const options: RequestInit = {
    credentials: 'omit',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + token, Accept: 'image/webp,image/png,image/jpeg,image/*' },
    signal
  }
  // Use the download route for both sizes so document attachment checks still run.
  let response = await fetch(url, options)
  if (!response.ok && response.status >= 500 && url.searchParams.has('size')) {
    url.searchParams.delete('size')
    response = await fetch(url, options)
  }
  if (!response.ok) throw new Error('Image unavailable')
  return await response.blob()
}

export function authenticatedImage (
  node: HTMLImageElement,
  initial: Preview
): {
    update: (input: Preview) => void
    destroy: () => void
  } {
  let controller: AbortController | undefined
  let objectUrl: string | undefined
  let intersection: IntersectionObserver | undefined
  const destroy = (): void => {
    controller?.abort()
    if (objectUrl !== undefined) URL.revokeObjectURL(objectUrl)
    intersection?.disconnect()
    objectUrl = undefined
  }
  const update = (input: Preview): void => {
    destroy()
    node.removeAttribute('src')
    if (/^https?:\/\//i.test(input.file)) {
      node.src = input.file
      return
    }
    if ((input.file ?? '') === '') return
    const load = (): void => {
      const request = new AbortController()
      controller = request
      void fetchAuthorizedImage(input, request.signal)
        .then((image) => {
          if (request.signal.aborted) return
          objectUrl = URL.createObjectURL(image)
          node.src = objectUrl
        })
        .catch(() => {
          if (!request.signal.aborted) node.dispatchEvent(new Event('error'))
        })
    }
    if (node.loading === 'lazy' && typeof IntersectionObserver !== 'undefined') {
      intersection = new IntersectionObserver(
        (entries, observer) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer.disconnect()
            load()
          }
        },
        { rootMargin: '200px' }
      )
      intersection.observe(node)
    } else load()
  }
  update(initial)
  return { update, destroy }
}
