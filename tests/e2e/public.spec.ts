import { readdirSync, readFileSync } from 'node:fs'
import { expect, expectAccessible, test } from './helpers'

type Messages = { landing: { title: string }; pricing: { title: string; example: string }; nav: { pricing: string }; legal: { templateNote: string; privacy: { title: string } }; footer: { privacy: string } }
const messages = (locale: string) => JSON.parse(readFileSync(`src/locales/${locale}.json`, 'utf8')) as Messages
const locales = readdirSync('src/locales').flatMap((file) => (file.endsWith('.json') ? [file.replace('.json', '')] : []))

test('the landing page leads from a search bar to the map, and shows what is on offer', async ({ page }) => {
  await page.goto('/en')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Find, check and buy land on a map')
  // The preview is drawn from the demo plots, not loaded from a map provider.
  await expect(page.getByTestId('hero-preview').getByRole('img')).toBeVisible()
  await expect(page.getByTestId('hero-preview')).toContainText('Demo')
  for (const heading of ['What you see here that you do not see elsewhere', 'How it works', 'The product, as it is', 'Pricing', 'Questions and answers', 'Have a look around']) {
    await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible()
  }
  // Screenshots of the product, one per theme, each with a text alternative.
  await expect(page.locator('[data-shot] img:visible')).toHaveCount(6)
  await expect(page.locator('[data-shot="search"] img:visible')).toHaveAttribute('alt', 'Screenshot: Map-first search')

  // Prices are marked as examples, and the note says nothing is charged.
  await expect(page.getByTestId('example-note')).toContainText('Nothing is for sale and nothing is charged')
  await expect(page.locator('[data-plan="owner"]')).toContainText('Example pricing')
  await expect(page.locator('[data-plan="buyer"]')).toContainText('Free')

  // An answer opens under its question.
  const question = page.getByTestId('faq').locator('details').filter({ hasText: 'Are the plots real?' })
  await expect(question.getByText('fictional demo listing')).toBeHidden()
  await question.locator('summary').click()
  await expect(question.getByText('fictional demo listing')).toBeVisible()

  // The search bar opens the map with its filters in the address.
  await page.getByTestId('hero-use').click()
  await page.getByRole('option', { name: 'Building plot' }).click()
  await page.getByTestId('hero-price').fill('50000')
  await page.getByTestId('hero-area').fill('1000')
  await page.getByTestId('hero-submit').click()
  await expect(page).toHaveURL(/\/en\/search\?/)
  const params = new URL(page.url()).searchParams
  expect([params.get('use'), params.get('price'), params.get('area')]).toEqual(['building', '-50000', '1000-'])
  await expect(page.getByTestId('result-count')).toHaveText(/^\d+ plots?/)
})

test('how it works, pricing and the questions each have a page of their own', async ({ page }) => {
  await page.goto('/en')
  for (const [link, heading] of [['How it works', 'How it works'], ['Pricing', 'Pricing'], ['FAQ', 'Questions and answers']]) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: link }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading)
    await expect(page).toHaveTitle(`${heading} · Parcela`)
  }
  await page.goto('/en/pricing')
  await expect(page.getByTestId('example-note')).toBeVisible()
  await page.locator('[data-plan="owner"]').getByRole('link', { name: 'List a plot' }).click()
  await expect(page).toHaveURL(/\/en\/signup$/)
})

test('switching language changes the whole site, stays on the page and is remembered', async ({ page }) => {
  const de = messages('de')
  await page.goto('/en/pricing')
  await page.getByTestId('language-menu').selectOption('de')
  await expect(page).toHaveURL(/\/de\/pricing$/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(de.pricing.title)
  await expect(page.locator('[data-plan="owner"]')).toContainText(de.pricing.example)
  // Currency follows the language: the euro sign after the amount.
  await expect(page.locator('[data-plan="owner"]')).toContainText(/19\s€/)
  await expect(page.getByRole('link', { name: de.footer.privacy })).toBeVisible()
  // The menu lists languages by their own names.
  await expect(page.getByTestId('language-menu').locator('option')).toHaveText(['English', 'Deutsch', 'Español', 'Français', 'Italiano', 'Português'])

  // The choice survives a reload and decides where the bare address leads.
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(de.pricing.title)
  await page.goto('/')
  await expect(page).toHaveURL(/\/de$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(de.landing.title)

  // Legal pages are translated too, and still say they are templates.
  await page.goto('/de/privacy')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(de.legal.privacy.title)
  await expect(page.getByTestId('template-note')).toHaveText(de.legal.templateNote)
})

test('every language has its landing page', async ({ page }) => {
  expect(locales.sort()).toEqual(['de', 'en', 'es', 'fr', 'it', 'pt'])
  for (const locale of locales) {
    await page.goto(`/${locale}`)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages(locale).landing.title)
    // No message key is shown raw.
    await expect(page.locator('main')).not.toContainText(/\b(landing|pricing|faq|how)\.[a-z]+\./)
  }
  // An unknown language falls back to a supported one instead of a broken page.
  await page.goto('/xx/pricing')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page).not.toHaveURL(/\/xx\//)
})

test('pages fit the screen at 360, 768, 1280 and 1536 px, in the longest language too', async ({ page }) => {
  test.slow()
  for (const width of [360, 768, 1280, 1536]) {
    await page.setViewportSize({ width, height: 800 })
    for (const path of ['/en', '/de', '/de/pricing', '/de/faq', '/de/login', '/de/signup', '/de/search', '/fr/plot/10000000-0000-4000-8000-000000000001', '/de/privacy', '/pt/compare']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0)
    }
  }
})

for (const path of ['/en', '/en/how-it-works', '/en/pricing', '/en/faq', '/de', '/en/no-such-page']) {
  test(`${path} is accessible in both themes`, async ({ page }) => {
    test.slow()
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expectAccessible(page)
  })
}

test('the command palette opens from the keyboard and from its button, and goes to a page', async ({ page }) => {
  await page.goto('/en')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const palette = page.getByRole('dialog', { name: 'Command palette' })
  await page.keyboard.press('ControlOrMeta+k')
  await expect(palette).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await expect(palette).toBeHidden()
  await page.getByTestId('open-palette').click()
  await expect(palette.getByRole('option', { name: 'Pricing' })).toBeVisible()
  await expectAccessible(page)
  await palette.getByRole('combobox').fill('pric')
  await palette.getByRole('option', { name: 'Pricing' }).click()
  await expect(page).toHaveURL(/\/en\/pricing$/)
  await expect(palette).toBeHidden()
})
