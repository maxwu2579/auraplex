// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { compressPicture, fitPicture, referencePicture } from './pictureCompress'

const blob = (size: number): any => ({ size })

test('takes the first version that fits, big sides first', async () => {
  const tried: string[] = []
  const found = await fitPicture({ bytes: 100, sides: [800, 400] }, async (side, quality) => {
    tried.push(`${side}/${quality}`)
    return blob((side * quality) / 4)
  })
  expect(tried).toEqual(['800/0.8', '800/0.65', '800/0.5'])
  expect(found?.size).toBe(100)
})

test('takes the smallest version when none fits, and nothing when the format is unknown', async () => {
  expect((await fitPicture({ bytes: 1, sides: [800, 400] }, async (side, quality) => blob(side * quality)))?.size).toBe(
    200
  )
  expect(await fitPicture(referencePicture, async () => null)).toBeUndefined()
})

test('small, moving, vector and unreadable pictures stay as they are', async () => {
  const file = (type: string, size: number): any => ({ type, size, name: 'a.png' })
  for (const it of [
    file('image/png', 20 * 1024),
    file('image/gif', 1e6),
    file('image/svg+xml', 1e6),
    file('application/pdf', 1e6),
    file('image/heic', 1e6)
  ]) {
    expect(await compressPicture(it, referencePicture)).toBe(it)
  }
})
