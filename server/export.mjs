import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { library } from './sync.mjs'
import { loadGuides } from './guides.mjs'
import { catalog, exportRows } from '../src/catalog.ts'
import { midi } from '../src/export.ts'
import { original } from '../src/demo.ts'

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const audioExtensions = new Set([
  '.wav',
  '.flac',
  '.mp3',
  '.m4a',
  '.aac',
  '.ogg',
  '.opus',
  '.aif',
  '.aiff',
  '.ape',
  '.webm',
  '.wma',
])

function compactScore(raw) {
  return {
    duration: raw.duration,
    bpm: raw.bpm ?? null,
    key: raw.key ?? null,
    tracks: Array.isArray(raw.tracks)
      ? raw.tracks.map((t) => ({
          id: t.id,
          name: t.name,
          instrument: t.instrument,
          notes: Array.isArray(t.notes) ? t.notes : [],
        }))
      : [],
    chords: Array.isArray(raw.chords) ? raw.chords : [],
    features: raw.features ?? undefined,
    warnings: Array.isArray(raw.warnings) ? raw.warnings : [],
    mode: raw.mode === 'separate' ? 'separate' : 'quick',
  }
}

export async function loadCompletedJobs(root = '.data/jobs') {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return { jobs: [], scores: {} }
    throw error
  }
  const jobs = []
  const scores = {}
  for (const entry of entries) {
    if (!entry.isDirectory() || !uuid.test(entry.name)) continue
    try {
      const folder = join(root, entry.name)
      const job = JSON.parse(await readFile(join(folder, 'job.json'), 'utf8'))
      if (
        job.id !== entry.name ||
        job.status !== 'done' ||
        !audioExtensions.has(extname(job.originalFile || '')) ||
        job.originalFile !== 'original' + extname(job.originalFile || '')
      ) {
        continue
      }
      const rawScore = JSON.parse(await readFile(join(folder, 'result.json'), 'utf8'))
      jobs.push({
        id: job.id,
        title: job.title,
        artist: job.artist,
        songId: job.songId,
        createdAt: job.createdAt,
        status: 'done',
        progress: 100,
        stage: '分析完成',
      })
      scores[job.id] = compactScore(rawScore)
    } catch {
      /* Ignore incomplete or unreadable job folders. */
    }
  }
  jobs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  return { jobs, scores }
}

const escapeJson = (value) => JSON.stringify(value).replaceAll('<', '\\u003c')

const [snapshot, guides, completedJobs] = await Promise.all([library(), loadGuides(), loadCompletedJobs()])
const { liked, inFolder, study } = catalog(snapshot, completedJobs.jobs, {})
await mkdir('output', { recursive: true })
const html = await readFile('dist/index.html', 'utf8')
const js = html.match(/<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"><\/script>/)
const css = html.match(/<link rel="stylesheet" crossorigin href="(\/assets\/[^"]+\.css)">/)
if (!js || !css) throw Error('构建文件与预期不符，请检查 dist/index.html。')
const [code, styles, banner, icon] = await Promise.all([
  readFile('dist' + js[1], 'utf8'),
  readFile('dist' + css[1], 'utf8'),
  readFile('dist/twilight.png'),
  readFile('dist/sound.svg'),
])
const picture = 'data:image/png;base64,' + banner.toString('base64')
const logo = 'data:image/svg+xml;base64,' + icon.toString('base64')
const bundle = code
  .replace(/<\/script/gi, '<\\/script')
  .replaceAll('/twilight.png', picture)
  .replaceAll('/sound.svg', logo)
const data = escapeJson(snapshot)
const guidesData = escapeJson(guides)
const jobsData = escapeJson(completedJobs)
const page = html
  .replace(js[0], '')
  .replace(css[0], () => '<style>' + styles + '</style>')
  .replaceAll('/twilight.png', picture)
  .replaceAll('/sound.svg', logo)
  .replace(
    '</body>',
    () =>
      '<script type="application/json" id="library-snapshot">' +
      data +
      '</script>' +
      '<script type="application/json" id="guides-snapshot">' +
      guidesData +
      '</script>' +
      '<script type="application/json" id="jobs-snapshot">' +
      jobsData +
      '</script>' +
      '<script type="module">' +
      bundle +
      '</script></body>',
  )
await writeFile('output/SoundDecode.html', page)
if (study.length) {
  const title = study.length + '首赏析导读'
  await writeFile(
    'output/' + title + '.html',
    page
      .replace('id="library-snapshot"', 'id="library-snapshot" data-view="priority"')
      .replace(/<title>.*?<\/title>/, '<title>' + title + ' · SoundDecode</title>'),
  )
  console.log(
    '本次清单',
    study.length,
    '首，附文字资料',
    study.filter((s) => s.guide.sources.length).length,
    '首',
  )
}
await writeFile('output/我喜欢的音乐.csv', exportRows(liked))
await writeFile('output/优先赏析.csv', exportRows(liked.filter((s) => s.priority >= 50)))
const target = process.argv[2]
if (target) {
  const folder = snapshot.playlists.find(
    (p) => p.kind === 'created' && (p.name === target || p.id === target),
  )
  if (!folder) throw new Error('没有这个自建歌单的本地明细')
  const name = folder.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 90)
  const filename = 'output/歌单-' + name + '.csv'
  await writeFile(filename, exportRows(inFolder(folder)))
  console.log(filename, folder.count, '首')
}
await writeFile('output/落日航线.mid', midi(original))
console.log(
  '已生成个人快照、曲库 CSV、优先赏析 CSV 和示例 MIDI。内嵌赏析',
  Object.keys(guides).length,
  '首，已完成乐谱',
  completedJobs.jobs.length,
  '首。',
)
console.log(
  '喜欢',
  liked.length,
  '待分类',
  liked.filter((s) => s.style.genre === '待分类').length,
  '优先',
  liked.filter((s) => s.priority >= 50).length,
)
console.log(
  '置信度',
  Object.entries(Object.groupBy(liked, (s) => s.style.confidence)).map(([name, g]) => [name, g.length]),
)
