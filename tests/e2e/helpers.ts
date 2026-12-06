import AxeBuilder from '@axe-core/playwright'
import { createClient } from '@supabase/supabase-js'
import { expect, test as base, type Page } from '@playwright/test'

/** Tests start with the cookie banner already answered ("Reject all"), unless they ask for a fresh visitor. */
export const test = base.extend<{ fresh: boolean }>({
  fresh: [false, { option: true }],
  page: async ({ page, fresh }, run) => {
    if (!fresh) {
      // Clicks "Reject all" whenever the banner is in the way of an action.
      await page.addLocatorHandler(page.locator('#cc-main .cm'), async () => {
        await page.locator('#cc-main .cm [data-role="necessary"]').click() // by role, so it works in every language
      })
    }
    await run(page)
  },
})
export { expect }

export const uniqueEmail = (prefix = 'e2e') => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`
export const PASSWORD = 'correct horse battery 9'

/** Service-role client for test setup. Local stack only: the key comes from .env.e2e.local. */
export function admin() {
  return createClient(process.env.VITE_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
}

/** Creates a confirmed user with the given role and returns its credentials. */
export async function createUser(role: 'buyer' | 'seller' | 'admin', name = `Test ${role}`) {
  const email = uniqueEmail(role)
  const db = admin()
  const { data, error } = await db.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { role: role === 'admin' ? 'buyer' : role, display_name: name },
  })
  if (error) throw error
  if (role === 'admin') await db.from('profiles').update({ role: 'admin' }).eq('id', data.user.id).throwOnError()
  return { email, password: PASSWORD, id: data.user.id, name }
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/en/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/en\/app/)
}

/** axe finds nothing, in the light and the dark theme. */
export async function expectAccessible(page: Page) {
  for (const colorScheme of ['light', 'dark'] as const) {
    // Reduced motion: a colour still fading between themes would be measured mid-way.
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveClass(colorScheme === 'dark' ? /dark/ : /^(?!.*\bdark\b)/)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
    expect(violations.map((v) => `${colorScheme}: ${v.id} → ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

// ── Maps ──────────────────────────────────────────────────────────────────────

/** The parts of the map library the tests use; the page keeps the map on its container for them. */
export interface TestMap {
  project(at: number[]): { x: number; y: number }
  getFeatureState(feature: { source: string; id: string }): unknown
  queryRenderedFeatures(at: number[], options: { layers: string[] }): unknown[]
}
export const map = (page: Page) => page.locator('[data-map]')

/**
 * A blank basemap in place of the tile provider, so map tests do not fail when it is slow or away.
 * The Content-Security-Policy still applies first: a host it blocks never gets this far.
 */
export async function stubTiles(page: Page) {
  await page.route(/tiles\.openfreemap\.org/, (route) =>
    route.request().url().includes('/styles/')
      ? route.fulfill({
          json: {
            version: 8,
            glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
            sources: {},
            layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e8e4da' } }],
          },
        })
      : route.fulfill({ status: 200, contentType: 'application/x-protobuf', body: '' }),
  )
}

/** A visitor has to ask for the interactive map. Waits until it has drawn. */
export async function loadMap(page: Page) {
  await page.getByTestId('load-map').click()
  await expect(map(page)).toHaveAttribute('data-bbox', /\d/, { timeout: 20_000 })
}

/** The area the map shows: west, south, east, north. */
export const viewOf = async (page: Page) => (await map(page).getAttribute('data-bbox'))!.split(',').map(Number)

/** Where on the page a share of the map's width and height is. */
export async function mapPoint(page: Page, fx: number, fy: number) {
  const box = (await map(page).boundingBox())!
  return [box.x + box.width * fx, box.y + box.height * fy] as const
}

/** Where on the page a place (longitude, latitude) is. */
export async function pixelOf(page: Page, lngLat: number[]) {
  const box = (await map(page).boundingBox())!
  const p = await map(page).evaluate((el, at) => (el as unknown as { __map: TestMap }).__map.project(at), lngLat)
  return [box.x + p.x, box.y + p.y] as const
}
