// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
export interface LinkDraft {
  url: string
  title: string
  description: string
}

export function firstLink (text: string): string {
  return text.match(/https?:\/\/[^\s<>"']+/i)?.[0].replace(/[.,;!?)，。；！）]+$/, '') ?? ''
}
