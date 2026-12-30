// Create a portable track index after local file + server validation.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { essays, listSessions } from './sessions.mjs'
import midiFile from 'midi-file'
import { midi } from '../src/export.ts'

const port = Number(process.env.SOUNDDECODE_PORT || 4319)
const base = 'http://127.0.0.1:' + port
const read = async (p) => JSON.parse(await readFile(p, 'utf8'))
const check = await read('.data/fl-report.json')
const library = await listSessions()
const priority = await read('.data/priority-89.json')
const total = 10
assert.equal(priority.length, total)
assert.deepEqual(
  library.map((s) => s.number),
  Array.from({ length: total }, (_, i) => i + 1),
)
const active = new Set(library.map((s) => s.jobId))
assert.equal(active.size, total)
assert.deepEqual(
  check.failed.filter((x) => active.has(x.jobId)),
  [],
)
const flById = new Map(check.items.filter((x) => active.has(x.jobId)).map((x) => [x.jobId, x]))
assert.equal(flById.size, total)
const sum = {
  songs: 0,
  notes: 0,
  seconds: 0,
  rendered: 0,
  voiceNotes: 0,
  recognized: 0,
  ties: 0,
  vowels: 0,
  chords: 0,
}
const rows = [
  [
    '序号',
    '曲名',
    '艺人',
    '风格听感',
    'BPM 估测',
    '调性估测',
    '时长（秒）',
    'MIDI 音符',
    '三和弦候选',
    'Teto 试唱',
    '假名候选',
    '连音',
    '元音代唱',
    '人声辨识度参考（100 分）',
    '编曲辨识度参考（100 分）',
    '人声加编曲辨识度参考（100 分）',
    '主要听点',
    '原曲',
    'FL 导入包',
    '源文件 SHA-256',
    '本地任务',
  ],
]
const notes = [
  '# SoundDecode · 10 首精听手记',
  '',
  '[在本机工作室切换原曲、分轨与 Teto 试唱](' + base + '/)。关闭服务后可运行项目中的 start.cmd。',
  '',
  '以下文字是对本地录音的个人解读。速度、调性及和弦均为候选，频谱中相邻音的叠加也可能被判作和弦。侧声道比例反映左右声道差异，低频取 35–160 Hz。',
  '',
  'Teto 工程采用重音テト AI 104。歌词来自本地听写，非日语和剪切的人声尤其需要人工校词。',
  '',
  '先解压单曲包，在 FL Studio 打开 score.mid，选择所有轨道、每个轨道创建一个通道。在 Playlist 起点放好样式和相应 WAV，保留开头静音并关闭时间拉伸。backing.wav 是分离伴奏，arrangement.wav 按谱重放本曲音符采样。切换试听时先静音其余版本。',
  '',
]
const time = (x) => Math.floor(x / 60) + ':' + String(Math.floor(x % 60)).padStart(2, '0')
const hash = async (path) =>
  createHash('sha256')
    .update(await readFile(path))
    .digest('hex')
