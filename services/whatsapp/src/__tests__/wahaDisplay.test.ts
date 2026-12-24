// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { readWahaDisplay, updateGroupDisplay } from '../wahaDisplay'

it('keeps only display-safe quoted text and recognizes poll and revoke messages', () => {
  expect(
    readWahaDisplay({
      replyTo: { body: 'Sample quote', media: { url: 'https://example.test/file' } },
      type: 'poll_creation'
    })
  ).toEqual({ quote: 'Sample quote', poll: true })
  expect(readWahaDisplay({ _data: { message: { pollCreationMessageV3: {} } } })).toEqual({ poll: true })
  expect(readWahaDisplay({ type: 'revoked', replyTo: null })).toEqual({ revoked: true })
  expect(readWahaDisplay({ body: 'Ordinary message' })).toEqual({})
})

it('merges group annotations only for the same message in the same group', () => {
  const first = updateGroupDisplay([], 'demo-a', 'message', { starred: true })
  const both = updateGroupDisplay(first, 'demo-b', 'message', { reaction: '😂' })
  expect(updateGroupDisplay(both, 'demo-a', 'message', { pinnedUntil: 100, starred: false })).toEqual([
    { group: 'demo-b', id: 'message', display: { reaction: '😂' } },
    { group: 'demo-a', id: 'message', display: { pinnedUntil: 100, starred: false } }
  ])
})
