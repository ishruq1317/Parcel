import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

// Checks every text/background pair of the design tokens against WCAG AA (4.5:1), in both themes.
const css = readFileSync('src/index.css', 'utf8')
const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`)
  return Object.fromEntries([...css.slice(start, css.indexOf('}', start)).matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]))
}
const light = block(':root')
const themes = { light, dark: { ...light, ...block('.dark') } }

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const pairs = [
  ['foreground', 'background'],
  ['foreground', 'card'],
  ['foreground', 'muted'],
  ['muted-foreground', 'background'],
  ['muted-foreground', 'card'],
  ['muted-foreground', 'muted'],
  ['primary-foreground', 'primary'],
  ['secondary-foreground', 'secondary'],
  ['accent-foreground', 'accent'],
  ['clay-text', 'background'],
  ['clay-text', 'card'],
  ['destructive', 'background'],
  ['destructive', 'card'],
  ['background', 'destructive'],
] as const

describe.each(Object.entries(themes))('%s theme', (_name, tokens) => {
  test.each(pairs)('%s on %s passes AA', (fg, bg) => {
    expect(contrast(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(4.5)
  })
  test('white on the call-to-action colour passes AA', () => {
    expect(contrast('#FFFFFF', tokens['clay-strong'])).toBeGreaterThanOrEqual(4.5)
  })
  test('input borders are visible against the page (3:1)', () => {
    expect(contrast(tokens.input, tokens.background)).toBeGreaterThanOrEqual(3)
  })
})
