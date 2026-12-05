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
        await page.locator('#cc-main .cm').getByRole('button', { name: 'Reject all' }).click()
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
