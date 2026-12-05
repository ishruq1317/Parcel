import type { Page } from '@playwright/test'
import { expect, expectAccessible, loadMap, map, mapPoint, stubTiles, test, viewOf, type TestMap } from './helpers'

// The seed's demo plots: 40 around five towns in the Alentejo, seven of them with an approximate location.
const EXACT = '10000000-0000-4000-8000-000000000001'
const APPROXIMATE = '10000000-0000-4000-8000-000000000005'

const count = (page: Page) => page.getByTestId('result-count')
const cards = (page: Page) => page.getByTestId('results').locator('[data-plot]')
const total = async (page: Page) => {
  await expect(count(page)).toHaveText(/^\d+ plots?/)
  return Number.parseInt((await count(page).textContent())!)
}
// Code passed to the page cannot use helpers from this file, so the cast is spelled out there.
type WithMap = { __map: TestMap }

test('filters narrow the list, are kept in the URL and survive a reload', async ({ page }) => {
  await page.goto('/en/search')
  const all = await total(page)
  expect(all).toBeGreaterThan(20)
  await expect(cards(page)).toHaveCount(all)

  await page.getByTestId('open-filters').click()
  // A range the wrong way round is explained, not sent.
  await page.getByTestId('price-min').fill('50000')
  await page.getByTestId('price-max').fill('40000')
  await page.getByTestId('apply-filters').click()
  await expect(page.getByText('The first value must not be larger than the second.')).toBeVisible()
  await expect(page.getByTestId('price-max')).toHaveAttribute('aria-invalid', 'true')

  await page.getByTestId('price-min').fill('')
  await page.getByTestId('flag-road').click()
  await page.getByTestId('apply-filters').click()
  await expect(page).toHaveURL(/price=-40000/)
  await expect(page).toHaveURL(/road=1/)
  await expect.poll(() => total(page)).toBeLessThan(all)
  const some = await total(page)
  expect(some).toBeGreaterThan(0)
  await expect(cards(page)).toHaveCount(some)
  // Every plot left has a road or a track.
  await expect(cards(page).filter({ hasText: /Paved road|Unpaved track/ })).toHaveCount(some)

  // Other tests publish plots while this one runs: a count may grow between two readings, never shrink.
  await page.reload()
  expect(await total(page)).toBeGreaterThanOrEqual(some)
  await page.getByTestId('open-filters').click()
  await expect(page.getByTestId('price-max')).toHaveValue('40000')
  await expect(page.getByTestId('flag-road')).toBeChecked()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page).not.toHaveURL(/price=|road=/)
  await expect.poll(() => total(page)).toBeGreaterThanOrEqual(all)
})

test('a visitor who rejected optional cookies gets a still map, and the interactive one only after asking for it', async ({ page }) => {
  const external: string[] = []
  page.on('request', (r) => {
    if (/openfreemap|maptiler|komoot/.test(r.url())) external.push(r.url())
  })
  await stubTiles(page)
  await page.goto('/en/search')
  await total(page)
  await expect(page.getByTestId('still-map')).toBeVisible()
  await expect(page.getByTestId('place-search')).toHaveCount(0)
  expect(external).toEqual([])

  await loadMap(page)
  expect(external.length).toBeGreaterThan(0)
  await expect(page.getByTestId('place-search')).toBeVisible()

  // Taking the choice back in "Cookie settings" brings the still map back without a reload.
  await page.getByTestId('cookie-settings').click()
  const settings = page.locator('#cc-main .pm')
  await settings
    .locator('.section__toggle-wrapper')
    .filter({ has: page.locator('input[value="external_media"]') })
    .click()
  await settings.getByRole('button', { name: 'Save my choices' }).click()
  await expect(page.getByTestId('still-map')).toBeVisible()
  await expect(map(page)).toHaveCount(0)
})

test('moving the map and "Search this area" updates the list and the URL, and a reload restores the view and the filters', async ({ page }) => {
  await stubTiles(page)
  await page.goto('/en/search?water=1')
  await loadMap(page)
  const before = await total(page)
  await expect(page.getByTestId('search-this-area')).toHaveCount(0)

  // Drag the map so that only the western towns stay in view.
  const [x, y] = await mapPoint(page, 0.2, 0.5)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 200, y, { steps: 8 })
  await page.mouse.move(x + 400, y, { steps: 8 })
  await page.mouse.up()
  await page.getByTestId('search-this-area').click()

  await expect(page).toHaveURL(/bbox=/)
  await expect.poll(() => total(page)).toBeLessThan(before)
  const after = await total(page)
  const url = new URL(page.url())
  expect(url.searchParams.get('water')).toBe('1')
  const view = await viewOf(page)
  const searched = url.searchParams.get('bbox')!.split(',').map(Number)
  searched.forEach((v, i) => expect(v).toBeCloseTo(view[i], 3))
  await expect(page.getByTestId('search-this-area')).toHaveCount(0)

  // The choice to load the map was recorded, so the reload shows it again, at the same place.
  await page.reload()
  await expect(map(page)).toHaveAttribute('data-bbox', /\d/, { timeout: 20_000 })
  const restored = await viewOf(page)
  restored.forEach((v, i) => expect(v).toBeCloseTo(view[i], 3))
  expect(await total(page)).toBe(after)
  await page.getByTestId('open-filters').click()
  await expect(page.getByTestId('flag-water')).toBeChecked()
})

