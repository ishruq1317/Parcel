import type { Browser, Page } from '@playwright/test'
import { FIXTURE_AREA_M2, fixturePolygon, selfIntersecting } from '../fixtures'
import { createUser, expect, expectAccessible, map, pixelOf, signIn, stubTiles, test, type TestMap } from './helpers'

type WithMap = { __map: TestMap & { jumpTo(to: { center: number[]; zoom: number }): void } }
const corners = fixturePolygon.coordinates[0]
const centre = [(corners[0][0] + corners[2][0]) / 2, (corners[0][1] + corners[2][1]) / 2]
const within1Percent = (m2: number) => Math.abs(m2 - FIXTURE_AREA_M2) / FIXTURE_AREA_M2 < 0.01
const liveArea = async (page: Page) => Number(await page.getByTestId('live-area').getAttribute('data-m2'))
const saved = (page: Page) => expect(page.getByTestId('save-state')).toHaveAttribute('data-state', 'saved')
const geojson = (geometry: unknown, name = 'plot.geojson') => ({ name, mimeType: 'application/geo+json', buffer: Buffer.from(JSON.stringify({ type: 'Feature', properties: {}, geometry })) })
const kml = {
  name: 'plot.kml',
  mimeType: 'application/vnd.google-earth.kml+xml',
  buffer: Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>Plot</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${corners.map((c) => `${c[0]},${c[1]},0`).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>`,
  ),
}

/** A page for someone else: its own cookies and storage, with the banner answered. */
async function another(browser: Browser) {
  const page = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, locale: 'en-GB' })).newPage()
  await page.addLocatorHandler(page.locator('#cc-main .cm'), async () => {
    await page.locator('#cc-main .cm').getByRole('button', { name: 'Reject all' }).click()
  })
  return page
}

/** Signs in as a new seller and opens the wizard on a fresh draft. Returns the listing's id. */
async function newListing(page: Page) {
  await stubTiles(page)
  await signIn(page, (await createUser('seller')).email)
  await page.getByTestId('new-listing').click()
  await expect(page).toHaveURL(/\/app\/listings\/[0-9a-f-]{36}$/)
  return page.url().split('/').pop()!
}

/** Clicks the given places on the map, then the first one again to close the shape. */
async function draw(page: Page, ring: number[][]) {
  await expect(map(page)).toHaveAttribute('data-bbox', /\d/, { timeout: 20_000 })
  await expect(page.getByTestId('draw-undo')).toBeVisible()
  await map(page).evaluate((el, to) => (el as unknown as WithMap).__map.jumpTo({ center: to, zoom: 16.5 }), centre)
  for (const corner of ring) await page.mouse.click(...(await pixelOf(page, corner)))
}

async function fillDetails(page: Page, title: string) {
  await page.getByTestId('listing-title').fill(title)
  await page.getByTestId('land-use-agricultural').click()
  await page.getByTestId('listing-price').fill('40000')
  await page.getByTestId('listing-place').fill('near Évoramonte')
  await page.getByTestId('access-track').click()
  await page.getByTestId('listing-water').click()
}

test('a seller draws a boundary, adds details, photos and a document, and a reviewer publishes and verifies the listing', async ({ page, browser }) => {
  test.slow()
  const id = await newListing(page)

  // Step 1: the area appears while drawing and is within 1 % of the known 2 ha.
  await draw(page, corners)
  expect(within1Percent(await liveArea(page))).toBe(true)
  await saved(page)

  // Step 2
  await page.getByTestId('wizard-next').click()
  await fillDetails(page, 'Test field with a drawn boundary')
  await expect(page.getByText(/That is €\s?2\.0\d\/m²/)).toBeVisible()
  await saved(page)

  // Step 3: a photo that carries a location inside it, a file that only claims to be a photo, and a document.
  await page.getByTestId('wizard-next').click()
  const jpeg = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 320
      canvas.height = 240
      canvas.getContext('2d')!.fillRect(20, 20, 200, 100)
      return canvas.toDataURL('image/jpeg').split(',')[1]
    }),
    'base64',
  )
  const exif = Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\0', 'latin1'), Buffer.from('GPS 38.7495N 7.7200W')])
  const withExif = Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 0xff]), exif, jpeg.subarray(2)])
  expect(withExif.includes('GPS 38.7495N')).toBe(true)
  await page.getByTestId('photo-file').setInputFiles([
    { name: 'field.jpg', mimeType: 'image/jpeg', buffer: withExif },
    { name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('this is not a picture') },
  ])
  const photo = page.getByTestId('photo-list').locator('img')
  await expect(photo).toHaveCount(1)
  await expect(page.getByTestId('upload-problems')).toContainText('notes.jpg: This file could not be read as a picture.')
  const stored = Buffer.from(await (await page.request.get((await photo.getAttribute('src'))!)).body())
  expect(stored.subarray(0, 2).toString('hex')).toBe('ffd8')
  expect(stored.includes('Exif')).toBe(false)
  expect(stored.includes('GPS 38.7495N')).toBe(false)

  await page.getByTestId('document-file').setInputFiles({ name: 'land-register.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% test document\n') })
  await expect(page.getByTestId('document-list')).toContainText('land-register.pdf')

  // Step 4
  await page.getByTestId('wizard-next').click()
  await expect(page.getByTestId('ready')).toBeVisible()
  await page.getByTestId('wizard-submit').click()
  await expect(page).toHaveURL(/\/en\/app$/)
  const row = page.locator(`[data-listing="${id}"]`)
  await expect(row.getByTestId('listing-status')).toHaveText('In review')

  // Not public yet.
  const visitor = await another(browser)
  await visitor.goto(`/en/plot/${id}`)
  await expect(visitor.getByRole('heading', { name: 'This plot is not available' })).toBeVisible()

  // A reviewer sees the listing with its document, publishes it, then gives it the Verified badge.
  const reviewer = await another(browser)
  await signIn(reviewer, (await createUser('admin')).email)
  const waiting = reviewer.getByTestId('review-queue').locator(`[data-listing="${id}"]`)
  await expect(waiting.getByTestId('open-document')).toHaveText('land-register.pdf')
  await waiting.getByTestId('approve').click()
  await expect(waiting).toHaveCount(0)
  await reviewer.getByTestId('tab-checks').click()
  await reviewer.getByTestId('review-checks').locator(`[data-listing="${id}"]`).getByTestId('verify').click()
  await expect(reviewer.getByText('The listing now carries the Verified badge.')).toBeVisible()

  // Now anyone can see it, with the area the server computed from the boundary.
  const answer = visitor.waitForResponse((r) => r.url().includes('/rpc/get_plot'))
  await visitor.reload()
  const plot = (await (await answer).json()) as { area_m2: number; verified: boolean; photos: unknown[] }
  expect(within1Percent(plot.area_m2)).toBe(true)
  expect(plot).toMatchObject({ verified: true, photos: [expect.anything()] })
  await expect(visitor.getByRole('heading', { level: 1, name: 'Test field with a drawn boundary' })).toBeVisible()
  await expect(visitor.getByText('Verified', { exact: true }).first()).toBeVisible()
  // The ownership document is not part of what a visitor receives.
  expect(JSON.stringify(plot)).not.toContain('land-register')
})

test('a boundary that crosses itself is refused with a clear message, from a file and from a drawing; a draft survives a reload', async ({ page }) => {
  test.slow()
  await newListing(page)
  await expect(map(page)).toHaveAttribute('data-bbox', /\d/, { timeout: 20_000 })

  await page.getByTestId('boundary-file').setInputFiles(geojson(selfIntersecting))
  await expect(page.getByTestId('boundary-file-error')).toHaveText('The boundary crosses itself. Move a corner so that no two sides cross.')
  await page.getByTestId('boundary-file').setInputFiles({ name: 'notes.geojson', mimeType: 'application/geo+json', buffer: Buffer.from('{"type":"Point","coordinates":[0,0]}') })
  await expect(page.getByTestId('boundary-file-error')).toContainText('No usable outline in this file.')
  await expect(page.getByTestId('live-area')).toHaveCount(0)

  // A KML file with the same plot is accepted and measured.
  await page.getByTestId('boundary-file').setInputFiles(kml)
  await expect(page.getByTestId('boundary-file-error')).toHaveCount(0)
  expect(within1Percent(await liveArea(page))).toBe(true)
  await saved(page)

  // The draft is there again after a reload, and is listed as a draft.
  await page.getByTestId('step-details').click()
  await page.getByTestId('listing-title').fill('Half-finished listing')
  await saved(page)
  await page.reload()
  expect(within1Percent(await liveArea(page))).toBe(true)
  await page.getByTestId('step-details').click()
  await expect(page.getByTestId('listing-title')).toHaveValue('Half-finished listing')

  // Drawn by hand as a bow-tie: shown, explained, and it cannot be sent.
  await page.getByTestId('step-boundary').click()
  await expect(page.getByTestId('draw-undo')).toBeVisible()
  await page.getByTestId('draw-delete').click()
  await expect(page.getByTestId('boundary-message')).toContainText('Draw the boundary first')
  await draw(page, selfIntersecting.coordinates[0])
  await expect(page.getByTestId('boundary-message')).toHaveText('The boundary crosses itself. Move a corner so that no two sides cross.')
  await page.getByTestId('step-review').click()
  await expect(page.getByTestId('gaps')).toContainText('The boundary crosses itself.')
  await expect(page.getByTestId('wizard-submit')).toBeDisabled()

  // Deleting asks first.
  await page.getByRole('link', { name: 'Finish later' }).click()
  const row = page.getByTestId('my-listings').locator('[data-listing]')
  await expect(row.getByTestId('listing-status')).toHaveText('Draft')
  await row.getByTestId('delete-listing').click()
  await page.getByTestId('confirm-delete').click()
  await expect(row).toHaveCount(0)
  await expect(page.getByText('No listings yet')).toBeVisible()
})

test('a demo seller publishes in their own sandbox, where nobody else can see the listing', async ({ page, browser }) => {
  test.slow()
  await stubTiles(page)
  await page.goto('/en/login')
  await page.getByTestId('demo-seller').click()
  await page.getByTestId('new-listing').click()
  await expect(page).toHaveURL(/\/app\/listings\/[0-9a-f-]{36}$/)
  const id = page.url().split('/').pop()!

  await page.getByTestId('boundary-file').setInputFiles(geojson(fixturePolygon))
  expect(within1Percent(await liveArea(page))).toBe(true)
  await page.getByTestId('visibility-approximate').click()
  await page.getByTestId('wizard-next').click()
  await fillDetails(page, 'Demo plot from the sandbox')
  await page.getByTestId('step-review').click()
  await page.getByTestId('wizard-submit').click()

  const row = page.locator(`[data-listing="${id}"]`)
  await expect(row.getByTestId('listing-status')).toHaveText('In review')
  await expect(row).toContainText('Demo sandbox')
  await row.getByTestId('demo-approve').click()
  await expect(row.getByTestId('listing-status')).toHaveText('Published')

  // The owner sees their listing; a visitor does not, on its page or in the search.
  await row.getByRole('link', { name: 'View' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Demo plot from the sandbox' })).toBeVisible()
  await expect(page.getByText('This is your listing. Status: Published.')).toBeVisible()
  const visitor = await another(browser)
  await visitor.goto(`/en/plot/${id}`)
  await expect(visitor.getByRole('heading', { name: 'This plot is not available' })).toBeVisible()
  await visitor.goto('/en/search')
  await expect(visitor.getByTestId('result-count')).toHaveText(/^\d+ plots/)
  await expect(visitor.locator(`[data-plot="${id}"]`)).toHaveCount(0)
})

test('a buyer reports a listing and a reviewer deals with the report', async ({ page, browser }) => {
  const plot = '/en/plot/10000000-0000-4000-8000-000000000002'
  await page.goto(plot)
  await expect(page.getByRole('link', { name: 'Sign in to report this listing' })).toBeVisible()

  await signIn(page, (await createUser('buyer')).email)
  await page.goto(plot)
  const details = `Checked on site, report ${Date.now()}`
  await page.getByTestId('report-listing').click()
  await page.getByTestId('report-wrong_details').click()
  await page.getByTestId('report-details').fill(details)
  await page.getByTestId('send-report').click()
  await expect(page.getByText('Thank you. A reviewer will look at it.')).toBeVisible()

  const reviewer = await another(browser)
  await signIn(reviewer, (await createUser('admin')).email)
  await reviewer.getByTestId('tab-reports').click()
  const report = reviewer.getByTestId('review-reports').locator('[data-report]').filter({ hasText: details })
  await expect(report).toContainText('The boundary, area or details are wrong')
  await report.getByTestId('resolve-report').click()
  await expect(report).toHaveCount(0)
})

test('the seller and reviewer pages are accessible in both themes', async ({ page, browser }) => {
  test.slow()
  await newListing(page)
  await expect(map(page)).toHaveAttribute('data-bbox', /\d/, { timeout: 20_000 })
  await page.getByTestId('boundary-file').setInputFiles(geojson(fixturePolygon))
  await expect(page.getByTestId('live-area')).toBeVisible()
  await expectAccessible(page)
  for (const step of ['details', 'media', 'review']) {
    await page.getByTestId(`step-${step}`).click()
    await expectAccessible(page)
  }
  await page.getByRole('link', { name: 'Finish later' }).click()
  await expect(page.getByTestId('my-listings').locator('[data-listing]')).toHaveCount(1)
  await expectAccessible(page)

  const reviewer = await another(browser)
  await signIn(reviewer, (await createUser('admin')).email)
  await expect(reviewer.getByTestId('review-queue')).toBeVisible()
  await expectAccessible(reviewer)
})
