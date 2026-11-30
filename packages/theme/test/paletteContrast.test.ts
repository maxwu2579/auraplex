// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const styles = readFileSync(join(__dirname, '../styles/_auraplex.scss'), 'utf8')

function luminance (hex: string): number {
  const rgb = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255)
  const linear = rgb.map((channel) => channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

describe.each(['light', 'dark'])('%s theme palette', (theme) => {
  const block = styles.match(new RegExp('\\.theme-' + theme + ' \\{([^}]+)\\}'))?.[1] ?? ''
  const colors = new Map(Array.from(block.matchAll(/--theme-([\w-]+):\s*(#[\da-f]{6}|var\(--theme-[\w-]+\));/gi),
    ([, token, value]) => [token, value]))

  function lightness (token: string): number {
    const color = colors.get(token)
    if (color === undefined) throw new Error('Missing theme token ' + token)
    return color.startsWith('var(') ? lightness(color.slice(12, -1)) : luminance(color)
  }

  const readableText = ['text', 'heading', 'muted', 'accent', 'danger', 'overdue', 'warn', 'success-text', 'purple']
  const surfaces = ['surface', 'page-background', 'active-surface']
  const combinations = readableText.flatMap((text) => surfaces.map((surface) => [text, surface]))
  combinations.push(['on-accent', 'accent'], ['on-accent', 'accent-hover'])

  it.each(combinations)('%s is readable on %s', (text, surface) => {
    const values = [lightness(text), lightness(surface)]
    const contrast = (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05)
    expect(contrast).toBeGreaterThanOrEqual(4.5)
  })
})
