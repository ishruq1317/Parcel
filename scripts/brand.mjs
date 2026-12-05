// Generates the brand assets: logo with the letters converted to paths (so it renders where the font is
// missing, such as the README), mark, favicon, app icons, the 1200×630 share image and the GitHub social preview.
// Run: npm run brand
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import opentype from 'opentype.js'

const FOREST = '#1E3A2F'
const MOSS = '#4F7A5B'
const SAND = '#F5F1E8'
const CLAY = '#C4613B'

const file = readFileSync('node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-800-normal.woff')
const font = opentype.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))

/** Text in Plus Jakarta Sans ExtraBold as an SVG path, with its width. */
function outline(text, size, letterSpacing = -0.045) {
  // Glyph by glyph: opentype.js cannot run this font's "ccmp" substitution feature, which plain Latin text does not need.
  const scale = size / font.unitsPerEm
  const path = new opentype.Path()
  let x = 0
  let previous
  for (const char of text) {
    const glyph = font.charToGlyph(char)
    if (previous) x += font.getKerningValue(previous, glyph) * scale
    path.extend(glyph.getPath(x, 0, size))
    x += glyph.advanceWidth * scale + letterSpacing * size
    previous = glyph
  }
  // Serialised by hand: opentype.js 2.0's toPathData() writes "NaN" for some coordinates.
  const n = (v) => +v.toFixed(2)
  const d = path.commands
    .map((c) =>
      c.type === 'Z'
        ? 'Z'
        : c.type === 'Q'
          ? `Q${n(c.x1)} ${n(c.y1)} ${n(c.x)} ${n(c.y)}`
          : c.type === 'C'
            ? `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`
            : `${c.type}${n(c.x)} ${n(c.y)}`,
    )
    .join('')
  return { d, width: x - letterSpacing * size }
}

// The mark: an irregular four-sided plot, one corner drawn as a filled dot. Designed on a 32×32 grid.
const mark = (stroke, scale = 1, x = 0, y = 0) =>
  `<g transform="translate(${x} ${y}) scale(${scale})"><path d="M7 9 25 5l2 18L9 27Z" fill="none" stroke="${stroke}" stroke-width="2.6" stroke-linejoin="round"/><circle cx="7" cy="9" r="3.8" fill="${CLAY}"/></g>`

function logo(color) {
  const word = outline('parcela', 40)
  const width = Math.ceil(46 + word.width + 2)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 48" width="${width}" height="48" role="img" aria-label="parcela">${mark(color, 1.25, 0, 4)}<path transform="translate(46 37)" fill="${color}" d="${word.d}"/></svg>\n`
}

const markSvg = (color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" role="img" aria-label="Parcela">${mark(color)}</svg>\n`
const iconSvg = (size = 512) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}"><rect width="64" height="64" rx="14" fill="${FOREST}"/>${mark(SAND, 1.5, 8, 8)}</svg>\n`

// The same jittered cadastral grid as src/components/PlotPattern.tsx, sized to any canvas.
function pattern(width, height, step = 110) {
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const cols = Math.ceil(width / step)
  const rows = Math.ceil(height / step)
  const pts = Array.from({ length: (cols + 1) * (rows + 1) }, (_, i) => [
    (i % (cols + 1)) * step + (rnd() - 0.5) * step * 0.46,
    Math.floor(i / (cols + 1)) * step + (rnd() - 0.5) * step * 0.46,
  ])
  const cell = (c, r) =>
    [pts[r * (cols + 1) + c], pts[r * (cols + 1) + c + 1], pts[(r + 1) * (cols + 1) + c + 1], pts[(r + 1) * (cols + 1) + c]]
      .map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`)
      .join(' ')
  let out = `<g fill="none" stroke="${MOSS}" stroke-width="1.4" stroke-linejoin="round" opacity="0.6">`
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out += `<polygon points="${cell(c, r)}"/>`
  const fc = cols - 3
  const fr = Math.floor(rows / 2)
  const dot = pts[fr * (cols + 1) + fc]
  return `${out}</g><polygon points="${cell(fc, fr)}" fill="${MOSS}" fill-opacity="0.3" stroke="${CLAY}" stroke-width="3" stroke-linejoin="round"/><circle cx="${dot[0].toFixed(1)}" cy="${dot[1].toFixed(1)}" r="9" fill="${CLAY}"/>`
}

function card(width, height) {
  const word = outline('parcela', 96)
  const line1 = outline('Find, check and buy', 64, -0.03)
  const line2 = outline('land on a map.', 64, -0.03)
  const left = 80
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${FOREST}"/>${pattern(width, height)}
<rect width="${width * 0.62}" height="${height}" fill="${FOREST}" opacity="0.88"/>
${mark(SAND, 3, left - 8, 70)}<path transform="translate(${left + 104} 150)" fill="${SAND}" d="${word.d}"/>
<path transform="translate(${left} ${height - 190})" fill="${SAND}" d="${line1.d}"/><path transform="translate(${left} ${height - 110})" fill="${SAND}" d="${line2.d}"/>
<rect x="${left}" y="${height - 70}" width="96" height="6" rx="3" fill="${CLAY}"/></svg>`
}

mkdirSync('public', { recursive: true })
mkdirSync('docs', { recursive: true })
writeFileSync('public/logo.svg', logo(FOREST))
writeFileSync('public/logo-dark.svg', logo(SAND))
writeFileSync('public/mark.svg', markSvg(FOREST))
writeFileSync('public/favicon.svg', iconSvg(64))
writeFileSync(
  'public/manifest.webmanifest',
  JSON.stringify(
    {
      name: 'Parcela',
      short_name: 'Parcela',
      description: 'Find, check and buy land on a map.',
      start_url: '.',
      display: 'standalone',
      background_color: SAND,
      theme_color: FOREST,
      icons: [
        { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    null,
    2,
  ) + '\n',
)

// Rasterise with the browser Playwright already installs for the tests.
const browser = await chromium.launch()
const page = await browser.newPage()
async function png(svg, width, height, path) {
  await page.setViewportSize({ width, height })
  await page.setContent(`<style>*{margin:0}svg{display:block}</style>${svg}`)
  await page.screenshot({ path, clip: { x: 0, y: 0, width, height } })
}
await png(iconSvg(180), 180, 180, 'public/apple-touch-icon.png')
await png(iconSvg(192), 192, 192, 'public/icon-192.png')
await png(iconSvg(512), 512, 512, 'public/icon-512.png')
await png(card(1200, 630), 1200, 630, 'public/share.png')
await png(card(1280, 640), 1280, 640, 'docs/social-preview.png')
await browser.close()
console.log('Brand assets written to public/ and docs/social-preview.png')
