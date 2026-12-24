// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/consistent-type-assertions */
import { canScreenshot } from '../wahaAdmin'
import { WahaClient } from '../waha'
import type { Config } from '../config'

it('allows screenshots only in explicit disconnected or pairing states', () => {
  expect(canScreenshot('WORKING')).toBe(false)
  expect(canScreenshot(undefined)).toBe(false)
  expect(canScreenshot('STARTING')).toBe(true)
  expect(canScreenshot('FAILED')).toBe(true)
})
it('handles unsupported screenshots and rejects non-image data', async () => {
  const config = { wahaUrl: 'https://example.test', wahaApiKey: 'test-only' } as Config
  const unsupported = new WahaClient(config, async () => new Response(null, { status: 404 }))
  const invalid = new WahaClient(
    config,
    async () => new Response('bad bytes', { headers: { 'Content-Type': 'image/png' } })
  )
  await expect(unsupported.screenshot('fake')).rejects.toThrow('Unsupported')
  await expect(invalid.screenshot('fake')).rejects.toThrow('Failed')
})
