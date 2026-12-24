// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Photo } from '@hcengineering/attachment'
import type { TxOperations } from '@hcengineering/core'
import { compressPicture, uploadFile } from '@hcengineering/presentation'
import { compressAll, compressStoredPhoto, findBigPhotos } from '../compressPhotos'

jest.mock('@hcengineering/presentation', () => ({
  uploadFile: jest.fn(),
  compressPicture: jest.fn(),
  getFileUrl: (file: string) => 'http://fake.test/' + file,
  referencePicture: { bytes: 20480 }
}))

const photo = (values: object = {}): Photo =>
  ({
    _id: 'p',
    file: 'f1',
    name: 'a.png',
    type: 'image/png',
    size: 100000,
    lastModified: 1,
    ...values
  }) as unknown as Photo
const small = new File([new Uint8Array(9000)], 'a.webp', { type: 'image/webp' })
let steps: string[]
let client: TxOperations
beforeEach(() => {
  steps = []
  globalThis.fetch = (async () => ({
    ok: true,
    blob: async () => new Blob([new Uint8Array(100000)], { type: 'image/png' })
  })) as any
  ;(compressPicture as jest.Mock).mockResolvedValue(small)
  ;(uploadFile as jest.Mock).mockImplementation(async (file: File, id?: string) => {
    steps.push(`upload ${file.size} as ${id ?? 'new'}`)
    return { uuid: 'copy' }
  })
  client = {
    update: async (_doc: Photo, values: any) => {
      steps.push(JSON.stringify(values))
    }
  } as unknown as TxOperations
})

test('keeps a copy of the original before the same id gets the small picture', async () => {
  await expect(compressStoredPhoto(client, [photo({ metadata: { originalWidth: 5 } })])).resolves.toEqual({
    before: 100000,
    after: 9000
  })
  expect(steps).toEqual([
    'upload 100000 as new',
    '{"metadata":{"originalWidth":5,"original":{"file":"copy","type":"image/png","size":100000}}}',
    'upload 9000 as f1',
    '{"size":9000,"type":"image/webp"}'
  ])
})

test('a second run never replaces the noted original', async () => {
  await compressStoredPhoto(client, [photo({ metadata: { original: { file: 'copy' } } })])
  expect(steps).toEqual(['upload 9000 as f1', '{"size":9000,"type":"image/webp"}'])
})

test('nothing is replaced when the copy fails or the picture cannot be read', async () => {
  ;(uploadFile as jest.Mock).mockRejectedValueOnce(new Error('away'))
  await expect(compressStoredPhoto(client, [photo()])).rejects.toThrow('away')
  globalThis.fetch = (async () => ({ ok: false })) as any
  await expect(compressStoredPhoto(client, [photo()])).rejects.toThrow('not readable')
  expect(steps).toEqual([])
})

test('photos that share one stored file are handled together', async () => {
  const rows = [
    photo(),
    photo({ _id: 'q' }),
    photo({ _id: 'r', file: 'f2' }),
    photo({ _id: 's', file: 'f3', type: 'application/pdf' })
  ]
  const files = await findBigPhotos({ findAll: async () => rows } as unknown as TxOperations)
  expect(files.map((it) => it.length)).toEqual([2, 1])
})

test('one failure does not stop the rest, and stop ends the run', async () => {
  const files = Array.from({ length: 10 }, (_, index) => [photo({ _id: String(index) })])
  const totals = await compressAll(
    files,
    async ([it]) => {
      if (it._id === ('3' as any)) throw new Error('bad')
      return { before: 10, after: 2 }
    },
    () => {},
    () => false
  )
  expect(totals).toEqual({ done: 10, smaller: 9, kept: 0, failed: 1, before: 90, after: 18 })
  expect(
    (
      await compressAll(
        files,
        async () => ({ before: 1, after: 1 }),
        () => {},
        () => true
      )
    ).done
  ).toBe(0)
})
