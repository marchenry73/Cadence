import { expect, test } from '@playwright/test'

test('the check-in screen is the default route', async ({ page }) => {
  await page.goto('/')
  // The heading is the group's own name, which is what someone at the door reads.
  await expect(page.getByRole('heading', { name: 'CAYA', level: 1 })).toBeVisible()
  // The subtitle is tonight's date, so nobody has to wonder which gathering this is.
  await expect(page.locator('.checkin-date')).toBeVisible()
})

test('leader sign-in is reachable and leads back', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Leader sign-in' }).click()
  await expect(page.getByRole('heading', { name: 'Leader sign-in', level: 1 })).toBeVisible()
  await page.getByRole('link', { name: 'Back to check-in' }).click()
  await expect(page.getByRole('heading', { name: 'CAYA', level: 1 })).toBeVisible()
})

test('there is no horizontal scrolling on a 390px phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
  expect(overflow).toBe(false)
})
