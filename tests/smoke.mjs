import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const base = process.env.SOUNDDECODE_URL || 'http://127.0.0.1:4318/?view=library'
const b = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
await mkdir('.data/checks', { recursive: true })
try {
  const page = await b.newPage({ viewport: { width: 1440, height: 950 } })
  page.on('pageerror', (e) => {
    console.error(e)
    errors.push(e)
  })
  page.setDefaultTimeout(8000)
  const click = async (s) => page.locator(s).first().click()
  const shot = async (name) => page.screenshot({ path: '.data/checks/' + name + '.png', timeout: 20000 })
  await page.goto(base, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('button.song')
  await page.waitForFunction(() =>
    [...document.querySelectorAll('button.song img')].slice(0, 6).every((img) => img.complete),
  )
  await shot('home')
  await click('.hero .light')
  await page.waitForFunction(() => +document.querySelector('.timeline input').value > 0.5)
  await click('footer .play')
  await click('.hero .glass')
  await page.waitForSelector('.roll')
  await shot('score')
  await click('.lane:nth-child(2) button')
  await click('button[title="独奏"]')
  await click('button[title="后一屏"]')
  assert.equal(await page.locator('.timeline input').inputValue(), '7.5')
  await click('.tabs button:nth-child(2)')
  await click('.time:nth-child(1)')
  await page.waitForFunction(
    () =>
      +document.querySelector('.timeline input').value > 0.2 &&
      +document.querySelector('.timeline input').value < 1,
  )
  await click('footer .play')
  await page.getByRole('button', { name: '鼓加贝斯' }).click()
  await page.waitForFunction(() => +document.querySelector('.timeline input').value >= 7.5)
  await page.getByRole('button', { name: '完整演奏' }).first().click()
  await click('footer .play')
  await shot('lesson')
  await click('.tabs button:nth-child(3)')
  const result = page.waitForEvent('download')
  await click('.exports .btn.primary')
  const d = await result
  await d.saveAs('.data/checks/' + d.suggestedFilename())
  await click('.back')
  await click('button.song')
  await click('.tabs button:has-text("音乐赏析")')
  await page.waitForSelector('.evidence')
  await shot('metadata')
  await click('.studio-heading .primary')
  await page.waitForSelector('dialog')
  await shot('import')
  await click('.imp-head .icon')
  await click('.back')
  await click('.filters button:has-text("Jersey Club")')
  await page.locator('.search input').fill(' ')
  await click('.filters button:first-child')
  await click('button[title="封面视图"]')
  await page.waitForSelector('.cards')
  await click('button[title="列表视图"]')
  await page.locator('.search input').clear()
  await page.locator('.search input').blur()
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('phone')
  await click('.hero .glass')
  await page.waitForSelector('.roll')
  await shot('phone-roll')
  await click('.back')
  await click('header .upload')
  await shot('phone-import')
  assert.deepEqual(errors, [])
  console.log('Passed catalog, playback, seeking, track solo, export, notes, import, and phone navigation.')
} finally {
  await b.close()
}
