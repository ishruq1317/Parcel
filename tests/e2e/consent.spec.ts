import { readdirSync, readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, expectAccessible, test } from './helpers'

// These tests answer the banner themselves.
test.use({ fresh: true })

const banner = (page: Page) => page.locator('#cc-main .cm')
const settings = (page: Page) => page.locator('#cc-main .pm')
/** The visible switch of a category in the settings dialog. */
const toggle = (page: Page, category: string) => settings(page).locator('.section__toggle-wrapper').filter({ has: page.locator('input[value="' + category + '"]') })
const optionalKeys = ['parcela.theme', 'parcela.units', 'parcela.map']
const stored = (page: Page) => page.evaluate(() => Object.keys(localStorage))
/** Public pages a visitor can reach without an account, the two with a map among them. */
const publicPages = ['/en', '/en/cookies', '/en/privacy', '/en/search', '/en/plot/10000000-0000-4000-8000-000000000001']

test('the first layer offers three choices, with accept and reject equal, and nothing pre-ticked', async ({ page }) => {
  await page.goto('/en')
  const accept = banner(page).getByRole('button', { name: 'Accept all' })
  const reject = banner(page).getByRole('button', { name: 'Reject all' })
  await expect(banner(page).getByRole('button', { name: 'Customise' })).toBeVisible()
  const [a, r] = [await accept.boundingBox(), await reject.boundingBox()]
  expect(a && r && { w: Math.round(a.width), h: Math.round(a.height) }).toEqual(r && { w: Math.round(r.width), h: Math.round(r.height) })
  const look = (el: Element) => {
    const s = getComputedStyle(el)
    return [s.backgroundColor, s.color, s.fontWeight, s.fontSize].join()
  }
  expect(await accept.evaluate(look)).toBe(await reject.evaluate(look))

  await banner(page).getByRole('button', { name: 'Customise' }).click()
  const toggles = settings(page).locator('input.section__toggle')
  expect(await toggles.count()).toBeGreaterThan(1)
  for (const toggle of await toggles.all()) expect(await toggle.isChecked()).toBe((await toggle.getAttribute('value')) === 'necessary')
})

test('after Reject all, a full page load makes no third-party request and writes no optional storage', async ({ page, baseURL }) => {
  const allowed = [new URL(baseURL!).origin, process.env.VITE_SUPABASE_URL && new URL(process.env.VITE_SUPABASE_URL).origin]
  const foreign: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (/^https?:$/.test(url.protocol) && !allowed.includes(url.origin)) foreign.push(request.url())
  })

  await page.goto('/en')
  // Before any choice nothing optional has happened either.
  await expect(banner(page)).toBeVisible()
  expect(await stored(page)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^parcela\.(theme|units|map)$/)]))
  await banner(page).getByRole('button', { name: 'Reject all' }).click()
  await expect(banner(page)).toBeHidden()
  // A preference changed after rejecting stays in memory only.
  await page.getByTestId('theme-toggle').click()

  for (const path of publicPages) {
    await page.goto(path)
    await page.reload({ waitUntil: 'networkidle' })
    await expect(banner(page)).toBeHidden()
    for (const key of optionalKeys) expect(await stored(page), `${key} on ${path}`).not.toContain(key)
    expect(await page.evaluate(() => Object.keys(sessionStorage))).toEqual([])
  }
  expect(foreign).toEqual([])

  // The record: categories, policy version, time and language, in a first-party cookie for about six months.
  const cookie = (await page.context().cookies()).find((c) => c.name === 'cc_cookie')!
  const record = JSON.parse(decodeURIComponent(cookie.value)) as Record<string, unknown>
  expect(record).toMatchObject({ categories: ['necessary'], revision: 1, languageCode: 'en' })
  expect(record.consentTimestamp).toBeTruthy()
  const days = (cookie.expires * 1000 - Date.now()) / 86_400_000
  expect(days).toBeGreaterThan(175)
  expect(days).toBeLessThan(190)
  expect((await page.context().cookies()).map((c) => c.name)).toEqual(['cc_cookie'])
})

test("the banner's language menu changes the banner and the page", async ({ page }) => {
  const other = readdirSync('src/locales').find((f) => f.endsWith('.json') && f !== 'en.json')?.replace('.json', '')
  test.skip(!other, 'needs a second language file')
  const messages = JSON.parse(readFileSync(`src/locales/${other}.json`, 'utf8')) as { consent: { acceptAll: string }; landing: { title: string } }

  await page.goto('/en')
  await banner(page).locator('.cc-lang select').selectOption(other!)
  await expect(page).toHaveURL(new RegExp(`/${other}$`))
  await expect(page.locator('html')).toHaveAttribute('lang', other!)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.landing.title)
  // Still undecided: the banner is still there, now in the chosen language, with the menu showing it.
  await expect(banner(page).getByRole('button', { name: messages.consent.acceptAll })).toBeVisible()
  await expect(banner(page).locator('.cc-lang select')).toHaveValue(other!)
})

test('"Cookie settings" reopens the choices and a changed choice takes effect without a reload', async ({ page }) => {
  await page.goto('/en/cookies')
  await banner(page).getByRole('button', { name: 'Reject all' }).click()
  await page.evaluate(() => ((window as unknown as { sameDocument: boolean }).sameDocument = true))

  await page.getByTestId('theme-toggle').click()
  const theme = (await page.locator('html').getAttribute('class'))?.includes('dark') ? 'dark' : 'light'
  expect(await stored(page)).not.toContain('parcela.theme')

  // Allow preferences: the theme picked earlier is written at once.
  await page.getByTestId('cookie-settings').click()
  await toggle(page, 'preferences').click()
  await settings(page).getByRole('button', { name: 'Save my choices' }).click()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('parcela.theme'))).toBe(theme)

  // Withdraw again, this time from the Cookie Policy page's own button: it is erased at once.
  await page.getByTestId('change-choices').click()
  await expect(settings(page).locator('input.section__toggle[value="preferences"]')).toBeChecked()
  await toggle(page, 'preferences').click()
  await settings(page).getByRole('button', { name: 'Save my choices' }).click()
  await expect.poll(() => stored(page)).not.toContain('parcela.theme')

  expect(await page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument)).toBe(true)
})

test('the Cookie Policy lists every item of the banner config', async ({ page }) => {
  await page.goto('/en/cookies')
  await banner(page).getByRole('button', { name: 'Reject all' }).click()
  await expect(page.getByTestId('template-note')).toBeVisible()
  for (const name of ['cc_cookie', 'sb-*-auth-token', 'parcela.lang', 'parcela.theme', 'parcela.units', 'parcela.map', 'tiles.openfreemap.org', 'photon.komoot.io'])
    await expect(page.getByRole('rowheader', { name, exact: true })).toBeVisible()
  // No analytics key in the test build: the category is left out, not shown empty.
  await expect(page.getByTestId('storage-analytics')).toHaveCount(0)
})

for (const path of ['/en/privacy', '/en/cookies', '/en/terms', '/en/imprint']) {
  test(`${path} is accessible in both themes`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByTestId('template-note')).toBeVisible()
    // First with the banner open, then with the settings dialog open, then with neither.
    await expectAccessible(page)
    await banner(page).getByRole('button', { name: 'Customise' }).click()
    await expect(settings(page)).toBeVisible()
    await expectAccessible(page)
    await settings(page).getByRole('button', { name: 'Reject all' }).click()
    await expectAccessible(page)
  })
}
