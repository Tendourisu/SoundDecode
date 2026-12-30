// Prepare a static, read-only version of the listening workspace. The public tree
// is an allowlist, never a recursive copy of .data, output or the working tree.
import assert from 'node:assert/strict'
import { copyFile, mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'vite'
import { listSessions, essays } from '../server/sessions.mjs'
import { writeLibrary } from './pages-library.mjs'

const root = '.data/pages-content'
const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
const write = async (path, obj) => {
  const body = JSON.stringify(obj)
  assert(
    !/(?:[a-z]:\\\\|file:\/\/|\.data[\\/]|(?:^|\/)Users\/|github_pat_|ghp_)/i.test(body),
    'Private path in ' + path,
  )
  await writeFile(path, body)
}
const local = await listSessions()
assert.equal(local.length, 10)
const sessions = []
const published = []
for (const song of local) {
  const n = song.number
  assert.equal(n, sessions.length + 1)
  const id = String(n).padStart(2, '0')
  assert.match(song.jobId, /^[a-f0-9-]{36}$/)
  const job = join('.data/jobs', song.jobId)
  const directory = join(root, 'songs', id)
  await mkdir(directory, { recursive: true })
  const { source, overall, sections, turns, reprise, colors, chords, lines, comparison, pulse, songId } =
    await json('.data/listening/' + id + '.json')
  assert.equal(String(songId), String(song.songId))
  assert.ok(source.startsWith(id + '. ') && !/[\\/]/.test(source))
  const score = await json(join(job, 'result.json'))
  assert.equal(score.originalFile, 'original.' + song.extension)
  assert.equal(song.teto?.rendered === true, n !== 8)
  const media = ['bank.flac', score.originalFile, 'backing.mp3', 'arrangement.mp3']
  const tracks = ['score.mid']
  for (const t of score.tracks) {
    assert.match(t.id, /^(drums|bass|other|piano|vocals|double)$/)
    if (t.audioFile) media.push(t.id + '.mp3')
    if (t.midiFile) tracks.push(t.id + '.mid')
  }
  if (n !== 8) {
    const svp = await json(join(job, 'vocals.svp'))
    svp.renderConfig.destination = ''
    await write(join(directory, 'vocals.svp'), svp)
    media.push('teto.mp3', 'remix.mp3', 'teto-mix.mp3')
    tracks.push('lyrics.lrc')
  }
  for (const name of tracks) await copyFile(join(job, name), join(directory, name))
  await write(join(directory, 'analysis.json'), {
    source,
    overall,
    sections,
    turns,
    reprise,
    colors,
    chords,
    lines,
    comparison,
    pulse,
    essay: essays[n],
  })
  await write(join(directory, 'result.json'), score)
  const files = [...tracks, ...media, 'analysis.json', 'result.json', ...(n === 8 ? [] : ['vocals.svp'])]
  const found = await readdir(directory)
  assert.deepEqual(found.sort(), files.sort(), directory)
  published.push(...files.map((name) => join(directory, name)))
  sessions.push({ ...song, jobId: id })
}
await write(join(root, 'sessions.json'), sessions)
await writeLibrary(root, sessions)
await writeFile(join(root, '.nojekyll'), '')
const bundle = await build({
  mode: 'pages',
  build: { outDir: root, emptyOutDir: false, copyPublicDir: false },
})
const currentAssets = new Set([bundle].flat().flatMap((b) => b.output.map((asset) => asset.fileName)))
for (const file of await readdir(join(root, 'assets'))) {
  if (/^(?:index-[\w-]+\.js|style-[\w-]+\.css)$/.test(file) && !currentAssets.has('assets/' + file))
    await unlink(join(root, 'assets', file))
}
for (const name of ['sound.svg', 'twilight.png']) await copyFile('public/' + name, join(root, name))
const size = (await Promise.all(published.map((p) => stat(p)))).reduce((sum, s) => sum + s.size, 0)
assert(size < 980000000)
console.log('Prepared ' + published.length + ' files for ' + sessions.length + ' songs (' + size + ' bytes).')
