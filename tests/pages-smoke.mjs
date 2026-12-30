// Set PAGES_URL to the root of the published project, including its subdirectory.
// Local runs exercise the audio transport. Public runs check media with HEAD only.
import assert from 'node:assert/strict'
import { open } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const base = new URL(process.env.PAGES_URL || 'http://127.0.0.1:4321/SoundDecode/')
if (!base.pathname.endsWith('/')) base.pathname += '/'
const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
const page = await browser.newPage({ viewport: { width: 1460, height: 960 } })
page.setDefaultTimeout(30000)
const issues = []
const links = new Set()
const packages = new Set()
const audio = page.locator('audio')
const button = (name) => page.getByRole('button', { name, exact: true })
const lane = (name) => page.locator('.sd-tracks').getByRole('button', { name, exact: true })
const currentAudio = () => audio.evaluate((a) => a.src)
const webMedia = /\.(?:mp3|m4a|flac|wav|zip|mid|lrc|svp)(?:$|\?)/i

function inProject(url) {
  const u = new URL(url)
  return u.origin === base.origin && u.pathname.startsWith(base.pathname) && !u.pathname.includes('/api/')
}
function download(url) {
  assert.ok(
    inProject(url) || /^https:\/\/github\.com\/[^/]+\/sounddecode\/releases\/download\//i.test(url),
    url,
  )
  links.add(url)
}
page.on('pageerror', (e) => issues.push(e.message))
page.on('response', (r) => {
  if (r.status() >= 400) issues.push(r.status() + ' ' + r.url())
})
page.on('request', (request) => {
  const url = request.url()
  if (url.startsWith('http') && !inProject(url)) issues.push('Outside project: ' + url)
})

async function progressing(url, start = 0) {
  await page.waitForFunction(
    ([expected, after]) => {
      const a = document.querySelector('audio')
      return a.currentSrc === expected && !a.paused && a.currentTime > after + 0.05 && a.readyState >= 2
    },
    [url, start],
  )
}

async function checkSong(n) {
  const item = page.locator('.sd-song').nth(n - 1)
  const title = await item.locator('b').innerText()
  await item.click()
  await page.getByRole('heading', { name: title, exact: true, level: 1 }).waitFor()
  await page.locator('.sd-reading h2').waitFor()
  await page.locator('.sd-timeline rect').first().waitFor()
  assert.equal(new URL(page.url()).hash, '#track-' + n)
  assert.equal(await page.locator('.sd-compare[open]').count(), 0)
  const instrumental = n === 8
  assert.equal(await lane('Teto 独唱').isDisabled(), instrumental)
  assert.equal(await button('Teto 调声').isDisabled(), instrumental)
  if (!instrumental) {
    assert.ok((await page.locator('.sd-lyric-scroll button').count()) > 0)
    download(await page.locator('.sd-lyric-head a').evaluate((a) => a.href))
  }
  const original = await currentAudio()
  assert.ok(inProject(original), original)
  assert.match(original, /\.(?:mp3|m4a)(?:$|\?)/i)
  links.add(original)
  links.add(new URL('bank.flac', original).href)
  if (local) {
    await button('播放').click()
    await progressing(original)
    await button('暂停').click()
  }
  await page.locator('.sd-compare summary').click()
  await page.locator('.sd-match-row').first().waitFor()
  assert.equal(await page.locator('.sd-match-row').count(), instrumental ? 1 : 3)
  await button('分轨下载').click()
  await page.locator('.sd-files').waitFor()
  const pack = await page.locator('.sd-export').evaluate((a) => a.href)
  assert.match(pack, /\.zip(?:$|\?)/i)
  packages.add(pack)
  const urls = await page.locator('.sd-desk a[download]').evaluateAll((els) => els.map((a) => a.href))
  download(pack)
  for (const url of urls) download(url)
  assert.ok(
    urls.some((u) => /score\.mid/i.test(u)),
    'Missing score for #' + n,
  )
  assert.ok(urls.some((u) => /\.svp/i.test(u)) === !instrumental)
  const wav = page.locator('.sd-files button[data-wav]')
  assert.ok((await wav.count()) >= (instrumental ? 5 : 8))
  for (const url of await page
    .locator('.sd-desk button[data-wav]')
    .evaluateAll((els) => els.map((e) => e.dataset.wav)))
    download(url)
  if (local && (n === 1 || n === 8)) {
    const track = n === 1 ? page.locator('.sd-desk button[data-wav$="/teto.mp3"]') : wav.first()
    const saved = page.waitForEvent('download')
    await track.first().click()
    const file = await saved
    assert.match(file.suggestedFilename(), /\.wav$/i)
    const fd = await open(await file.path(), 'r')
    try {
      const { buffer } = await fd.read(Buffer.alloc(44), 0, 44, 0)
      assert.equal(buffer.toString('ascii', 0, 4), 'RIFF')
      assert.equal(buffer.toString('ascii', 8, 12), 'WAVE')
      assert.equal(buffer.readUInt16LE(20), 1)
      assert.equal(buffer.readUInt16LE(22), n === 1 ? 1 : 2)
      assert.equal(buffer.readUInt32LE(24), 44100)
      assert.equal(buffer.readUInt16LE(34), 16)
      const bytes = (await fd.stat()).size
      assert(bytes > 1000000)
      assert.equal(buffer.readUInt32LE(40), bytes - 44)
    } finally {
      await fd.close()
      await file.delete()
    }
  }
  console.log('Checked', n, title)
}