const cell = (v) => {
  let s = String(v ?? '')
  if (/^[=+@-]/.test(s)) s = "'" + s
  return '"' + s.replaceAll('"', '""') + '"'
}
async function range(path) {
  const res = await fetch(base + path, { headers: { Range: 'bytes=0-31' } })
  assert.equal(res.status, 206, path)
  assert.equal((await res.arrayBuffer()).byteLength, 32, path)
}
for (const s of library) {
  const n = s.number
  const id = String(n).padStart(2, '0')
  const path = join('.data/jobs', s.jobId)
  const stats = await read('.data/listening/' + id + '.json')
  const score = await read(join(path, 'result.json'))
  const fl = flById.get(s.jobId)
  const stream = '/api/jobs/' + s.jobId + '/files/'
  const src = '/api/sessions/' + n + '/original'
  const player = base + '/?view=sessions#track-' + n
  const [style, title, body] = essays[n]
  assert.equal(String(priority[n - 1].id), s.songId)
  assert.equal(fl.songId, s.songId)
  assert.equal(fl.title, s.title)
  assert.equal(stats.songId, s.songId)
  assert.equal(stats.sha256, await hash(join('.data/sources', stats.source)))
  assert.equal(stats.sha256, await hash(join(path, score.originalFile)))
  assert.equal(score.mode, 'separate')
  assert.ok(body.length > 65 && title && style)
  const published = await (await fetch(base + '/api/sessions/' + n)).json()
  assert.deepEqual(published.essay, essays[n])
  assert.deepEqual(published.comparison, stats.comparison)
  const scores = ['voice', 'arrangement', 'mix'].map((key) => stats.comparison?.[key]?.score ?? '')
  for (const value of scores) {
    assert.ok(value === '' || (Number.isFinite(value) && value >= 0 && value <= 100), id)
  }
  const count = fl.tracks.reduce((m, t) => m + t.notes, 0)
  const voice = s.teto
  assert.equal(!!voice?.rendered, n !== 8)
  if (voice) {
    const meta = await read(join(path, 'teto.json'))
    assert.equal(meta.projectHash, await hash(join(path, 'vocals.svp')))
    assert.equal(meta.singer, 'Kasane Teto')
    assert.equal(meta.frames, fl.frames)
    assert.equal(voice.recognized + voice.vowels + voice.ties, voice.notes)
    assert(voice.mix)
    sum.rendered++
    sum.voiceNotes += voice.notes
    sum.recognized += voice.recognized
    sum.ties += voice.ties
    sum.vowels += voice.vowels
  }
  const files = new Set([...fl.files.filter((f) => f !== score.originalFile), 'bank.wav'])
  // The download button for an editable second voice creates a client-side
  // MIDI file. Compare that output to the independently written ZIP track.
  if (files.has('double.mid')) {
    const events = (data) => midiFile.parseMidi(data).tracks[1].map(({ running, ...event }) => event)
    const remote = await (await fetch(base + '/api/jobs/' + s.jobId + '/result')).json()
    const expected = events(await readFile(join(path, 'double.mid')))
    assert.ok(expected.some(e => e.type === 'pitchBend'))
    assert.deepEqual(events(midi(remote,'double')),expected)
    files.delete('double.mid')
  }
  await Promise.all(
    [src, ...Array.from(files, (f) => stream + f), ...(voice ? [stream + 'teto-mix.mp3'] : [])].map(range),
  )
  const pack = await fetch(base + stream + 'fl-studio.zip', { method: 'HEAD' })
  assert.equal(pack.status, 200)
  assert.ok(Number(pack.headers.get('content-length')) > fl.frames * 20)
  sum.songs++
  sum.notes += count
  sum.seconds += fl.duration
  sum.chords += score.chords.length
  const vocalLabel = voice ? '重音テト AI 试唱（本地听写与音高拟合）' : '无有效主唱音符'
  rows.push([
    id,
    s.title,
    s.artist,
    style,
    fl.bpm,
    score.key || '未定',
    fl.duration.toFixed(3),
    count,
    score.chords.length,
    vocalLabel,
    voice?.recognized,
    voice?.ties,
    voice?.vowels,
    ...scores,
    player,
    base + src,
    base + stream + 'fl-studio.zip',
    stats.sha256,
    s.jobId,
  ])
  notes.push(
    '## ' + id + '　' + s.title,
    '',
    s.artist + '　·　' + style + '　·　' + fl.bpm + ' BPM　·　' + (score.key || '调性未定'),
    '',
    '**' + title + '**',
    '',
    body,
    '',
  )
  const t = stats.turns[0]
  if (t)
    notes.push(
      '从 ' +
        time(t.before.start) +
        ' 起比较 ' +
        time(t.at) +
        ' 前后各五秒。低频占比 ' +
        t.before.bassPct +
        '% → ' +
        t.after.bassPct +
        '%，频谱重心 ' +
        t.before.centroidHz +
        ' → ' +
        t.after.centroidHz +
        ' Hz，侧声道占比 ' +
        t.before.sidePct +
        '% → ' +
        t.after.sidePct +
        '%。',
      '',
    )
  const colors = stats.colors.slice(0, 4).sort((a, b) => a.start - b.start)
  notes.push(
    '和声听点　' +
      colors.map((c) => time(c.start) + ' ' + c.chord + '（' + c.tones.join(' · ') + '）').join('　'),
    '',
    '[打开试听和钢琴卷帘](' +
      player +
      ')　·　[下载 FL Studio 导入包](' +
      base +
      stream +
      'fl-studio.zip)　·　' +
      vocalLabel,
    '',
  )
}
assert.equal(rows.length, total + 1)
assert.ok(rows.every((row) => row.length === rows[0].length))
assert.equal(sum.songs, total)
notes.push(
  '---',
  '',
  '附表中的辨识度按同一时间轴比较 Teto 与分离人声、重放编曲与分离伴奏、二者合成与原曲。分数反映音频特征的接近程度。编曲沿用本曲采样，音色相同会提高分数，音符和歌词仍需逐句核对。',
  '',
)
await mkdir('output', { recursive: true })
await writeFile(
  'output/10首分轨与试唱.csv',
  '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n',
)
await writeFile('output/10首精听手记.md', notes.join('\n'))
await writeFile('.data/sessions-verified.json', JSON.stringify(sum, null, 2))
console.log(sum)
