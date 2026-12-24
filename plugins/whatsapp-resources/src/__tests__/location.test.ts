// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { coordinatesFromMapLink, validCoordinates } from '../location'

it('reads pinned coordinates and map center links', () => {
  expect(coordinatesFromMapLink('https://www.openstreetmap.org/?mlat=1.32&mlon=103.8#map=12/1.3/103.7')).toEqual({
    latitude: '1.32',
    longitude: '103.8'
  })
  expect(coordinatesFromMapLink('https://www.openstreetmap.org/#map=14/1.23/103.8')).toEqual({
    latitude: '1.23',
    longitude: '103.8'
  })
  expect(coordinatesFromMapLink('https://www.google.com/maps/search/?api=1&query=1.2%2C103.9')).toEqual({
    latitude: '1.2',
    longitude: '103.9'
  })
})

it('ignores untrusted links and rejects incomplete or invalid coordinates', () => {
  expect(coordinatesFromMapLink('https://example.test/#map=14/1.23/103.8')).toBeUndefined()
  expect(coordinatesFromMapLink('http://www.openstreetmap.org/#map=14/1.23/103.8')).toBeUndefined()
  expect(validCoordinates('', '103.8')).toBe(false)
  expect(validCoordinates('0', '0')).toBe(true)
  expect(validCoordinates('1.2.3', '103.8')).toBe(false)
  expect(validCoordinates('90', '181')).toBe(false)
})
