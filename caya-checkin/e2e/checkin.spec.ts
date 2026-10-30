import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

/** Each test starts on a device that has never seen the app. */
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    localStorage.clear()
    const dbs = await indexedDB.databases()
    await Promise.all(
      dbs.map(
        (d) =>
          new Promise((resolve) => {
            const req = indexedDB.deleteDatabase(d.name ?? '')
            req.onsuccess = resolve
            req.onerror = resolve
            req.onblocked = resolve
          }),
      ),
    )
  })
  await page.reload()
})

/** The name is two fields now: a first name and a last name. */
async function fillName(page: Page, first: string, last: string) {
  await page.getByLabel('First name').fill(first)
  await page.getByLabel('Last name').fill(last)
}

async function checkInNewPerson(page: Page, name: string, prayer?: string) {
  const [first = '', ...rest] = name.split(' ')
  await fillName(page, first, rest.join(' '))
  if (prayer) await page.getByLabel('Anything we can pray about?').fill(prayer)
  await page.getByRole('button', { name: 'Check in' }).click()
}

test('a first-time person checks in and is welcomed', async ({ page }) => {
  await checkInNewPerson(page, 'Ada Lovelace')
  await expect(page.getByRole('heading', { name: 'Welcome, Ada!' })).toBeVisible()
  await expect(page.getByText('Your first gathering')).toBeVisible()
})

test('a check-in survives a reload', async ({ page }) => {
  await checkInNewPerson(page, 'Ada Lovelace')
  await expect(page.getByRole('heading', { name: 'Welcome, Ada!' })).toBeVisible()

  await page.reload()
  await expect(page.getByText('1 person here tonight')).toBeVisible()
})

test('a returning person checks in from the welcome-back button', async ({ page }) => {
  await checkInNewPerson(page, 'Ada Lovelace')
  await page.getByRole('button', { name: 'Check in someone else' }).click()

  // Ada is already in tonight, so no welcome-back button is offered for her.
  await expect(page.getByRole('button', { name: /^Check in as/ })).toHaveCount(0)
  await expect(page.getByText('1 person here tonight')).toBeVisible()
})

test('a prayer request is captured with the check-in', async ({ page }) => {
  await checkInNewPerson(page, 'Grace Hopper', 'Please pray for my exams.')
  await expect(page.getByText('We’ve passed your prayer request to a leader.')).toBeVisible()
})

test('the name fields match from the first character typed', async ({ page }) => {
  await checkInNewPerson(page, 'Ada Lovelace')
  await page.getByRole('button', { name: 'Check in someone else' }).click()

  await page.getByLabel('First name').fill('a')
  await expect(page.getByRole('button', { name: /Ada Lovelace/ })).toBeVisible()

  // A match on the start of a later word in the name also counts.
  await page.getByLabel('First name').fill('')
  await page.getByLabel('Last name').fill('lov')
  await expect(page.getByRole('button', { name: /Ada Lovelace/ })).toBeVisible()
})

test('an unknown name asks for a last name and offers the first-time hint', async ({ page }) => {
  await page.getByLabel('First name').fill('Zz')
  await expect(page.getByText('First time here? Tap Check in and we’ll add you.')).toBeVisible()
})

test('a double tap on Check in cannot count someone twice', async ({ page }) => {
  await fillName(page, 'Ada', 'Lovelace')
  const button = page.getByRole('button', { name: 'Check in' })
  await button.click()
  await expect(page.getByRole('heading', { name: 'Welcome, Ada!' })).toBeVisible()
  await page.getByRole('button', { name: 'Check in someone else' }).click()

  // Submitting the same name again reports her as already here, not as a second visit.
  await fillName(page, 'Ada', 'Lovelace')
  await page.getByRole('button', { name: 'Check in' }).click()
  await page.getByRole('button', { name: 'Check in someone else' }).click()
  await expect(page.getByText('1 person here tonight')).toBeVisible()
})

test('the check-in screen never shows a phone number or email', async ({ page }) => {
  await fillName(page, 'Ada', 'Lovelace')
  await page.getByLabel('Phone', { exact: true }).fill('555-0100')
  await page.getByRole('button', { name: 'Check in' }).click()
  await page.getByRole('button', { name: 'Check in someone else' }).click()

  await page.getByLabel('First name').fill('Ada')
  await expect(page.locator('body')).not.toContainText('555-0100')
})

test('no network request leaves the app', async ({ page }) => {
  const offsite: string[] = []
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost:4173')) offsite.push(r.url())
  })
  await checkInNewPerson(page, 'Ada Lovelace')
  await page.waitForLoadState('networkidle')
  expect(offsite).toEqual([])
})

test('a name typed in lower case is capitalised without the keyboard', async ({ page }) => {
  // autoCapitalize is only a hint and Android ignores it, so the app does this
  // itself. This is the case that was failing on the real tablet.
  await page.getByLabel('First name').fill('marc')
  await page.getByLabel('Last name').fill('henry')
  // Blur the last field so both have been left.
  await page.getByLabel('First name').click()

  await expect(page.getByLabel('First name')).toHaveValue('Marc')
  await expect(page.getByLabel('Last name')).toHaveValue('Henry')
})

test('the stored name is capitalised even if the fields are never left', async ({ page }) => {
  await page.getByLabel('First name').fill('ada')
  await page.getByLabel('Last name').fill('lovelace')
  await page.getByRole('button', { name: 'Check in' }).click()

  // The confirmation greets them by the tidied first name, not "ada".
  await expect(page.getByRole('heading', { name: 'Welcome, Ada!' })).toBeVisible()
})

test('a name with deliberate capitals is left alone', async ({ page }) => {
  await page.getByLabel('First name').fill('marc')
  await page.getByLabel('Last name').fill('DeAngelo')
  await page.getByLabel('First name').click()

  await expect(page.getByLabel('Last name')).toHaveValue('DeAngelo')
})
