// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { readTheme, writeTheme } from './themePreference'

it('defaults a new account to light regardless of another account or a legacy browser setting', () => {
  const values = new Map<string, string>([['theme', 'theme-dark']])
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value)
    }
  }
  expect(readTheme(storage, 'new-staff')).toBe('theme-light')
  writeTheme(storage, 'theme-dark', 'new-staff')
  expect(readTheme(storage, 'new-staff')).toBe('theme-dark')
  expect(readTheme(storage, 'second-staff')).toBe('theme-light')
  expect(readTheme(storage)).toBe('theme-dark')
})
