// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { inspectLink, linkMetadata, publicAddress } from '../wahaLinkPreview'

it('validates only public addresses and rejects unsafe URLs before connecting', async () => {
  expect(publicAddress('8.8.8.8')).toBe(true)
  expect(publicAddress('2606:4700::1111')).toBe(true)
  for (const ip of [
    '127.0.0.1',
    '192.168.1.5',
    '169.254.169.254',
    '198.18.0.1',
    '::1',
    '::ffff:192.168.0.1',
    'fe80::1',
    '2001:db8::1'
  ]) {
    expect(publicAddress(ip)).toBe(false)
  }
  for (const url of [
    'http://127.0.0.1',
    'http://192.168.1.5',
    'file:///example',
    'http://localhost',
    'http://[::1]/'
  ]) {
    await expect(inspectLink('fake', url)).rejects.toThrow('InvalidParameters')
  }
})

it('extracts plain metadata and gives preference to the Open Graph title', () => {
  expect(
    linkMetadata(
      '<title>Fallback</title><meta content="Art &amp; craft" property="og:title"><meta name=description content="A demo"><meta property=og:image content="/sample.png">'
    )
  ).toEqual({ title: 'Art & craft', description: 'A demo', image: '/sample.png' })
})
