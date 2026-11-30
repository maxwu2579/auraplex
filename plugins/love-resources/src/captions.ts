// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { getCurrentAccount } from '@hcengineering/core'
import { writable } from 'svelte/store'

export const captionsEnabled = writable(false)

function preferenceKey (): string {
  return 'love:captions:' + getCurrentAccount().uuid
}

export function loadCaptionPreference (): void {
  try {
    captionsEnabled.set(localStorage.getItem(preferenceKey()) === 'on')
  } catch {
    captionsEnabled.set(false)
  }
}

export function setCaptionsEnabled (value: boolean): void {
  captionsEnabled.set(value)
  try {
    localStorage.setItem(preferenceKey(), value ? 'on' : 'off')
  } catch {
    // The preference remains available in the current session.
  }
}
