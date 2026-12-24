// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
//
// Makes a picture small in the browser before it is uploaded.

export interface PictureLimits {
  bytes: number
  /** Longest side in pixels, from the best to the smallest. */
  sides: number[]
}

/** Pictures of materials: only for reference, and there are thousands of them. */
export const referencePicture: PictureLimits = { bytes: 20 * 1024, sides: [800, 640, 480, 360] }
/** Photos that people zoom into, such as a delivery or a receipt. */
export const proofPicture: PictureLimits = { bytes: 200 * 1024, sides: [1600, 1280, 1024] }

const qualities = [0.8, 0.65, 0.5]

/** The best version within the limit, or the smallest one when none fits. */
export async function fitPicture (
  limits: PictureLimits,
  encode: (side: number, quality: number) => Promise<Blob | null>
): Promise<Blob | undefined> {
  let smallest: Blob | undefined
  for (const side of limits.sides) {
    for (const quality of qualities) {
      const blob = await encode(side, quality)
      if (blob === null) continue
      if (blob.size <= limits.bytes) return blob
      if (smallest === undefined || blob.size < smallest.size) smallest = blob
    }
  }
  return smallest
}

function draw (source: ImageBitmap, side: number, background: boolean): HTMLCanvasElement {
  const scale = Math.min(1, side / Math.max(source.width, source.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(source.width * scale))
  canvas.height = Math.max(1, Math.round(source.height * scale))
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('no canvas')
  context.imageSmoothingQuality = 'high'
  if (background) {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** Draws the picture again within the limits. JPEG has no transparency, so it gets a white background. */
export async function shrinkBitmap (
  source: ImageBitmap,
  limits: PictureLimits,
  type: 'image/webp' | 'image/jpeg'
): Promise<Blob | undefined> {
  let side = 0
  let canvas: HTMLCanvasElement | undefined
  return await fitPicture(limits, async (nextSide, quality) => {
    if (canvas === undefined || side !== nextSide) {
      canvas = draw(source, nextSide, type === 'image/jpeg')
      side = nextSide
    }
    const current = canvas
    const blob = await new Promise<Blob | null>((resolve) => {
      current.toBlob(resolve, type, quality)
    })
    // Browsers that cannot write a format silently answer with a PNG.
    return blob?.type === type ? blob : null
  })
}

/** A smaller copy of the picture. The same file comes back when it is small already or cannot be read here. */
export async function compressPicture (file: File, limits: PictureLimits): Promise<File> {
  // A GIF may move and an SVG has no pixels: both stay as they are.
  if (
    !file.type.startsWith('image/') ||
    ['image/gif', 'image/svg+xml'].includes(file.type) ||
    file.size <= limits.bytes
  ) {
    return file
  }
  try {
    const bitmap = await createImageBitmap(file)
    try {
      const blob =
        (await shrinkBitmap(bitmap, limits, 'image/webp')) ?? (await shrinkBitmap(bitmap, limits, 'image/jpeg'))
      if (blob === undefined || blob.size >= file.size) return file
      const name = file.name.replace(/\.[^.]*$/, '') + (blob.type === 'image/webp' ? '.webp' : '.jpg')
      return new File([blob], name, { type: blob.type, lastModified: file.lastModified })
    } finally {
      bitmap.close()
    }
  } catch {
    return file
  }
}
