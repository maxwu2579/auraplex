// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { clientAddress, createGuardedCache } from './guardedCache'
import { createPairings, memoryStore } from './tvPairing'

const target = { workspace: 'ws', key: 'k' }

test('a TV that asked one server is connected through another one', async () => {
  const store = memoryStore()
  const [one, two] = [createPairings(store), createPairings(store)]
  const pairing = await one.create()
  if (pairing === undefined) throw new Error('no pairing')
  expect(await two.collect(pairing.id)).toEqual({})
  expect(await two.claim(pairing.code, target)).toBe(true)
  // The code works once, and the key is handed out once.
  expect(await one.claim(pairing.code, { workspace: 'other', key: 'x' })).toBe(false)
  const answers = await Promise.all([one.collect(pairing.id), two.collect(pairing.id)])
  expect(answers.filter((it) => it?.target !== undefined)).toEqual([{ target }])
  expect(await one.collect(pairing.id)).toBeUndefined()
})

test('codes end after ten minutes', async () => {
  const pairings = createPairings()
  const pairing = await pairings.create()
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60 * 1000 + 1)
  expect(await pairings.claim(pairing?.code ?? '', target)).toBe(false)
  expect(await pairings.collect(pairing?.id ?? '')).toBeUndefined()
  clock.mockRestore()
})

test('made up workspaces do not push out the ones with a valid key', async () => {
  const load = jest.fn(async (key: string) => key)
  const cache = createGuardedCache(3, 1000, load)
  await cache.get('real')
  cache.trust('real')
  for (let i = 0; i < 20; i++) await cache.get('fake' + i)
  expect(load).toHaveBeenCalledTimes(21)
  await cache.get('real')
  expect(load).toHaveBeenCalledTimes(21)
  cache.forget('real')
  expect(cache.last('real')).toBe('real')
  await cache.get('real')
  expect(load).toHaveBeenCalledTimes(22)
})

test('only the entry written by the own proxy counts as the address', () => {
  const from = (forwarded: string | undefined, proxies: number): string =>
    clientAddress({ headers: { 'x-forwarded-for': forwarded }, socket: { remoteAddress: 'socket' } } as any, proxies)
  expect(from('fake, real', 1)).toBe('real')
  expect(from('fake, real, cdn', 2)).toBe('real')
  expect(from('fake', 0)).toBe('socket')
  expect(from(undefined, 1)).toBe('socket')
})