test('a result and its outline on the map highlight each other', async ({ page }) => {
  await stubTiles(page)
  await page.goto('/en/search')
  await loadMap(page)
  await total(page)
  const card = cards(page).first()
  const id = (await card.getAttribute('data-plot'))!

  // Clicking a card (not its title) flies the map to the plot, which then sits in the middle.
  await card.click({ position: { x: 20, y: 20 } })
  await expect
    .poll(
      async () => {
        const [west, , east] = await viewOf(page)
        return east - west
      },
      { timeout: 20_000 },
    )
    .toBeLessThan(0.05)
  await card.hover({ position: { x: 20, y: 20 } })
  await expect.poll(() => map(page).evaluate((el, plot) => (el as unknown as WithMap).__map.getFeatureState({ source: 'plots', id: plot }), id)).toEqual({ hover: true })

  const box = (await map(page).boundingBox())!
  const middle = [box.width / 2, box.height / 2]
  await expect.poll(() => map(page).evaluate((el, at) => (el as unknown as WithMap).__map.queryRenderedFeatures(at, { layers: ['plots-fill', 'points'] }).length, middle)).toBeGreaterThan(0)
  const [cx, cy] = await mapPoint(page, 0.5, 0.5)
  await page.mouse.move(cx + 3, cy + 3)
  await page.mouse.move(cx, cy)
  await expect(card).toHaveClass(/ring-2/)
  // Choosing it on the map keeps it marked after the pointer has left.
  await page.mouse.click(cx, cy)
  await page.mouse.move(...(await mapPoint(page, 0.02, 0.98)))
  await expect(card).toHaveClass(/ring-2/)
})

test('a drawn area limits the search to it and is kept in the URL', async ({ page }) => {
  await stubTiles(page)
  await page.goto('/en/search')
  await loadMap(page)
  const all = await total(page)

  await page.getByTestId('draw-area').click()
  await expect(page.getByTestId('draw-undo')).toBeVisible()
  await expect(page.getByTestId('use-area')).toBeDisabled()
  // Four corners around the western part of the map, then the first corner again to close the shape.
  const corners = [
    [0.05, 0.25],
    [0.4, 0.25],
    [0.4, 0.9],
    [0.05, 0.9],
    [0.05, 0.25],
  ]
  for (const [fx, fy] of corners) await page.mouse.click(...(await mapPoint(page, fx, fy)))
  await page.getByTestId('use-area').click()

  await expect(page).toHaveURL(/shape=/)
  await expect(count(page)).toContainText('in the area you drew')
  await expect.poll(() => total(page)).toBeLessThan(all)
  const inside = await total(page)
  expect(inside).toBeGreaterThan(0)

  await page.reload()
  await expect(count(page)).toContainText('in the area you drew')
  expect(await total(page)).toBe(inside)
  await page.getByTestId('clear-area').click()
  await expect(page).not.toHaveURL(/shape=/)
})

test('a plot page shows what the boundary says: area, price per m², comparison and similar plots', async ({ page }) => {
  await page.goto(`/en/plot/${EXACT}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByTestId('demo-badge').first()).toBeVisible()
  await expect(page.getByText('This is a demo listing.', { exact: false }).first()).toBeVisible()
  await expect(page.getByTestId('plot-price')).toHaveText(/€/)
  await expect(page.getByTestId('still-map')).toBeVisible()

  await expect(page.getByTestId('plot-area')).toHaveText(/m².*ha/)
  await page.getByTestId('units-imperial').click()
  await expect(page.getByTestId('plot-area')).toHaveText(/m².*ac/)
  await page.getByTestId('units-metric').click()
  await expect(page.getByTestId('plot-area')).toHaveText(/m².*ha/)

  await expect(page.getByTestId('price-comparison')).toContainText('This is not a valuation.')
  await expect(page.getByTestId('similar-plots').locator('[data-plot]').first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open in my maps app' })).toBeVisible()
  await expectAccessible(page)
})

test('a plot with an approximate location says so and gets a circle, not the boundary', async ({ page }) => {
  const answer = page.waitForResponse((r) => r.url().includes('/rpc/get_plot'))
  await page.goto(`/en/plot/${APPROXIMATE}`)
  const plot = (await (await answer).json()) as { exact_shown: boolean; approximate: boolean; geometry: { coordinates: number[][][] } }
  expect(plot).toMatchObject({ exact_shown: false, approximate: true })
  // A circle around a rounded point has many corners; the seed's real boundaries have a handful.
  expect(plot.geometry.coordinates[0].length).toBeGreaterThan(16)
  await expect(page.getByText('The seller shares the exact boundary only with buyers whose enquiry they have accepted.', { exact: false }).first()).toBeVisible()
})

test('a plot that does not exist gets a clear page', async ({ page }) => {
  await page.goto('/en/plot/10000000-0000-4000-8000-0000000000ff')
  await expect(page.getByRole('heading', { name: 'This plot is not available' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Back to the map' })).toBeVisible()
})

test('the search page is accessible in both themes, with the still map, the interactive one and the filters open', async ({ page }) => {
  // Six full-page checks, three of them with a map.
  test.slow()
  await stubTiles(page)
  await page.goto('/en/search')
  await total(page)
  await expectAccessible(page)
  await loadMap(page)
  await expectAccessible(page)
  await page.getByTestId('open-filters').click()
  await expect(page.getByTestId('filters-form')).toBeVisible()
  await expectAccessible(page)
})
