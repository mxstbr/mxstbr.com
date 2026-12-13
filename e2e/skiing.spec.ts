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
  const location = page.locator('.intro footer .location')
  const start = await location.innerText()
  await worlds.click()
  await button('Favorite ' + first).click()
  await page.reload()
  const second = await seed()
  expect(second).not.toBe(first)
  const next = await location.innerText()
  expect(next).not.toBe(start)

  await worlds.click()
  await expect(button('Unfavorite ' + first)).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page
    .getByRole('button', { name: new RegExp('#' + first + '\\b') })
    .click()
  expect(await seed()).toBe(first)
  await expect(location).toHaveText(start, { ignoreCase: true })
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

test.describe('two-thumb skiing', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  test('a swipe controls each axis independently and a right tap jumps', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Uses Chromium touch input')
    await page.goto('/skiing?seed=100011')
    await expect(page.locator('.intro footer .location')).toHaveText(
      'Vermont Ice',
    )
    const drop = page.getByRole('button', { name: 'Drop in' })
    await expect(drop).toBeEnabled({ timeout: 30000 })
    await drop.tap()
    const guide = page.locator('.swipes')
    await expect(guide).toBeVisible()
    const client = await page.context().newCDPSession(page)
    const two = (
      type: 'touchStart' | 'touchMove',
      left: number,
      right: number,
    ) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: [
          { id: 1, x: left, y: 578 },
          { id: 2, x: 301, y: right },
        ],
      })
    const axes = () =>
      guide.evaluate((el) =>
        ['--steer', '--pace'].map((axis) =>
          Number((el as HTMLElement).style.getPropertyValue(axis)),
        ),
      )
    await two('touchStart', 130, 588)
    await two('touchMove', 205, 477)
    await expect.poll(axes).toEqual([1, 1])
    await two('touchMove', 50, 655)
    await expect.poll(axes).toEqual([-1, -1])
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchCancel',
      touchPoints: [],
    })
    await expect.poll(axes).toEqual([0, 0])
    await page.touchscreen.tap(285, 550)
    await expect(page.locator('.callout.airborne')).toBeVisible({
      timeout: 2500,
    })
    await expect(guide).toContainText('Spin')
  })
})

test('a shared drop-in loads on the selected line and restarts there', async ({
  page,
}) => {
  await page.goto('/skiing?seed=7043&at=0,3320')
  const start = page.getByRole('button', { name: 'Drop in' })
  await expect(start).toBeEnabled({ timeout: 30000 })
  await expect(page.locator('.intro footer .location')).toHaveText(
    'Glacier Park',
  )
  expect(new URL(page.url()).searchParams.has('at')).toBe(false)
  await start.click()
  const pause = page.getByRole('button', { name: 'Pause' })
  await pause.click()
  await page.getByRole('button', { name: 'World history · #7043' }).click()
  await expect(
    page.getByRole('button', { name: 'Copy link to this spot' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Restart' }).click()
  await expect(page.locator('.score .location')).toHaveText('Glacier Park')
})

test('the lodge is optional, holds the run in place, and can be revisited from the passport', async ({
  page,
}) => {
  test.setTimeout(60000)
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true })
  await page.goto('/skiing?seed=7043&postcard=lodge')
  const drop = button('Drop in')
  await expect(drop).toBeEnabled({ timeout: 30000 })
  expect(new URL(page.url()).searchParams.has('postcard')).toBe(false)
  await drop.click()
  const invitation = page.locator('button.invitation')
  await expect(invitation).toContainText('Kettle Peak Lodge', {
    timeout: 15000,
  })
  const distance = async () =>
    parseFloat(await page.locator('.readout span').innerText())
  const before = await distance()
  await page.keyboard.press('e')
  await expect(page.locator('.readout')).toBeHidden()
  await button('Order coffee').click()
  await expect(page.locator('.stop-menu')).toContainText('flat white')
  await button('Order rösti').click()
  await expect(page.locator('.stop-menu')).toContainText('sunny-side-up')
  await button('Back to snow').click()
  await expect(invitation).toBeHidden()
  const after = await distance()
  expect(after).toBeGreaterThanOrEqual(before)
  expect(after - before).toBeLessThan(45)
  await button('Pause').click()
  await button('Ski passport · 1/24').click()
  const replay = page.getByRole('link', { name: 'Revisit' })
  const first = await replay.getAttribute('href')
  expect(first).toMatch(/^\/skiing\?seed=7043&postcard=lodge&at=-?\d+,\d+$/)
  await page.reload()
  await expect(drop).toBeEnabled({ timeout: 30000 })
  await button('Ski passport').click()
  await expect(button('Kettle Peak Lodge')).toBeEnabled()
  await expect(replay).toHaveAttribute('href', first!)
  await replay.click()
  await expect(drop).toBeEnabled({ timeout: 30000 })
  await expect(page.locator('.tag')).toContainText('Kettle Peak Lodge')
  await drop.click()
  await expect(invitation).toBeVisible({ timeout: 16000 })
  await invitation.click()
  await expect(button('Order coffee')).toBeVisible()
  await page.keyboard.press('Escape')
  await button('Pause').click()
  await button('Ski passport · 1/24').click()
  await expect(replay).toHaveAttribute('href', first!)
})

test('the summit post office downloads a local souvenir without leaving the mountain', async ({
  page,
}) => {
  test.setTimeout(40000)
  await page.goto('/skiing?seed=7043&postcard=mail')
  const drop = page.getByRole('button', { name: 'Drop in' })
  await expect(drop).toBeEnabled({ timeout: 25000 })
  await drop.click()
  const invitation = page.locator('button.invitation')
  await expect(invitation).toContainText('Airmail', { timeout: 14000 })
  await invitation.click()
  await page.getByRole('button', { name: 'Fly a letter' }).click()
  const [card] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save postcard' }).click(),
  ])
  expect(card.suggestedFilename()).toBe('fall-line-7043.png')
  expect(await card.failure()).toBeNull()
  await page.getByRole('button', { name: 'Back to snow' }).click()
  await expect(page.locator('.score')).toBeVisible()
})
