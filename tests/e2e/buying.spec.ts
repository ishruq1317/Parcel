import { readFile } from 'node:fs/promises'
import type { Browser, Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { fixtureAt } from '../fixtures'
import { createUser, expect, expectAccessible, PASSWORD, signIn, test } from './helpers'

const seeded = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`
// Wide enough for the 20 s refresh that stands in when the realtime connection is not there.
const soon = { timeout: 40_000 }

/** A page for someone else: its own cookies and storage, with the banner answered. */
async function another(browser: Browser) {
  const page = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, locale: 'en-GB' })).newPage()
  await page.addLocatorHandler(page.locator('#cc-main .cm'), async () => {
    await page.locator('#cc-main .cm').getByRole('button', { name: 'Reject all' }).click()
  })
  return page
}

/** The API as one signed-in person sees it: the same key and functions the app uses. */
async function apiAs(user: { email: string }) {
  const client = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: PASSWORD })
  if (error) throw error
  return client
}

/** A listing that a seller submitted and a reviewer approved, somewhere inside the default search area. */
async function publish(title: string, patch: Record<string, unknown> = {}) {
  const seller = await createUser('seller', 'Sara Seller')
  const boundary = fixtureAt(Math.round((Math.random() - 0.5) * 3000), Math.round((Math.random() - 0.5) * 3000))
  const sellerApi = await apiAs(seller)
  const { data: id, error } = await sellerApi.rpc('save_listing', { p_id: null, p: { title, land_use: 'agricultural', price: 30000, access: 'track', place: 'near Évoramonte', boundary, ...patch } })
  if (error) throw error
  await sellerApi.rpc('submit_listing', { p_id: id }).throwOnError()
  await (await apiAs(await createUser('admin'))).rpc('review_listing', { p_id: id, p_approve: true }).throwOnError()
  return { id: id as string, seller }
}

test('a buyer saves plots, compares up to three and finds them again', async ({ page }) => {
  await page.goto('/en/search')
  await expect(page.getByTestId('result-count')).toHaveText(/^\d+ plots/)
  // A visitor is asked to sign in before saving.
  await expect(page.getByRole('link', { name: 'Sign in to save' }).first()).toBeVisible()

  await signIn(page, (await createUser('buyer')).email)
  await page.goto('/en/search')
  const cards = page.getByTestId('results').locator('[data-plot]')
  await expect(cards.nth(3)).toBeVisible()
  const ids = await Promise.all([0, 1, 2, 3].map((i) => cards.nth(i).getAttribute('data-plot')))
  for (const i of [0, 1]) {
    await cards.nth(i).getByTestId('favourite').click()
    await expect(cards.nth(i).getByTestId('favourite')).toHaveAttribute('aria-pressed', 'true')
  }
  for (const i of [0, 1, 2]) await cards.nth(i).getByTestId('compare').click()
  // The fourth is refused, and says why.
  await cards.nth(3).getByTestId('compare').click()
  await expect(page.getByText('You can compare up to 3 plots. Remove one first.')).toBeVisible()
  await expect(cards.nth(3).getByTestId('compare')).toHaveAttribute('aria-pressed', 'false')

  await page.getByTestId('compare-link').click()
  await expect(page).toHaveURL(new RegExp(`/en/compare\\?ids=${ids[0]}(,|%2C)${ids[1]}(,|%2C)${ids[2]}$`))
  const table = page.getByTestId('compare-table')
  await expect(table.locator('thead [data-plot]')).toHaveCount(3)
  await expect(table.getByRole('rowheader', { name: 'Price per m²' })).toBeVisible()
  await table.locator(`thead [data-plot="${ids[2]}"]`).getByTestId('compare-remove').click()
  await expect(table.locator('thead [data-plot]')).toHaveCount(2)
  // The address holds the comparison: a reload shows the same two plots.
  await page.reload()
  await expect(page.getByTestId('compare-table').locator('thead [data-plot]')).toHaveCount(2)

  await page.goto('/en/app/favourites')
  const saved = page.getByTestId('favourites').locator('[data-plot]')
  await expect(saved).toHaveCount(2)
  await saved.first().getByTestId('unfavourite').click()
  await expect(saved).toHaveCount(1)
  await page.reload()
  await expect(saved).toHaveCount(1)
})

test('a saved search restores its view and counts the plots published since the last visit', async ({ page }) => {
  await signIn(page, (await createUser('buyer')).email)
  await page.goto('/en/search?bbox=-8.06,38.63,-7.5,38.9&use=agricultural&price=-35000')
  await expect(page.getByTestId('result-count')).toHaveText(/^\d+ plots?/)
  await page.getByTestId('save-search').click()
  // A search needs a name.
  await page.getByTestId('confirm-save-search').click()
  await expect(page.getByText('Give the search a name.')).toBeVisible()
  const name = `Fields under 35k ${Date.now()}`
  await page.getByTestId('search-name').fill(name)
  await page.getByTestId('confirm-save-search').click()
  await expect(page.getByText('Search saved.')).toBeVisible()

  const title = `Fresh field ${Date.now()}`
  const { id } = await publish(title)
  await page.goto('/en/app/saved-searches')
  const row = page.getByTestId('saved-searches').locator('[data-search]').filter({ hasText: name })
  // Other tests publish plots too, so the count is at least ours.
  await expect(row.getByTestId('new-count')).toHaveText(/^[1-9]\d* new plots?$/)

  await row.getByTestId('open-search').click()
  await expect(page).toHaveURL(/\/en\/search\?bbox=-8\.06(,|%2C)38\.63(,|%2C)-7\.5(,|%2C)38\.9&price=-35000&use=agricultural&since=/)
  const card = page.getByTestId('results').locator(`[data-plot="${id}"]`)
  await expect(card).toContainText(title)
  await expect(card.getByTestId('new-badge')).toBeVisible()
  // A seeded plot is older than the search and carries no mark.
  await expect(page.getByTestId('results').locator('[data-plot^="10000000-"]').getByTestId('new-badge')).toHaveCount(0)

  await page.goto('/en/app/saved-searches')
  await row.getByTestId('delete-search').click()
  await expect(row).toHaveCount(0)
})

test('an enquiry becomes a conversation: reply, viewing, pipeline and a shared boundary', async ({ page, browser }) => {
  test.slow()
  const title = `Quiet field ${Date.now()}`
  const { id, seller } = await publish(title, { location_visibility: 'approximate' })
  const plot = `/en/plot/${id}`

  await page.goto(plot)
  await expect(page.getByTestId('enquire-sign-in')).toBeVisible()
  const buyer = await createUser('buyer', 'Bruno Buyer')
  await signIn(page, buyer.email)
  await page.goto(plot)
  await expect(page.getByText('Approximate location').first()).toBeVisible()

  // The structured form: a message is required, the rest has sensible defaults.
  await page.getByTestId('enquire').click()
  await page.getByTestId('send-enquiry').click()
  await expect(page.getByText('Write a message of at least 10 characters.')).toBeVisible()
  await page.getByTestId('enquiry-intended_use').click()
  await page.getByRole('option', { name: 'Farming' }).click()
  await page.getByTestId('enquiry-financing').click()
  await page.getByRole('option', { name: 'Own funds' }).click()
  await page.getByTestId('enquiry-budget').fill('28000')
  const question = 'Is there a well on the land, and can I see the exact boundary?'
  await page.getByTestId('enquiry-message').fill(question)
  await page.getByTestId('send-enquiry').click()
  await expect(page).toHaveURL(/\/en\/app\/enquiries\/[0-9a-f-]{36}$/)
  const thread = page.getByTestId('thread')
  await expect(thread).toContainText(question)
  await expect(page.getByTestId('stage')).toHaveText('New')
  const enquiryUrl = new URL(page.url()).pathname

  // The seller finds it in the first column of the pipeline, with the facts and an unread mark.
  const sellerPage = await another(browser)
  await signIn(sellerPage, seller.email)
  await sellerPage.goto('/en/app/pipeline')
  const card = sellerPage.getByTestId('pipeline').locator('[data-column="new"] [data-enquiry]').filter({ hasText: 'Bruno Buyer' })
  await expect(card).toContainText(title)
  await expect(card).toContainText('Farming')
  await expect(card).toContainText('Own funds')
  await expect(card.getByTestId('unread')).toBeVisible()
  await card.getByRole('link', { name: 'Bruno Buyer' }).click()
  const sellerThread = sellerPage.getByTestId('thread')
  await expect(sellerThread).toContainText(question)

  // A reply moves the enquiry on and reaches the buyer's open page without a reload.
  await sellerPage.getByTestId('message').fill('Yes, there is a well by the north corner.')
  await sellerPage.getByTestId('send-message').click()
  await expect(sellerThread).toContainText('Yes, there is a well by the north corner.')
  await expect(sellerPage.getByTestId('stage')).toContainText('Replied')
  await expect(thread).toContainText('Yes, there is a well by the north corner.', soon)

  // A viewing: the seller proposes a time, the buyer accepts it.
  await sellerPage.getByTestId('propose-viewing').click()
  await sellerPage.getByTestId('send-viewing').click()
  await expect(sellerPage.getByText('Pick one to three times in the future.')).toBeVisible()
  const day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)
  await sellerPage.getByTestId('viewing-time-1').fill(`${day}T10:30`)
  await sellerPage.getByTestId('send-viewing').click()
  await expect(sellerThread.getByTestId('viewing-request')).toContainText('Waiting for an answer.')
  await expect(sellerPage.getByTestId('stage')).toContainText('Viewing')
  await expect(thread.getByTestId('viewing-request')).toContainText('Viewing proposed', soon)
  await thread.getByTestId('accept-time').click()
  await expect(thread.getByTestId('viewing-agreed')).toBeVisible()
  await expect(sellerThread.getByTestId('viewing-request')).toContainText('Viewing agreed', soon)

  // The seller shows this buyer the exact boundary; everybody else keeps the circle.
  await sellerPage.getByTestId('share-boundary').click()
  await expect(sellerPage.getByTestId('share-boundary')).toBeChecked()
  await expect(thread).toContainText('The seller now shows you the exact boundary of this plot.', soon)
  await page.goto(plot)
  await expect(page.getByText('Exact boundary').first()).toBeVisible()
  await expect(page.getByTestId('open-enquiry')).toBeVisible()
  const stranger = await another(browser)
  await stranger.goto(plot)
  await expect(stranger.getByText('Approximate location').first()).toBeVisible()

  // The pipeline: the card sits under Viewing and can be moved on.
  await sellerPage.goto('/en/app/pipeline')
  const moved = sellerPage.getByTestId('pipeline').locator('[data-enquiry]').filter({ hasText: 'Bruno Buyer' })
  await expect(moved).toHaveAttribute('data-stage', 'viewing')
  await moved.getByTestId('move').click()
  await sellerPage.getByTestId('move-offer').click()
  await expect(sellerPage.getByTestId('pipeline').locator('[data-column="offer"] [data-enquiry]').filter({ hasText: 'Bruno Buyer' })).toBeVisible()
  await sellerPage.reload()
  await expect(sellerPage.getByTestId('pipeline').locator('[data-column="offer"] [data-enquiry]').filter({ hasText: 'Bruno Buyer' })).toBeVisible()
  await page.goto('/en/app/enquiries')
  await expect(page.getByTestId('enquiries').locator('[data-enquiry]').filter({ hasText: title })).toContainText('Offer')

  // Nobody else can open the conversation.
  await signIn(stranger, (await createUser('buyer')).email)
  await stranger.goto(enquiryUrl)
  await expect(stranger.getByRole('heading', { name: 'This conversation is not available' })).toBeVisible()
})

test('the demo shows a seller numbers per listing and a buyer a sample conversation, all inside the sandbox', async ({ page }) => {
  await page.goto('/en/login')
  await page.getByTestId('demo-seller').click()
  const listings = page.getByTestId('my-listings').locator('[data-listing]')
  await expect(listings).toHaveCount(3)
  const stats = listings.first().getByTestId('listing-stats')
  await expect(page.getByTestId('listing-stats')).toHaveCount(3)
  const figures = async (key: string) => (await page.getByTestId(`stat-${key}`).allTextContents()).map((text) => Number(text.replace(/\D/g, '')))
  expect((await figures('views')).every((n) => n > 0)).toBe(true)
  expect((await figures('saves')).every((n) => n > 0)).toBe(true)
  expect((await figures('enquiries')).reduce((sum, n) => sum + n, 0)).toBe(3)
  // The chart reads out a day from the keyboard, and the same numbers are there as a table.
  await stats.getByRole('group', { name: /^Views per day for/ }).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(stats.getByTestId('stats-tooltip')).toContainText(/\d+ views?/)
  await stats.getByText('Show the numbers as a table').click()
  await expect(stats.getByRole('table').getByRole('row')).toHaveCount(31)

  await page.goto('/en/app/pipeline')
  const pipeline = page.getByTestId('pipeline')
  await expect(pipeline.locator('[data-enquiry]')).toHaveCount(3)
  await expect(pipeline.locator('[data-column="new"] [data-enquiry]')).toContainText('Inês (demo buyer)')
  await expect(pipeline.locator('[data-column="viewing"] [data-enquiry]')).toContainText('Tom (demo buyer)')
  await page.getByTestId('account-menu').click()
  await page.getByTestId('sign-out').click()
  await expect(page).toHaveURL(/\/en$/)

  await page.goto('/en/login')
  await page.getByTestId('demo-buyer').click()
  await expect(page).toHaveURL(/\/en\/search/)
  await page.goto('/en/app')
  await expect(page.getByTestId('buyer-home')).toContainText('2 saved plots')
  await page.goto('/en/app/enquiries')
  await page.getByTestId('enquiries').locator('[data-enquiry]').getByRole('link').click()
  const thread = page.getByTestId('thread')
  await expect(thread).toContainText('Demo: this conversation is fictional sample content in your own sandbox.')
  await thread.getByTestId('accept-time').first().click()
  await expect(thread.getByTestId('viewing-agreed')).toBeVisible()

  // A demo visitor's own enquiry never reaches a seller, and the page says so.
  await page.goto(`/en/plot/${seeded(7)}`)
  await page.getByTestId('enquire').click()
  await page.getByTestId('enquiry-message').fill('Trying the enquiry form from the demo.')
  await page.getByTestId('send-enquiry').click()
  await expect(page.getByTestId('thread')).toContainText('Demo: your enquiry stays in your sandbox and is not delivered to the seller')
})

test('account: a new name, notification settings, a copy of the data, and deletion', async ({ page }) => {
  const user = await createUser('buyer', 'Old Name')
  await signIn(page, user.email)
  await page.goto('/en/app/account')
  await page.getByTestId('account-name').fill('New Name')
  await page.getByTestId('save-name').click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByTestId('notify_messages').click()
  await expect(page.getByTestId('notify_messages')).not.toBeChecked()
  await page.reload()
  await expect(page.getByTestId('account-name')).toHaveValue('New Name')
  await expect(page.getByTestId('notify_messages')).not.toBeChecked()
  await expect(page.getByTestId('notify_enquiries')).toBeChecked()

  const download = page.waitForEvent('download')
  await page.getByTestId('export-data').click()
  const file = await (await download).path()
  const data = JSON.parse(await readFile(file, 'utf8')) as { account: { email: string }; profile: { display_name: string }; favourites: unknown[] }
  expect(data.account.email).toBe(user.email)
  expect(data.profile.display_name).toBe('New Name')
  expect(data.favourites).toEqual([])

  await page.getByTestId('delete-account').click()
  await page.getByTestId('confirm-delete-account').click()
  await expect(page).toHaveURL(/\/en$/)
  await expect(page.getByText('Your account has been deleted')).toBeVisible()
  // The account is gone: its password no longer opens anything.
  await page.goto('/en/login')
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByText('That email and password do not match.')).toBeVisible()
})

test('the buyer, conversation, pipeline, compare and account pages are accessible in both themes', async ({ page }) => {
  test.slow()
  const check = async (path: string, ready: (p: Page) => Promise<unknown>) => {
    await page.goto(path)
    await ready(page)
    await expectAccessible(page)
  }
  await page.goto('/en/login')
  await page.getByTestId('demo-buyer').click()
  await expect(page).toHaveURL(/\/en\/search/)
  await check('/en/app', (p) => expect(p.getByTestId('buyer-home')).toBeVisible())
  await check('/en/app/favourites', (p) => expect(p.getByTestId('favourites').locator('[data-plot]')).toHaveCount(2))
  await check('/en/app/saved-searches', (p) => expect(p.getByTestId('saved-searches').locator('[data-search]')).toHaveCount(1))
  await check(`/en/compare?ids=${seeded(1)},${seeded(2)},${seeded(3)}`, (p) => expect(p.getByTestId('compare-table').locator('thead [data-plot]')).toHaveCount(3))
  await check('/en/app/account', (p) => expect(p.getByTestId('account-name')).toBeVisible())
  await check('/en/app/enquiries', (p) => expect(p.getByTestId('enquiries').locator('[data-enquiry]')).toHaveCount(1))
  await page.getByTestId('enquiries').locator('[data-enquiry]').getByRole('link').click()
  await expect(page.getByTestId('thread').getByTestId('viewing-request')).toBeVisible()
  await expectAccessible(page)
  await page.getByTestId('propose-viewing').click()
  await expect(page.getByTestId('viewing-time-1')).toBeVisible()
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  // The enquiry form on a plot page.
  await page.goto(`/en/plot/${seeded(9)}`)
  await page.getByTestId('enquire').click()
  await expect(page.getByTestId('enquiry-message')).toBeVisible()
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await page.getByTestId('account-menu').click()
  await page.getByTestId('sign-out').click()
  await expect(page).toHaveURL(/\/en$/)

  await page.goto('/en/login')
  await page.getByTestId('demo-seller').click()
  await expect(page.getByTestId('my-listings').locator('[data-listing]')).toHaveCount(3)
  await expect(page.getByTestId('listing-stats').first()).toBeVisible()
  await expectAccessible(page)
  await check('/en/app/pipeline', (p) => expect(p.getByTestId('pipeline').locator('[data-enquiry]')).toHaveCount(3))
})
