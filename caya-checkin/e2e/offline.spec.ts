import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function fillName(page: Page, first: string, last: string) {
  await page.getByLabel('First name').fill(first)
  await page.getByLabel('Last name').fill(last)
}

/**
 * The acceptance test for the whole design: with the network disabled, a person
 * can still be checked in and the record survives a reload.
 */
test('the app works with the network switched off', async ({ page, context }) => {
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

  // Let the service worker take control and finish precaching the shell.
  await page.goto('/')
  // expect.poll runs the check as a real function call. waitForFunction polls by
  // evaluating a string, which the app's own CSP correctly refuses.
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
      timeout: 30_000,
    })
    .toBe(true)

  await context.setOffline(true)

  await page.reload()
  await expect(page.getByRole('heading', { name: 'CAYA', level: 1 })).toBeVisible()

  await fillName(page, 'Ada', 'Lovelace')
  await page.getByRole('button', { name: 'Check in' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome, Ada!' })).toBeVisible()

  await page.reload()
  await expect(page.getByText('1 person here tonight')).toBeVisible()

  await context.setOffline(false)
})

test('the leader app is reachable offline too', async ({ page, context }) => {
  await page.goto('/')
  // expect.poll runs the check as a real function call. waitForFunction polls by
  // evaluating a string, which the app's own CSP correctly refuses.
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
      timeout: 30_000,
    })
    .toBe(true)

  await context.setOffline(true)
  await page.goto('/app')
  // With no leader accounts the gate opens, which is the documented behaviour.
  // /app lands on the Roster tab.
  await expect(page.getByText('Here tonight').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add someone' })).toBeVisible()
  await context.setOffline(false)
})
