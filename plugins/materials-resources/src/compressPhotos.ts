// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import attachment, { type Photo } from '@hcengineering/attachment'
import { type TxOperations } from '@hcengineering/core'
import materials from '@hcengineering/materials'
import { compressPicture, getFileUrl, referencePicture, uploadFile } from '@hcengineering/presentation'

/** Where the picture before compression is kept, inside the metadata of the photo. */
export interface OriginalPicture {
  file: string
  type: string
  size: number
}
export interface CompressTotals {
  done: number
  smaller: number
  kept: number
  failed: number
  before: number
  after: number
}

/** Photos of materials that are still big. One stored file may belong to several photos. */
export async function findBigPhotos (client: TxOperations): Promise<Photo[][]> {
  const photos = await client.findAll(attachment.class.Photo, {
    attachedToClass: materials.class.Material,
    size: { $gt: referencePicture.bytes }
  })
  const files = new Map<string, Photo[]>()
  for (const photo of photos) {
    if (!photo.type.startsWith('image/')) continue
    files.set(photo.file, [...(files.get(photo.file) ?? []), photo])
  }
  return [...files.values()]
}

/**
 * Replaces one stored picture by a small one under the same id, so quotations keep working.
 * The original is copied and noted first: after a failure at any step nothing is lost and it can run again.
 */
export async function compressStoredPhoto (
  client: TxOperations,
  photos: Photo[]
): Promise<{ before: number, after: number }> {
  const [photo] = photos
  const response = await fetch(getFileUrl(photo.file, photo.name), { cache: 'no-store' })
  if (!response.ok) throw new Error('not readable')
  const content = await response.blob()
  if (content.size === 0) throw new Error('empty')
  const original = new File([content], photo.name, { type: photo.type, lastModified: photo.lastModified })
  const small = await compressPicture(original, referencePicture)
  const noted = photos.every((it) => (it.metadata as any)?.original !== undefined)
  if (small === original) {
    // Already replaced by a run that stopped before its last step: only the size is missing.
    if (noted && original.size < photo.size) {
      await note(client, photos, { size: original.size, type: content.type !== '' ? content.type : photo.type })
    }
    return { before: photo.size, after: original.size }
  }
  if (!noted) {
    const { uuid } = await uploadFile(original, undefined, { omitMetadata: true })
    const copy: OriginalPicture = { file: uuid, type: photo.type, size: original.size }
    for (const it of photos) await client.update(it, { metadata: { ...(it.metadata ?? {}), original: copy } as any })
  }
  await uploadFile(small, photo.file, { omitMetadata: true })
  await note(client, photos, { size: small.size, type: small.type })
  return { before: photo.size, after: small.size }
}

async function note (client: TxOperations, photos: Photo[], values: { size: number, type: string }): Promise<void> {
  for (const it of photos) await client.update(it, values)
}

/** Three at a time, so other people do not notice it. */
export async function compressAll (
  files: Photo[][],
  compress: (photos: Photo[]) => Promise<{ before: number, after: number }>,
  progress: (totals: CompressTotals) => void,
  stopped: () => boolean
): Promise<CompressTotals> {
  const totals: CompressTotals = { done: 0, smaller: 0, kept: 0, failed: 0, before: 0, after: 0 }
  let next = 0
  await Promise.all(
    [1, 2, 3].map(async () => {
      while (next < files.length && !stopped()) {
        const photos = files[next++]
        try {
          const { before, after } = await compress(photos)
          totals.before += before
          totals.after += after
          if (after < before) totals.smaller++
          else totals.kept++
        } catch {
          totals.failed++
        }
        totals.done++
        progress({ ...totals })
      }
    })
  )
  return totals
}
