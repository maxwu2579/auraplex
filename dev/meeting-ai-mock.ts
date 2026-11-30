// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { createServer } from 'node:http'

const server = createServer((request, response) => {
  request.resume()
  request.on('end', () => {
    response.setHeader('Content-Type', 'application/json')
    if (request.method !== 'POST') {
      response.writeHead(405).end('{}')
      return
    }
    if (request.url === '/v1/audio/transcriptions') {
      if (process.env.MOCK_STT_FAIL === '1') {
        response.writeHead(503).end('{}')
        return
      }
      response.end(JSON.stringify({ text: '这是虚构的会议语音。Please send the demo notes. Terima kasih.' }))
    } else if (request.url === '/v1/chat/completions') {
      if (process.env.MOCK_SUMMARY_FAIL === '1') {
        response.end(JSON.stringify({ choices: [{ message: { content: 'mock invalid result' } }] }))
        return
      }
      response.end(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({
          points: ['这是虚构的测试会议。'],
          decisions: ['下次会议核对演示。'],
          actions: [{ title: '发送测试纪要', owner: '', dueDate: '2026-12-03' }]
        }) } }]
      }))
    } else {
      response.writeHead(404).end('{}')
    }
  })
})

server.listen(Number(process.env.MOCK_MEETING_PORT ?? 8175), process.env.MOCK_MEETING_HOST ?? '127.0.0.1')
