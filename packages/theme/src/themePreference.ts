// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
export const defaultTheme = 'theme-light'
export type ThemeStorage = Pick<Storage, 'getItem' | 'setItem'>

let activeAccount: string | undefined
export const getThemeAccount = (): string | undefined => activeAccount
export const setThemeAccount = (account: string | undefined): void => {
  activeAccount = account
}

const themeKey = (account?: string): string => (account === undefined ? 'theme' : 'theme:' + account)

export function readTheme (storage: ThemeStorage, account?: string): string {
  try {
    const value = storage.getItem(themeKey(account))
    return value === 'theme-dark' || value === 'theme-system' ? value : defaultTheme
  } catch {
    return defaultTheme
  }
}

export function writeTheme (storage: ThemeStorage, value: string, account?: string): void {
  try {
    storage.setItem(themeKey(account), value)
  } catch {
    // Keep the active theme in memory when browser storage is unavailable.
  }
}
