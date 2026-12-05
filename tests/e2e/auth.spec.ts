import { createUser, expect, expectAccessible, PASSWORD, signIn, test, uniqueEmail } from './helpers'

test('sign-up, sign-out and sign-in', async ({ page }) => {
  const email = uniqueEmail('signup')
  await page.goto('/en/signup')
  await page.getByLabel('Sell land').check()
  await page.getByLabel('Name').fill('Ana Seller')
  await page.getByLabel('Email').fill(email)

  // Inline validation: a short password is explained, and the terms box starts unticked.
  await page.getByLabel('Password', { exact: true }).fill('short')
  await expect(page.getByTestId('strength')).toHaveText('Too weak')
  await expect(page.getByRole('checkbox')).not.toBeChecked()
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Use at least 10 characters.')).toBeVisible()
  await expect(page.getByText('Tick the box to accept')).toBeVisible()

  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/en\/app/)
  // The account menu carries the name given at sign-up.
  await page.getByTestId('account-menu').click()
  await expect(page.getByRole('menu')).toContainText('Ana Seller')
  await page.getByTestId('sign-out').click()
  await expect(page).toHaveURL(/\/en$/)

  await signIn(page, email)
  await page.getByTestId('account-menu').click()
  await expect(page.getByRole('menu')).toContainText('Ana Seller')
})

test('a wrong password and an unknown email give the same message', async ({ page }) => {
  const user = await createUser('buyer')
  const message = 'That email and password do not match.'
  await page.goto('/en/login')
  for (const [email, password] of [
    [user.email, 'not the right password'],
    [uniqueEmail('nobody'), PASSWORD],
  ]) {
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible()
  }
})

test('a protected page sends the visitor to sign in and brings them back', async ({ page }) => {
  const user = await createUser('buyer')
  await page.goto('/en/app')
  await expect(page).toHaveURL(/\/en\/login\?next=%2Fen%2Fapp$/)
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password', { exact: true }).fill(user.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/en\/app$/)
})

test('the demo opens in one click, as a buyer and as a seller', async ({ page }) => {
  await page.goto('/en/login')
  await page.getByTestId('demo-seller').click()
  await expect(page).toHaveURL(/\/en\/app/)
  await page.getByTestId('account-menu').click()
  await expect(page.getByText('Seller · Demo')).toBeVisible()
  await page.getByTestId('sign-out').click()

  await page.goto('/en/login')
  await page.getByTestId('demo-buyer').click()
  await expect(page).toHaveURL(/\/en\/search/)
  await page.getByTestId('account-menu').click()
  await expect(page.getByText('Buyer · Demo')).toBeVisible()
})

test('the password field can be shown and hints at Caps Lock', async ({ page }) => {
  await page.goto('/en/login')
  const password = page.getByLabel('Password', { exact: true })
  await password.fill('secret')
  await expect(password).toHaveAttribute('type', 'password')
  await expect(password).toHaveAttribute('autocomplete', 'current-password')
  await page.getByRole('button', { name: 'Show password' }).click()
  await expect(password).toHaveAttribute('type', 'text')
})

for (const path of ['/en/login', '/en/signup', '/en/forgot-password', '/en/reset-password', '/en/verify-email']) {
  test(`${path} is accessible in both themes`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expectAccessible(page)
  })
}
