import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Colour contrast, measured rather than eyeballed.
 *
 * This tablet is read at arm's length, often by somebody older, sometimes in a
 * hall with the lights down. A pairing that looks fine on a laptop at 30cm can
 * be unreadable there, and "it looks alright to me" is not a check anybody can
 * repeat.
 *
 * Every pair below is one the app actually paints, taken from the real tokens
 * file so a palette change is caught here rather than in the room. WCAG AA
 * wants 4.5:1 for body text and 3:1 for large text and for the edges of
 * controls; those are the thresholds used.
 */

const css = readFileSync(resolve(__dirname, 'tokens.css'), 'utf8')

/** The token values for one theme, read straight out of the stylesheet. */
function palette(theme: 'light' | 'dark'): Record<string, string> {
  const block =
    theme === 'light'
      ? css.slice(css.indexOf(':root {'), css.indexOf('@media (prefers-color-scheme: dark)'))
      : css.slice(css.indexOf(":root[data-theme='dark']"))
  const out: Record<string, string> = {}
  for (const [, name, value] of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    if (name && value) out[name] = value
  }
  return out
}

function luminance(hex: string): number {
  const channel = (i: number): number => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2)
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05)
}

/** text token, background token, minimum, what it is. */
const PAIRS: Array<[string, string, number, string]> = [
  ['ink', 'ground', 4.5, 'body text on the page'],
  ['ink', 'surface', 4.5, 'body text on a card'],
  ['ink', 'surface-2', 4.5, 'body text on a raised panel'],
  ['muted', 'ground', 4.5, 'the explaining text under a control'],
  ['muted', 'surface', 4.5, 'the explaining text on a card'],
  ['on-brand', 'brand', 4.5, 'the label on the main button'],
  ['brand', 'surface', 4.5, 'a link, and the small-group name'],
  ['brand', 'brand-soft', 4.5, "the chosen person's card at the door"],
  ['alert', 'surface', 4.5, 'a warning'],
  ['alert', 'alert-soft', 4.5, 'a warning banner'],
  ['warn', 'warn-soft', 4.5, 'a caution banner'],
  ['info', 'info-soft', 4.5, 'an information banner'],
  ['accent', 'surface', 3, 'the accent, used on large figures only'],
  ['ink', 'accent-soft', 4.5, 'the text of a warning banner'],
  // The edge of a form field is the only thing marking it: inputs sit on cards
  // painted the same colour. --line stays decorative and is not asserted.
  ['field-line', 'surface', 3, 'the edge of a box you type into'],
]

describe.each(['light', 'dark'] as const)('%s theme contrast', (theme) => {
  const colours = palette(theme)

  it('reads every colour out of the stylesheet', () => {
    // A typo in the parsing would silently test nothing at all.
    expect(Object.keys(colours).length).toBeGreaterThan(15)
    expect(colours.ink).toMatch(/^#[0-9a-f]{6}$/i)
  })

  it.each(PAIRS)('%s on %s is readable (%s:1) — %s', (fg, bg, min) => {
    const front = colours[fg]
    const back = colours[bg]
    expect(front, `--${fg} missing from the ${theme} palette`).toBeTruthy()
    expect(back, `--${bg} missing from the ${theme} palette`).toBeTruthy()
    const value = ratio(front ?? '#000000', back ?? '#ffffff')
    expect(
      Math.round(value * 100) / 100,
      `--${fg} on --${bg} is ${value.toFixed(2)}:1, below ${min}:1`,
    ).toBeGreaterThanOrEqual(min)
  })
})
