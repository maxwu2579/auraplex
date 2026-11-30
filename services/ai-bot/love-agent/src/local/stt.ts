// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { AudioStream, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication, type Room } from '@livekit/rtc-node'
import config from '../config.js'
import type { Stt } from '../type.js'
import { sampleRate, SpeechSegments, type Segment } from './audio.js'
import { transcribe, transcriptionEndpoint } from './whisper.js'

interface Track {
  track: RemoteTrack
  participant: string
  stream?: AudioStream
  queue: Promise<void>
  pending: number
}

export class LocalSTT implements Stt {
  private readonly endpoint = transcriptionEndpoint(config.LocalSttUrl, config.LocalSttAllowedOrigins)
  private readonly tracks = new Map<string, Track>()
  private readonly readers = new Set<Promise<void>>()
  private active = false
  private language = ''

  constructor (private readonly room: Room) {}

  updateLanguage (language: string): void {
    this.language = language
  }

  start (): void {
    if (this.active) return
    this.active = true
    for (const track of this.tracks.values()) this.listen(track)
  }

  stop (): void {
    this.active = false
    for (const track of this.tracks.values()) {
      track.stream?.close()
      track.stream = undefined
    }
  }

  subscribe (track: RemoteTrack, publication: RemoteTrackPublication, participant: RemoteParticipant): void {
    if (!publication.sid || this.tracks.has(publication.sid)) return
    const source: Track = { track, participant: participant.identity, queue: Promise.resolve(), pending: 0 }
    this.tracks.set(publication.sid, source)
    if (this.active) this.listen(source)
  }

  unsubscribe (_track: RemoteTrack | undefined, publication: RemoteTrackPublication): void {
    if (!publication.sid) return
    this.tracks.get(publication.sid)?.stream?.close()
    this.tracks.delete(publication.sid)
  }

  async close (): Promise<void> {
    this.stop()
    await Promise.all(this.readers)
    this.tracks.clear()
  }

  private listen (source: Track): void {
    const stream = new AudioStream(source.track, sampleRate, 1)
    source.stream = stream
    const reader = this.read(source, stream)
    this.readers.add(reader)
    void reader.finally(() => this.readers.delete(reader))
  }

  private async read (source: Track, stream: AudioStream): Promise<void> {
    const segments = new SpeechSegments(
      config.VadSilenceDurationMs, config.VadPrefixPaddingMs, config.VadThreshold,
      (segment) => this.enqueue(source, segment)
    )
    try {
      for await (const frame of stream) {
        if (source.stream !== stream) break
        segments.push(frame.data, Date.now() - Math.round(frame.data.length * 1000 / sampleRate))
      }
    } catch {
      console.error('Local transcription audio stream ended unexpectedly')
    } finally {
      segments.flush()
      await source.queue
    }
  }

  private enqueue (source: Track, segment: Segment): void {
    // Limit buffered audio per track when the recognition service is unreachable.
    if (source.pending >= 8) {
      if (source.pending === 8) {
        source.pending++
        source.queue = source.queue.then(async () => {
          await this.publish(source.participant, this.failureMessage(), segment.startedAt)
          source.pending--
        })
      }
      return
    }
    const roomName = this.room.name
    if (roomName === undefined) return
    source.pending++
    source.queue = source.queue.then(async () => {
      try {
        const text = await transcribe(this.endpoint, config.LocalSttModel, config.LocalSttLanguage, config.LocalSttApiKey, segment)
        if (text !== '') await this.publish(source.participant, text ?? this.failureMessage(), segment.startedAt)
      } finally {
        source.pending--
      }
    })
  }

  private failureMessage (): string {
    return this.language.startsWith('en') ? '(This segment could not be transcribed)' : '（这段没识别出来）'
  }

  private async publish (participant: string, transcript: string, timestamp: number): Promise<void> {
    try {
      const response = await fetch(`${config.PlatformUrl}/love/transcript`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.PlatformToken },
        body: JSON.stringify({ transcript, participant, timestamp, roomName: this.room.name }),
        signal: AbortSignal.timeout(5000)
      })
      if (response.ok) return
    } catch {
      // Keep recording other speakers and do not log the request.
    }
    console.error('Could not save a local transcription segment')
  }
}