async function checkEditors() {
  await page.goto(base.href + '?editor=roll&at=47#track-5')
  await page.locator('.mr-grid').waitFor()
  assert.equal(await page.locator('.mr-track').count(), 6)
  assert.match(await page.locator('.sd-pos').innerText(), /0:47/)
  await button('静音人声').click()
  for (const mode of ['纯 MIDI', '本曲采样']) {
    await button(mode).click()
    assert.equal(await button(mode).getAttribute('aria-pressed'), 'true')
    assert.equal(await button('静音人声').getAttribute('aria-pressed'), 'true')
    const position = await page.locator('.sd-pos').innerText()
    const bank = mode === '本曲采样' && page.waitForResponse((r) => r.ok() && /bank\.flac/i.test(r.url()))
    await button('播放卷帘').click()
    if (bank) await bank
    await button('暂停卷帘').waitFor()
    await page.waitForFunction((p) => document.querySelector('.sd-pos').innerText !== p, position)
    await button('暂停卷帘').click()
  }
  await button('Teto 调声').click()
  await page.locator('.tv-roll').waitFor()
  const layers = page.locator('.tv-voices button')
  assert.equal(await layers.count(), 2)
  await layers.nth(1).click()
  assert.equal(await layers.nth(1).getAttribute('aria-pressed'), 'true')
  assert.ok((await page.locator('.tv-fields input').count()) >= 5)
  await button('逐曲赏析').click()
  await lane('原曲').click()
  await page.locator('.sd-lyric-scroll button').nth(1).click()
  await progressing(await currentAudio())
  await button('跟听暂停').click()
}

async function checkMixes() {
  const original = await currentAudio()
  if (local) {
    await button('播放').click()
    await progressing(original)
  }
  const sources = new Set()
  for (const name of [
    '原唱',
    '分离伴奏',
    'Teto 独唱',
    'Teto + 分离伴奏',
    '重放编曲',
    'Teto + 重放编曲',
    '原曲',
  ]) {
    const before = await audio.evaluate((a) => a.currentTime)
    await lane(name).click()
    const url = await currentAudio()
    assert.ok(inProject(url), url)
    assert.ok(!sources.has(url), 'Duplicated source: ' + name)
    sources.add(url)
    links.add(url)
    if (local) await progressing(url, before)
  }
  assert.equal(await currentAudio(), original)
  if (local) await button('暂停').click()
}

async function head(url) {
  const response = await page.request.head(url, { timeout: 30000 })
  assert.ok(response.ok(), response.status() + ' ' + url)
  assert.notEqual(response.headers()['content-length'], '0', url)
  assert.doesNotMatch(response.headers()['content-type'] || '', /text\/html/i, url)
}

try {
  if (!local) {
    await page.route('**/*', (route) => {
      const request = route.request()
      if (request.resourceType() === 'media' || webMedia.test(request.url())) return route.abort()
      // Validate the hosted score URLs without re-downloading music or lyrics.
      const data = new URL(request.url()).pathname.match(/\/songs\/(0[1-9]|10)\/(result|analysis)\.json$/)
      if (data && inProject(request.url())) {
        links.add(request.url())
        return route.fulfill({ path: '.data/pages-content' + data[0], contentType: 'application/json' })
      }
      return route.continue()
    })
  }
  await page.goto(base.href + '#track-1')
  await page.locator('.sd-song').first().waitFor()
  assert.equal(await page.locator('.sd-song').count(), 10)
  for (let n = 1; n <= 10; n++) await checkSong(n)
  assert.equal(packages.size, 10, 'Each song must link to its own FL Studio ZIP')
  await checkMixes()
  if (local) await checkEditors()
  const targets = [...links].filter((url) => !local || inProject(url))
  for (let i = 0; i < targets.length; i += 5) await Promise.all(targets.slice(i, i + 5).map(head))
  assert.deepEqual(issues, [])
  console.log(
    '10 sessions, 10 FL packages, %d HEAD checks, %s',
    targets.length,
    local ? 'playback and editors' : 'remote media HEAD only',
  )
} finally {
  if (issues.length) console.error(issues)
  await browser.close()
}
