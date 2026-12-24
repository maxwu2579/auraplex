// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { proofPicture, shrinkBitmap } from '@hcengineering/presentation'

/** Redrawing shrinks phone pictures and drops hidden data such as the GPS position. */
function draw (source: ImageBitmap | HTMLVideoElement, width: number, height: number, side: number): HTMLCanvasElement {
  const scale = Math.min(1, side / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('no canvas')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

function small (
  source: ImageBitmap | HTMLVideoElement,
  width: number,
  height: number,
  sides: number[],
  limit: number
): string {
  for (const side of sides) {
    for (const quality of [0.8, 0.6]) {
      const data = draw(source, width, height, side).toDataURL('image/jpeg', quality)
      if (data.length <= limit) return data
    }
  }
  throw new Error('too large')
}

/** A photo ready to be stored: a small JPEG as a data URL and a clear picture of about 200 KB as a file. */
export async function preparePhoto (file: File, name: string): Promise<{ thumb: string, full: File }> {
  const bitmap = await createImageBitmap(file)
  try {
    const thumb = small(bitmap, bitmap.width, bitmap.height, [480, 360, 240], 80_000)
    const full = await shrinkBitmap(bitmap, proofPicture, 'image/jpeg')
    if (full === undefined) throw new Error('not readable')
    return { thumb, full: new File([full], name, { type: 'image/jpeg' }) }
  } finally {
    bitmap.close()
  }
}

/** A stored picture as a tiny JPEG data URL. */
export async function tinyPicture (url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error('not found')
  const bitmap = await createImageBitmap(await response.blob())
  try {
    return small(bitmap, bitmap.width, bitmap.height, [160, 120, 80], 20_000)
  } finally {
    bitmap.close()
  }
}

/** A picture out of a video; a plain dark one when this browser cannot play the video. */
export async function videoPicture (file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('timeout'))
      }, 8000)
      video.onerror = () => {
        reject(new Error('not playable'))
      }
      video.onloadeddata = () => {
        video.currentTime = Math.min(0.5, (video.duration > 0 ? video.duration : 1) / 2)
      }
      video.onseeked = () => {
        clearTimeout(timer)
        resolve()
      }
      video.src = url
    })
    return small(video, video.videoWidth, video.videoHeight, [480, 360, 240], 80_000)
  } catch {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const context = canvas.getContext('2d')
    if (context !== null) {
      context.fillStyle = '#33415c'
      context.fillRect(0, 0, 320, 180)
    }
    return canvas.toDataURL('image/jpeg', 0.8)
  } finally {
    video.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}
