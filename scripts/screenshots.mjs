// npm run screenshots [-- http://127.0.0.1:4173]
// Takes the pictures used on the landing page and in the README from the running app with its demo data,
// in the light and the dark theme, and a short GIF of drawing a boundary. Start the app first (see "Run it locally" in the README).
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import gifenc from 'gifenc'

const { GIFEncoder, applyPalette, quantize } = gifenc // a CommonJS package

const base = process.argv[2] ?? 'http://127.0.0.1:4173'
const out = 'docs/screenshots'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
// A fictional outline for the wizard picture, uploaded the way a seller would upload a file.
const outline = { type: 'Polygon', coordinates: [[[-7.6, 38.84], [-7.5978, 38.8404], [-7.5972, 38.8391], [-7.5984, 38.8383], [-7.6003, 38.8388], [-7.6, 38.84]]] }

for (const theme of ['light', 'dark']) {
  const open = async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: theme, locale: 'en-GB' })
    const page = await context.newPage()
    const shot = async (name) => {
      await page.waitForTimeout(700)
      await page.screenshot({ path: `${out}/${name}-${theme}.jpg`, type: 'jpeg', quality: 80 })
      console.log(`${name}-${theme}.jpg`)
    }
    // The map has drawn and its tiles have arrived.
    const mapReady = async () => {
      await page.locator('[data-map][data-bbox]').first().waitFor()
      await page.waitForLoadState('networkidle').catch(() => {})
      await page.waitForTimeout(2500)
    }
    return { context, page, shot, mapReady }
  }

  // A visitor who allowed the map: search, a plot page, a comparison.
  {
    const { context, page, shot, mapReady } = await open()
    await page.goto(`${base}/en/search`)
    await page.getByRole('button', { name: 'Accept all' }).click()
    await mapReady()
    await shot('search')
    const ids = await page.getByTestId('results').locator('[data-plot]').evaluateAll((cards) => cards.slice(0, 3).map((card) => card.getAttribute('data-plot')))
    await page.goto(`${base}/en/plot/${ids[0]}`)
    await mapReady()
    await shot('plot')
    await page.goto(`${base}/en/compare?ids=${ids.join(',')}`)
    await page.getByTestId('compare-table').waitFor()
    await shot('compare')
    await context.close()
  }

  // The demo seller: listings with their numbers, the pipeline, and the listing wizard with an uploaded boundary.
  {
    const { context, page, shot, mapReady } = await open()
    await page.goto(`${base}/en/login`)
    await page.getByRole('button', { name: 'Reject all' }).click()
    await page.getByTestId('demo-seller').click()
    await page.getByTestId('listing-stats').first().waitFor()
    await shot('listings')
    await page.goto(`${base}/en/app/pipeline`)
    await page.getByTestId('pipeline').locator('[data-enquiry]').first().waitFor()
    await shot('pipeline')
    await page.goto(`${base}/en/app`)
    await page.getByTestId('new-listing').click()
    await mapReady()
    await page.getByTestId('boundary-file').setInputFiles({ name: 'plot.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(JSON.stringify(outline)) })
    await page.getByTestId('live-area').waitFor()
    await mapReady()
    await shot('wizard')
    await context.close()
  }

  // The demo buyer: the sample conversation.
  {
    const { context, page, shot } = await open()
    await page.goto(`${base}/en/login`)
    await page.getByRole('button', { name: 'Reject all' }).click()
    await page.getByTestId('demo-buyer').click()
    await page.waitForURL(/\/en\/search/)
    await page.goto(`${base}/en/app/enquiries`)
    await page.getByTestId('enquiries').locator('[data-enquiry]').getByRole('link').first().click()
    await page.getByTestId('thread').getByTestId('viewing-request').waitFor()
    await shot('thread')
    await context.close()
  }
}
// Drawing a boundary, corner by corner, as a GIF: the area and the price per m² follow the shape.
{
  const size = { width: 880, height: 840 }
  const context = await browser.newContext({ viewport: size, colorScheme: 'light', locale: 'en-GB' })
  const page = await context.newPage()
  await page.goto(`${base}/en/login`)
  await page.getByRole('button', { name: 'Reject all' }).click()
  await page.getByTestId('demo-seller').click()
  await page.getByTestId('new-listing').click()
  const map = page.locator('[data-map][data-bbox]').first()
  await map.waitFor()
  await page.getByTestId('draw-undo').waitFor()
  const ring = outline.coordinates[0]
  await map.evaluate((el, to) => el.__map.jumpTo({ center: to, zoom: 15.6 }), [-7.5988, 38.8393])
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(2500)
  // The frame: the map, right under the header, down to the measured area.
  await map.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 76))
  await page.waitForTimeout(300)

  // A second, empty page turns each screenshot into plain pixels for the encoder.
  const decoder = await context.newPage()
  const pixels = async () =>
    Uint8Array.from(
      await decoder.evaluate(async (png) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
        const canvas = new OffscreenCanvas(image.width, image.height)
        const draw = canvas.getContext('2d')
        draw.drawImage(image, 0, 0)
        return Array.from(draw.getImageData(0, 0, image.width, image.height).data)
      }, (await page.screenshot({ type: 'png' })).toString('base64')),
    )

  const frames = [await pixels()]
  let at
  for (const corner of ring) {
    const box = await map.boundingBox()
    const p = await map.evaluate((el, to) => el.__map.project(to), corner)
    const to = [box.x + p.x, box.y + p.y]
    // Two steps on the way, so the line can be seen following the pointer.
    for (const share of at ? [0.5, 1] : [1]) {
      await page.mouse.move(...to.map((v, i) => (at ? at[i] + (v - at[i]) * share : v)))
      await page.waitForTimeout(120)
      if (share < 1) frames.push(await pixels())
    }
    await page.mouse.click(...to)
    await page.waitForTimeout(250)
    frames.push(await pixels())
    at = to
  }
  await page.getByTestId('live-area').waitFor()
  await page.mouse.move(40, 40)
  await page.waitForTimeout(400)
  frames.push(await pixels())

  // One palette for all frames, taken from the first and the last; index 255 means "same as before".
  const both = new Uint8Array(frames[0].length * 2)
  both.set(frames[0])
  both.set(frames.at(-1), frames[0].length)
  const palette = quantize(both, 255)
  const gif = GIFEncoder()
  let before
  frames.forEach((frame, i) => {
    const index = applyPalette(frame, palette)
    const changed = before ? index.map((colour, p) => (colour === before[p] ? 255 : colour)) : index
    gif.writeFrame(changed, size.width, size.height, { palette: i ? undefined : palette, delay: i === frames.length - 1 ? 3500 : i ? 420 : 900, transparent: i > 0, transparentIndex: 255, dispose: 1 })
    before = index
  })
  gif.finish()
  writeFileSync(`${out}/draw-boundary.gif`, gif.bytes())
  console.log(`draw-boundary.gif ${Math.round(gif.bytes().length / 1024)} kB, ${frames.length} frames`)
  await context.close()
}
await browser.close()
