// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { canEditMessage, newestPin, quotePreview } from '../messageActions'

it('offers editing only for recently sent outgoing messages', () => {
  expect(canEditMessage(true, 1, 900_001)).toBe(true)
  expect(canEditMessage(true, 1, 900_002)).toBe(false)
  expect(canEditMessage(false, 100, 100)).toBe(false)
  expect(canEditMessage(true, 110, 100)).toBe(false)
})

it('compacts reply previews and does not split emoji surrogate pairs', () => {
  expect(quotePreview(' Previous\n message ')).toBe('Previous message')
  expect(quotePreview('👍'.repeat(51))).toBe('👍'.repeat(50) + '…')
})

it('chooses the newest unexpired pin and ignores revoked messages', () => {
  expect(
    newestPin(
      [
        { pinnedUntil: 350, pinnedOn: 90, revoked: true },
        { pinnedUntil: 400, pinnedOn: 20 },
        { pinnedUntil: 100, pinnedOn: 30 },
        { pinnedUntil: 300, pinnedOn: 25 }
      ],
      100
    )?.pinnedOn
  ).toBe(25)
})
