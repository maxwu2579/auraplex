// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Segment } from './audio.js'

export function transcriptionEndpoint (url: string, origins: string): URL {
  const invalid = (): Error => new Error('LOCAL_STT_URL must use an allowed HTTP(S) origin')
  try {
    const target = new URL(url)
    const allowed = origins.split(',').map((origin) => origin.trim()).filter(Boolean).map((origin) => {
      const item = new URL(origin)
      if (item.href !== item.origin + '/') throw invalid()
      return item.origin
    })
    if (!['http:', 'https:'].includes(target.protocol) || target.username !== '' || target.password !== '' ||
      target.search !== '' || target.hash !== '' || !allowed.includes(target.origin)) throw invalid()
    if (target.pathname === '/') target.pathname = '/v1/audio/transcriptions'
    if (target.pathname !== '/v1/audio/transcriptions') throw invalid()
    return target
  } catch {
    throw invalid()
  }
}

export async function transcribe (
  endpoint: URL,
  model: string,
  language: string,
  key: string,
  segment: Segment
): Promise<string | undefined> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const form = new FormData()
      form.append('file', new Blob([wav(segment.audio, segment.sampleRate)], { type: 'audio/wav' }), 'speech.wav')
      form.append('model', model)
      if (language !== '') form.append('language', language)
      const response = await fetch(endpoint, {
        method: 'POST',
        body: form,
        headers: key === '' ? undefined : { Authorization: 'Bearer ' + key },
        redirect: 'error',
        signal: AbortSignal.timeout(12000)
      })
      if (!response.ok) {
        await response.body?.cancel()
        continue
      }
      const result = await response.json() as { text?: unknown }
      if (typeof result.text === 'string') return result.text.trim()
    } catch {
      // Provider errors can contain the request URL or headers.
    }
  }
  return undefined
}

export function wav (audio: Int16Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  const buffer = Buffer.alloc(44 + audio.byteLength)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + audio.byteLength, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(audio.byteLength, 40)
  audio.forEach((sample, i) => buffer.writeInt16LE(sample, 44 + 2 * i))
  return new Uint8Array(buffer)
}
