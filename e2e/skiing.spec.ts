import { expect, test } from '@playwright/test'

// Use the hardware renderer for the full 3D game in headless Chromium on macOS.
test.use({
  launchOptions: {
    args: process.platform === 'darwin' ? ['--use-angle=metal'] : [],
  },
  viewport: { width: 840, height: 610 },
})

test('skiing keeps a favorite across fresh worlds, restarts and shared links', async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true })
  const worlds = page.getByRole('button', { name: /Seed \d+ · Worlds/i })
  const seed = async () => {
    await expect(button('Drop in')).toBeEnabled({ timeout: 30000 })
    return (await worlds.innerText()).match(/\d+/)![0]
  }

  await page.goto('/skiing')
  const first = await seed()
  await worlds.click()
  await button('Favorite ' + first).click()
  await page.reload()
  const second = await seed()
  expect(second).not.toBe(first)

  await worlds.click()
  await expect(button('Unfavorite ' + first)).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page
    .getByRole('button', { name: new RegExp('#' + first + '\\b') })
    .click()
  expect(await seed()).toBe(first)
  await button('Drop in').click()
  await button('Pause').click()
  await button('Restart').click()
  await button('Pause').click()
  await button('World history · #' + first).click()
  await button('New world').click()
  expect([first, second]).not.toContain(await seed())

  await page.goto('/skiing?seed=' + second)
  expect(await seed()).toBe(second)
  await page.reload()
  expect(await seed()).not.toBe(second)
  await worlds.click()
  await page.getByLabel('Enter a seed').fill('7043')
  await button('Load').click()
  expect(await seed()).toBe('7043')
})
