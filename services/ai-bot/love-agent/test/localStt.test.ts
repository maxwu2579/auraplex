// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { test } from 'node:test'
import { sampleRate, SpeechSegments, type Segment } from '../src/local/audio.ts'
import { transcribe, transcriptionEndpoint } from '../src/local/whisper.ts'

const speech = (duration: number, sample = 3000): Int16Array => new Int16Array(sampleRate * duration).fill(sample)

test('silence ends a segment and each speaker has a separate buffer', () => {
  const alice: Segment[] = []
  const bob: Segment[] = []
  const a = new SpeechSegments(600, 0, 0.5, (segment) => alice.push(segment))
  const b = new SpeechSegments(600, 0, 0.5, (segment) => bob.push(segment))
  a.push(speech(1), 1000)
  b.push(speech(1, 4000), 1600)
  a.push(speech(1, 0), 2000)
  b.flush()
  assert.deepEqual(alice.map(({ startedAt, audio }) => [startedAt, audio.length, audio[0]]), [[1000, 16000, 3000]])
  assert.deepEqual(bob.map(({ startedAt, audio }) => [startedAt, audio.length, audio[0]]), [[1600, 16000, 4000]])
})

test('hard limit splits continuous speech at 30 seconds without losing samples', () => {
  const output: Segment[] = []
  const detector = new SpeechSegments(600, 0, 0.5, (segment) => output.push(segment))
  detector.push(speech(31), 5000)
  detector.flush()
  assert.deepEqual(output.map(({ startedAt, audio }) => [startedAt, audio.length]), [[5000, 480000], [35000, 16000]])
})

async function mockWhisper (handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<{
  origin: string
  close: () => void
}> {
  const server = createServer(handler).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address !== null && typeof address !== 'string')
  return { origin: 'http://127.0.0.1:' + address.port, close: () => { server.close(); server.closeAllConnections() } }
}

test('Whisper receives multipart WAV and retries twice when the service fails', async (t) => {
  const requests: Array<{ url?: string, body: string }> = []
  const mock = await mockWhisper((req, res) => {
    let body = ''
    req.on('data', (chunk) => { body += String(chunk) })
    req.on('end', () => {
      requests.push({ url: req.url, body })
      res.writeHead(requests.length === 3 ? 200 : 503, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ text: '会议 hello selamat' }))
    })
  })
  t.after(mock.close)
  const endpoint = transcriptionEndpoint(mock.origin, mock.origin)
  assert.equal(await transcribe(endpoint, 'mock', '', '', { sampleRate, audio: speech(1), startedAt: 0 }), '会议 hello selamat')
  assert.equal(requests.length, 3)
  for (const request of requests) {
    assert.equal(request.url, '/v1/audio/transcriptions')
    assert.match(request.body, /name="model"/)
    assert.match(request.body, /WAVE/)
    assert.doesNotMatch(request.body, /name="language"/)
  }
})

test('unrecognized results return a failure after three attempts and disallowed origins fail closed', async (t) => {
  let attempts = 0
  const mock = await mockWhisper((_req, res) => { attempts++; res.end('{}') })
  t.after(mock.close)
  assert.throws(() => transcriptionEndpoint(mock.origin, ''), /allowed/)
  assert.throws(() => transcriptionEndpoint(mock.origin + '/unrelated', mock.origin), /allowed/)
  assert.equal(await transcribe(transcriptionEndpoint(mock.origin, mock.origin), 'mock', 'ms', '', {
    sampleRate, audio: speech(1), startedAt: 0
  }), undefined)
  assert.equal(attempts, 3)
})
