// Run against a local SoundDecode server containing the priority sessions.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const port = Number(process.env.SOUNDDECODE_PORT || 4319)
const base = 'http://127.0.0.1:' + port
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
const p = await browser.newPage({ viewport: { width: 1460, height: 960 } })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('response', (r) => {
  if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
})
p.setDefaultTimeout(30000)
const button = (label) => p.getByRole('button', { name: label, exact: true })
try {
  await p.goto(base + '/?view=sessions#track-1')
  await p.locator('.sd-reading h2').waitFor()
  assert.equal(await p.locator('.sd-song').count(), 10)
  await p.screenshot({ path: '.data/checks/sessions.png' })
  assert.equal(await p.locator('.sd-compare[open]').count(),0)
  assert.ok(await p.locator('.sd-lyric-scroll button').count()>8)
  await button('播放').click()
  const advancing = () =>
    p.waitForFunction(() => {
      let a = document.querySelector('audio')
      return !a.paused && a.currentTime > 0.15
    })
  await advancing()
  await p.locator('.sd-listen button').first().click()
  await p.waitForFunction(() => document.querySelector('audio').currentTime > 140)
  for (const [name, filename] of [
    ['原唱', 'vocals.wav'],
    ['Teto 独唱', 'teto.wav'],
    ['Teto + 分离伴奏','teto-mix.mp3'],
    ['分离伴奏','backing.wav'],
    ['重放编曲','arrangement.wav'],
    ['Teto + 重放编曲','remix.wav'],
    ['原曲', 'original'],
  ]) {
    const before = await p.locator('audio').evaluate((a) => a.currentTime)
    await p.locator('.sd-tracks').getByRole('button',{name,exact:true}).click()
    await p.waitForTimeout(350)
    console.log(
      name,
      before,
      await p
        .locator('audio')
        .evaluate((a) => [a.currentSrc, a.currentTime, a.paused, a.readyState, a.error?.message]),
    )
    await p.waitForFunction(
      (x) => {
        let a = document.querySelector('audio')
        return (
          a.currentSrc.endsWith(x.filename) &&
          !a.paused &&
          a.currentTime > x.before &&
          a.currentTime < x.before + 8
        )
      },
      { filename, before },
    )
  }
  await button('暂停').click()
  await button('钢琴卷帘').click()
  await p.locator('.mr-grid').waitFor()
  await p.locator('.mr-roll').scrollIntoViewIfNeeded()
  await p.screenshot({ path: '.data/checks/sessions-roll.png' })
  assert.equal(await p.locator('.mr-track').count(),5)
  await button('纯 MIDI').click()
  assert.equal(await button('纯 MIDI').getAttribute('aria-pressed'),'true')
  await button('播放卷帘').click()
  await button('暂停卷帘').waitFor()
  const pos=await p.locator('.sd-pos').innerText()
  await button('静音人声').click()
  assert.equal(await button('静音人声').getAttribute('aria-pressed'),'true')
  await p.waitForTimeout(1300)
  assert.notEqual(pos,await p.locator('.sd-pos').innerText())
  await button('对照原曲').click()
  await advancing()
  await button('本曲采样').click()
  await button('暂停卷帘').waitFor()
  assert.equal(await button('静音人声').getAttribute('aria-pressed'),'true')
  await button('暂停卷帘').click()
  const [mid]=await Promise.all([p.waitForEvent('download'),button('导出编辑版 MIDI').click()])
  assert.ok(mid.suggestedFilename().endsWith('.mid'))
  await button('Teto 调声').click()
  await p.locator('.tv-roll').waitFor()
  await p.locator('.tv').scrollIntoViewIfNeeded()
  await p.screenshot({path:'.data/checks/sessions-voice.png'})
  assert.ok(await p.locator('.tv-fields input').count()>=5)
  const [svp]=await Promise.all([p.waitForEvent('download'),p.locator('.tv-download').click()])
  assert.ok(svp.suggestedFilename().endsWith('.svp'))
  await button('逐曲赏析').click()
  await p.locator('.sd-compare summary').click()
  await p.locator('.sd-match-row').first().waitFor()
  assert.equal(await p.locator('.sd-match-row').count(),3)
  await p.locator('.sd-match-row button').nth(3).click()
  await advancing()
  await button('暂停').click()
  await button('分轨下载').click()
  assert.equal(await p.locator('.sd-files a[download$=".wav"]').count(), 8)
  await p.getByPlaceholder('搜索歌曲、艺人、风格').fill('lonely night')
  await p.locator('.sd-song').first().click()
  await p.locator('.sd-reading h2').waitFor()
  assert.equal(await p.locator('.sd-head h1').innerText(), 'lonely night')
  await button('播放').click()
  await advancing()
  await button('暂停').click()
  await p.setViewportSize({ width: 390, height: 844 })
  await p.screenshot({ path: '.data/checks/sessions-phone.png' })
  assert(await p.locator('.sd-main').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  await button('选曲').click()
  await button('清空搜索').click()
  await p.locator('.sd-song').nth(7).click()
  await p.getByText(/未检出可转写的主唱/).waitFor()
  assert(await button('Teto 独唱').isDisabled())
  await p.goto(base + '/?view=sessions#track-5')
  await p.getByRole('heading',{name:'ラズベリー'}).waitFor()
  await p.locator('.sd-lyric-scroll button').nth(1).click()
  await advancing()
  await button('跟听暂停').click()
  assert(await p.locator('.sd-main').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  assert.deepEqual(errors, [])
  console.log('OK desktop, mobile, switching and seeking, WAV + MIDI links, MP3/M4A, instrumental status')
} finally {
  console.log(errors)
  await browser.close()
}
