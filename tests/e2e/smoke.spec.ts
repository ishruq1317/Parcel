import type { Page } from '@playwright/test'
import { expect, test } from './helpers'

// The few checks that must hold on the deployed site: LIVE_URL=https://… npm run test:smoke
// They also run with the other tests, against the local build.
const live = !!process.env.LIVE_URL
const LOCALES = ['en', 'de', 'fr', 'es', 'it', 'pt']
const banner = (page: Page) => page.locator('#cc-main .cm')

test('every language serves its landing page, without a script error', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const locale of LOCALES) {
    await page.goto(`/${locale}`)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByTestId('hero-search')).toBeVisible()
  }
  expect(errors).toEqual([])
})

test('the page comes with its security policy', async ({ request }) => {
  const response = await request.get('/en')
  expect(await response.text()).toMatch(/http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'/)
  // The host adds what a meta tag cannot say.
  test.skip(!live, 'response headers are set by the host')
  expect(response.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(response.headers()['x-content-type-options']).toBe('nosniff')
})

test('robots.txt is a text file and an unknown address gets the styled 404 page', async ({ page, request }) => {
  expect(await (await request.get('/robots.txt')).text()).toMatch(/^User-agent: \*/)
  await page.goto('/en/no-such-page')
  await expect(page.getByRole('heading', { level: 1, name: 'This page is off the map' })).toBeVisible()
})

test('the legal pages say they are templates, in every language', async ({ page }) => {
  for (const locale of LOCALES) {
    await page.goto(`/${locale}/privacy`)
    await expect(page.getByTestId('template-note')).toBeVisible()
  }
})

test.describe('as a new visitor', () => {
  test.use({ fresh: true })

  test('after Reject all, nothing but the site and its backend is contacted', async ({ page, baseURL }) => {
    const own = (url: URL) => url.origin === new URL(baseURL!).origin || url.origin === (process.env.VITE_SUPABASE_URL && new URL(process.env.VITE_SUPABASE_URL).origin) || url.hostname.endsWith('.supabase.co')
    const foreign: string[] = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (/^https?:$/.test(url.protocol) && !own(url)) foreign.push(request.url())
    })
    await page.goto('/en')
    await banner(page).locator('[data-role="necessary"]').click()
    await expect(banner(page)).toBeHidden()
    for (const path of ['/en', '/en/search', '/en/login']) {
      await page.goto(path)
      await page.reload({ waitUntil: 'networkidle' })
    }
    expect(foreign).toEqual([])
    expect((await page.context().cookies()).map((c) => c.name)).toEqual(['cc_cookie'])
  })
})

test('with a backend connected, the demo opens and the map search lists plots', async ({ page }) => {
  await page.goto('/en/login')
  const demo = page.getByTestId('demo-buyer')
  await expect(demo).toBeVisible()
  test.skip(await demo.isDisabled(), 'this deployment has no backend connected yet')
  await demo.click()
  await expect(page).toHaveURL(/\/en\/search/)
  await expect(page.getByTestId('results').locator('[data-plot]').first()).toBeVisible()
})
