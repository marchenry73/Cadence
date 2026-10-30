import sharp from 'sharp'
import { mkdirSync } from 'node:fs'

/**
 * Generates the app icons from one inline SVG, so nothing binary needs to be
 * committed by hand and the brand colour has a single source of truth.
 *
 * The maskable variants keep the mark inside the safe circle Android crops to,
 * which is why they are drawn smaller on a full-bleed background.
 */

const BRAND = '#0F4D3F'
const ON_BRAND = '#FFFFFF'

const mark = (size, inset) => {
  const s = size
  const c = s / 2
  const r = (s / 2) * inset
  const stroke = s * 0.085 * inset
  // A check mark inside a ring: the same shape as the confirmation screen.
  const p1 = [c - r * 0.42, c + r * 0.02]
  const p2 = [c - r * 0.1, c + r * 0.36]
  const p3 = [c + r * 0.46, c - r * 0.34]
  return `
    <circle cx="${c}" cy="${c}" r="${r * 0.86}" fill="none" stroke="${ON_BRAND}"
            stroke-width="${stroke * 0.55}" opacity="0.5"/>
    <path d="M ${p1[0]} ${p1[1]} L ${p2[0]} ${p2[1]} L ${p3[0]} ${p3[1]}"
          fill="none" stroke="${ON_BRAND}" stroke-width="${stroke}"
          stroke-linecap="round" stroke-linejoin="round"/>
  `
}

const svg = (size, { maskable }) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" ${maskable ? '' : `rx="${size * 0.22}"`} fill="${BRAND}"/>
  ${mark(size, maskable ? 0.62 : 0.82)}
</svg>`

mkdirSync('public/icons', { recursive: true })

const targets = [
  ['public/icons/icon-192.png', 192, { maskable: false }],
  ['public/icons/icon-512.png', 512, { maskable: false }],
  ['public/icons/maskable-192.png', 192, { maskable: true }],
  ['public/icons/maskable-512.png', 512, { maskable: true }],
  ['public/icons/apple-touch-icon.png', 180, { maskable: false }],
  ['public/favicon.png', 64, { maskable: false }],
]

for (const [path, size, opts] of targets) {
  await sharp(Buffer.from(svg(size, opts))).png().toFile(path)
  console.log('wrote', path)
}
