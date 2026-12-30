// Build only the public listening assets of the ten approved sessions.
// Full project downloads are packaged separately and keep the lossless stems.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { copyFile, mkdir, readFile, realpath, rename, stat } from 'node:fs/promises'
import { resolve, relative, join } from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { listSessions } from '../server/sessions.mjs'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const data = join(root, '.data')
const output = join(data, 'pages-content', 'songs')
const sessions = await listSessions(data)
assert.deepEqual(
  sessions.map((s) => s.number),
  Array.from({ length: 10 }, (_, i) => i + 1),
)
const names = ['drums', 'bass', 'other', 'piano', 'vocals', 'backing', 'arrangement']
const transfer = new Set(['original.mp3', 'original.m4a', 'teto-mix.mp3'])
const legalTags = new Set([
  'encoder',
  'major_brand',
  'minor_version',
  'compatible_brands',
  'language',
  'handler_name',
  'vendor_id',
])
const tasks = []
const concurrency = 4
const maxTotal = 915000000
const rates = { 2: 192, 1: 160 }
const opts = { encoding: 'utf8', windowsHide: true, maxBuffer: 1024 * 1024 }
const probe = async (path) => {
  const { stdout } = await run(
    'ffprobe',
    ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path],
    opts,
  )
  const { format, streams } = JSON.parse(stdout)
  assert.equal(streams.length, 1)
  assert.equal(streams[0].codec_type, 'audio')
  for (const info of [format, streams[0]]) {
    for (const [tag, value] of Object.entries(info.tags || {})) {
      assert(
        legalTags.has(tag.toLowerCase()) && !/[\\/@]|:\\|https?:/i.test(value),
        'Unexpected tag in ' + path,
      )
    }
  }
  return streams[0]
}
const ffmpeg = async (args) =>
  (await run('ffmpeg', ['-nostdin', '-v', 'error', '-threads', '1', '-filter_threads', '1', ...args], opts))
    .stdout
const pcmHash = (path) => ffmpeg(['-i', path, '-c:a', 'pcm_s16le', '-f', 'hash', '-hash', 'sha256', '-'])

async function stage({ src, dst, duration }) {
  const tmp = dst + '.building'
  const copy = transfer.has(src.split(/[\\/]/).at(-1))
  const bank = dst.endsWith('.flac')
  if (copy) {
    await copyFile(src, tmp)
  } else {
    const channels = src.endsWith('teto.wav') || bank ? 1 : 2
    const encoder = bank
      ? ['-c:a', 'flac', '-compression_level', '6', '-f', 'flac']
      : ['-c:a', 'libmp3lame', '-b:a', rates[channels] + 'k', '-write_xing', '1', '-f', 'mp3']
    await ffmpeg(['-i', src, '-map', '0:a:0', '-vn', '-map_metadata', '-1', ...encoder, '-y', tmp])
  }
  const audio = await probe(tmp)
  if (bank) {
    assert.equal(audio.codec_name, 'flac')
    assert.equal(+audio.sample_rate, 22050)
    assert.equal(audio.channels, 1)
    assert.equal(await pcmHash(src), await pcmHash(tmp), 'FLAC frame data mismatch')
  } else {
    assert(Math.abs(+audio.duration - duration) < 0.08, 'Unexpected duration in ' + dst)
    if (copy) assert((await readFile(src)).equals(await readFile(tmp)))
    else {
      assert.equal(+audio.sample_rate, 44100)
      assert.equal(audio.channels, src.endsWith('teto.wav') ? 1 : 2)
    }
  }
  const bytes = (await stat(tmp)).size
  assert(bytes > 0 && bytes < 100 * 1024 * 1024)
  await rename(tmp, dst)
  console.log(relative(output, dst), bytes)
  return bytes
}

for (const session of sessions) {
  const { number, jobId, songId, extension, teto, duration } = session
  assert.match(jobId, /^[\da-f-]{36}$/)
  assert(['mp3', 'm4a'].includes(extension))
  const folder = join(data, 'jobs', jobId)
  const dest = join(output, ('0' + number).slice(-2))
  const job = JSON.parse(await readFile(join(folder, 'job.json'), 'utf8'))
  assert(job.status === 'done' && job.songId === songId && job.originalFile === 'original.' + extension)
  await mkdir(dest, { recursive: true })
  assert.equal(await realpath(dest), resolve(dest))
  const include = [...names, ...(teto?.rendered ? ['teto', 'remix'] : [])]
  const files = [
    ['bank.wav', 'bank.flac'],
    [job.originalFile, job.originalFile],
    ...include.map((n) => [n + '.wav', n + '.mp3']),
  ]
  if (teto?.mix) files.push(['teto-mix.mp3', 'teto-mix.mp3'])
  for (const [i, o] of files) {
    const src = join(folder, i)
    assert.equal(await realpath(src), resolve(src))
    tasks.push({ src, dst: join(dest, o), duration })
  }
}
let bytes = 0,
  ok = 0
const queue = tasks.slice()
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (queue.length) {
      const amount = await stage(queue.shift())
      bytes += amount
      ok++
    }
  }),
)
console.log('Verified', ok, 'files,', bytes, 'bytes')
assert.equal(ok, tasks.length)
assert(bytes < maxTotal, 'Audio budget exceeded')
