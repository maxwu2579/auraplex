// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
export const sampleRate = 16000

export interface Segment {
  audio: Int16Array
  startedAt: number
}

export class SpeechSegments {
  private readonly maximum = sampleRate * 30
  private readonly silenceLimit: number
  private readonly paddingLimit: number
  private readonly threshold: number
  private readonly audio = new Int16Array(this.maximum)
  private padding = new Int16Array()
  private length = 0
  private silence = 0
  private startedAt = 0

  constructor (silenceMs: number, paddingMs: number, threshold: number, private readonly emit: (segment: Segment) => void) {
    this.silenceLimit = Math.round(sampleRate * Math.min(silenceMs, 5000) / 1000)
    this.paddingLimit = Math.round(sampleRate * Math.min(paddingMs, 5000) / 1000)
    this.threshold = threshold * 0.025
  }

  push (frame: Int16Array, at: number): void {
    if (frame.length === 0) return
    let energy = 0
    for (const sample of frame) energy += (sample / 32768) ** 2
    const speaking = Math.sqrt(energy / frame.length) >= this.threshold

    if (this.length === 0 && !speaking) {
      const tail = new Int16Array(Math.min(this.paddingLimit, this.padding.length + frame.length))
      const fromFrame = Math.min(frame.length, tail.length)
      tail.set(this.padding.subarray(this.padding.length - (tail.length - fromFrame)))
      tail.set(frame.subarray(frame.length - fromFrame), tail.length - fromFrame)
      this.padding = tail
      return
    }

    if (this.length === 0) {
      this.startedAt = at - Math.round(this.padding.length * 1000 / sampleRate)
      this.audio.set(this.padding)
      this.length = this.padding.length
      this.padding = new Int16Array()
    }

    for (let offset = 0; offset < frame.length;) {
      if (this.length === 0 && !speaking) break
      if (this.length === 0) this.startedAt = at + Math.round(offset * 1000 / sampleRate)
      const count = Math.min(frame.length - offset, this.maximum - this.length)
      this.audio.set(frame.subarray(offset, offset + count), this.length)
      this.length += count
      offset += count
      this.silence = speaking ? 0 : this.silence + count
      if (this.length === this.maximum || (!speaking && this.silence >= this.silenceLimit)) this.flush()
    }
  }

  flush (): void {
    if (this.length > this.silence) {
      const length = this.length - Math.max(0, this.silence - this.paddingLimit)
      this.emit({ audio: this.audio.slice(0, length), startedAt: this.startedAt })
    }
    this.length = 0
    this.silence = 0
    this.padding = new Int16Array()
  }
}

export function wav (audio: Int16Array): Uint8Array<ArrayBuffer> {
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
