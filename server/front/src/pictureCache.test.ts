// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import {
  connectPictureStore,
  createPictureCache,
  maxCachedPicture,
  pictureKey,
  type PictureStore
} from './pictureCache'

const picture = { contentType: 'image/webp', etag: 'fake-etag', modifiedOn: 5, data: Buffer.from([1, 10, 0, 255, 10]) }
const memory = (): Pick<PictureStore, 'get' | 'set'> & { rows: Map<string, Buffer> } => {
  const rows = new Map<string, Buffer>()
  return {
    rows,
    get: async (key) => rows.get(key) ?? null,
    set: async (key, value) => {
      rows.set(key, value)
    }
  }
}

test('a picture comes back byte for byte', async () => {
  const cache = createPictureCache(memory())
  cache.set('a', picture)
  await expect(cache.get('a')).resolves.toEqual(picture)
  await expect(cache.get('b')).resolves.toBeUndefined()
})

test('workspaces, sizes and formats do not mix', () => {
  const keys = [
    pictureKey('w1', 'f', 128, 'webp'),
    pictureKey('w2', 'f', 128, 'webp'),
    pictureKey('w1', 'f', 256, 'webp'),
    pictureKey('w1', 'f', 128, 'avif'),
    pictureKey('w1', 'f/128', 128, 'webp')
  ]
  expect(new Set(keys).size).toBe(keys.length)
})

test('big pictures and broken entries are not used', async () => {
  const store = memory()
  const cache = createPictureCache(store)
  cache.set('big', { ...picture, data: Buffer.alloc(maxCachedPicture + 1) })
  expect(store.rows.size).toBe(0)
  store.rows.set('auraplex:picture:x', Buffer.from('nonsense'))
  store.rows.set('auraplex:picture:y', Buffer.from('{"contentType":"text/html","etag":"a","modifiedOn":1}\n<b>'))
  await expect(cache.get('x')).resolves.toBeUndefined()
  await expect(cache.get('y')).resolves.toBeUndefined()
})

test('without Redis, or with a slow or broken one, pictures come from the storage', async () => {
  expect(connectPictureStore(undefined, () => {})).toBeUndefined()
  expect(connectPictureStore('', () => {})).toBeUndefined()
  const messages: string[] = []
  expect(connectPictureStore('nonsense with secret-word', (it) => messages.push(it))).toBeUndefined()
  expect(messages.join()).not.toContain('secret-word')
  await expect(createPictureCache(undefined).get('a')).resolves.toBeUndefined()
  const broken = createPictureCache({
    get: async () => {
      throw new Error('away')
    },
    set: async () => {
      throw new Error('away')
    }
  })
  await expect(broken.get('a')).resolves.toBeUndefined()
  broken.set('a', picture)
  const slow = createPictureCache({ get: async () => await new Promise(() => {}), set: async () => {} }, 10)
  await expect(slow.get('a')).resolves.toBeUndefined()
})
