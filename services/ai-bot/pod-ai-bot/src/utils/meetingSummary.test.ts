// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { once } from 'node:events'
import { createServer } from 'node:http'
import { summarizeMeeting, summaryEndpoint } from './meetingSummary'

describe('local meeting summaries', () => {
  let close: (() => void) | undefined
  afterEach(() => {
    close?.()
    close = undefined
  })

  async function mock (reply: (request: Record<string, unknown>) => unknown): Promise<string> {
    const server = createServer((req, res) => {
      expect(req.url).toBe('/v1/chat/completions')
      let body = ''
      req.on('data', (chunk) => {
        body += String(chunk)
      })
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(reply(JSON.parse(body))))
      })
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    close = () => {
      server.close()
      server.closeAllConnections()
    }
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('invalid mock address')
    return 'http://127.0.0.1:' + address.port
  }

  it('summarizes individual sections and merges them with a plain Chat Completions request', async () => {
    const prompts: string[] = []
    const origin = await mock((payload) => {
      expect(Object.keys(payload).sort()).toEqual(['max_tokens', 'messages', 'model'])
      const messages = payload.messages as Array<{ content: string }>
      prompts.push(messages[1].content)
      const final = messages[1].content.startsWith('Merge')
      const content = {
        points: final ? ['合并要点'] : ['讨论事项'],
        decisions: ['继续'],
        actions: [{ title: '发报告', owner: 'Alice', dueDate: '2026-12-03' }]
      }
      return { choices: [{ message: { content: JSON.stringify(content) } }] }
    })
    const result = await summarizeMeeting(
      [
        { speaker: 'Alice', text: '会议演示'.repeat(500) },
        {
          speaker: 'Bob',
          text: '中文会议测试'.repeat(500)
        }
      ],
      '2026-11-30',
      { url: origin + '/v1', allowedOrigins: origin, model: 'fake-model', key: '' }
    )
    expect(prompts).toHaveLength(3)
    expect(prompts[2]).toContain('讨论事项')
    expect(result.points).toEqual(['合并要点'])
    expect(result.actions[0]).toEqual(expect.objectContaining({ owner: 'Alice', dueDate: '2026-12-03' }))
  })

  it('accepts fenced JSON, validates dates and deduplicates identical action items', async () => {
    const action = { title: 'Send report', owner: 'Alice', dueDate: '2026-02-30' }
    const fence = String.fromCharCode(96).repeat(3)
    const origin = await mock(() => ({
      choices: [
        {
          message: {
            content:
              fence +
              'json\n' +
              JSON.stringify({ points: ['test'], decisions: [], actions: [action, action] }) +
              '\n' +
              fence
          }
        }
      ]
    }))
    const list = await summarizeMeeting([{ speaker: 'Alice', text: 'Send the report' }], '2026-11-30', {
      url: origin,
      allowedOrigins: origin,
      model: 'fake-model',
      key: ''
    })
    expect(list.actions).toHaveLength(1)
    expect(list.actions[0].dueDate).toBeUndefined()
  })

  it('rejects malformed service output without revealing the returned text', async () => {
    const origin = await mock(() => ({ choices: [{ message: { content: 'untrusted content' } }] }))
    expect(summaryEndpoint(origin, '')).toBeUndefined()
    await expect(
      summarizeMeeting([{ speaker: 'Alice', text: 'Test' }], '2026-11-30', {
        url: origin,
        allowedOrigins: origin,
        model: 'fake-model',
        key: ''
      })
    ).rejects.toThrow('Meeting summary service could not return valid minutes')
  })
})
