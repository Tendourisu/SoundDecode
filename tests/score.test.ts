import assert from 'node:assert/strict'
import test from 'node:test'
import { parseMidi, type MidiEvent } from 'midi-file'
import { catalog, exportRows } from '../src/catalog.ts'
import { bar, demo, lesson, moments, original } from '../src/demo.ts'
import { midi } from '../src/export.ts'
import { examples } from '../src/listening.ts'
import type { Job, Library, Track } from '../src/types.ts'

const beat = 60 / 128
const track = (id: string) => original.tracks.find((t) => t.id === id)!
const measure = (id: string, n: number) =>
  track(id).notes.filter((note) => note.time >= (n - 1) * bar && note.time < n * bar)
const pitches = (id: string, n: number) => measure(id, n).map((note) => note.midi)

test('六个主题的十二段对照试听仅使用原创示例，指定的音轨在每段都有音符', () => {
  assert.equal(Object.keys(examples).length, 6)
  for (const { a, b } of Object.values(examples)) {
    for (const [name, start, tracks] of [a, b]) {
      assert.ok(start >= 0 && (start + 2) * bar <= original.duration, name)
      const hasNotes = (id: string) => measure(id, start + 1).length + measure(id, start + 2).length > 0
      if (tracks.length) assert.ok(tracks.every(hasNotes), name)
      else
        assert.ok(
          original.tracks.some((t) => hasNotes(t.id)),
          name,
        )
    }
  }
})

test('原创示例为完整的 32 小节，所有音符有序且落在 60 秒范围内', () => {
  assert.equal(original.duration, 60)
  assert.equal(demo.duration, original.duration)
  assert.equal(original.bpm, 128)
  assert.equal(bar, beat * 4)
  assert.equal(original.chords.length, 32)
  assert.equal(original.chords.length * bar, original.duration)
  assert.deepEqual(
    original.tracks.map((t) => t.id),
    ['lead', 'piano', 'bass', 'arp', 'drums'],
  )
  for (const t of original.tracks) {
    assert.ok(t.notes.length)
    let prev = 0
    for (const note of t.notes) {
      assert.ok(note.time >= prev && note.duration > 0 && note.time + note.duration <= original.duration)
      assert.ok(Number.isInteger(note.midi) && note.midi >= 0 && note.midi <= 127)
      assert.ok(note.velocity > 0 && note.velocity <= 1)
      prev = note.time
    }
  }
})

test('每小节的钢琴、琶音与低音符合标注和弦，开头允许省略根音', () => {
  const roots: Record<string, number> = { A: 9, B: 11, 'C♯': 1, D: 2, E: 4, 'F♯': 6 }
  const quality: Record<string, number[]> = {
    '': [0, 4, 7],
    '6': [0, 4, 7, 9],
    '7': [0, 4, 7, 10],
    sus4: [0, 5, 7],
    m7: [0, 3, 7, 10],
    maj7: [0, 4, 7, 11],
    maj9: [0, 4, 7, 11, 14],
  }
  original.chords.forEach(({ name, time, duration }, i) => {
    assert.equal(time, i * bar)
    assert.equal(duration, bar)
    const [, letter, suffix] = /^([A-G]♯?)(.*)$/.exec(name)!
    assert.ok(letter && suffix !== undefined && quality[suffix], name)
    const root = roots[letter]!
    const expected = new Set(quality[suffix]!.map((offset) => (root + offset) % 12))
    const played = ['bass', 'piano', 'arp'].flatMap((id) => pitches(id, i + 1))
    const actual = new Set(played.map((n) => n % 12))
    if (i < 2) actual.add(root)
    else assert.equal(pitches('bass', i + 1)[0]! % 12, root)
    assert.deepEqual(actual, expected, '第 ' + (i + 1) + ' 小节 ' + name)
  })
})

test('赏析定位与音轨一致，核对钢琴共同音、切分、琶音偏移和变化音', () => {
  assert.equal(moments.length, lesson.sections.length)
  assert.deepEqual(
    moments.map((i) => i + 1),
    [1, 5, 9, 11, 17, 25],
  )
  assert.match(lesson.summary, /128/)
  const bodies = lesson.sections.map((s) => s.body)
  assert.match(bodies[0]!, /根音 D.*Dmaj9.*E6/)
  assert.equal(measure('bass', 1).length, 0)
  assert.deepEqual(pitches('piano', 1), [54, 57, 61, 64])
  assert.deepEqual(pitches('piano', 2).slice(-2), [61, 64])
  assert.equal(pitches('lead', 1)[0]! % 12, 4)
  assert.match(bodies[1]!, /第\s*5\s*小节.*底鼓.*贝斯.*军鼓/)
  const drumBeats = (key: number) =>
    measure('drums', 5)
      .filter((n) => n.midi === key)
      .map((n) => (n.time - 4 * bar) / beat)
  assert.deepEqual(drumBeats(36), [0, 1.5, 2, 2.75])
  assert.deepEqual(drumBeats(38), [1, 3])
  const bassBeats = measure('bass', 5).map((n) => (n.time - 4 * bar) / beat)
  assert.ok(drumBeats(36).every((t) => bassBeats.includes(t)))
  assert.match(bodies[2]!, /第\s*9\s*小节.*59\s*毫秒/)
  const offset = track('arp').notes[0]!.time - 8 * bar
  assert.equal(Math.round(offset * 1000), 59)
  assert.deepEqual(
    measure('arp', 9).map((n) => (n.time - 8 * bar) / beat),
    Array.from({ length: 8 }, (_, i) => i * 0.5 + 0.125),
  )
  assert.match(bodies[3]!, /C♯m7.*E♯.*C♯7.*F♯m7/)
  assert.deepEqual(
    [3, 11, 12].map((i) => original.chords[i - 1]!.name),
    ['C♯m7', 'C♯7', 'F♯m7'],
  )
  assert.deepEqual(
    [3, 11].map((i) => pitches('piano', i)[0]),
    [52, 53],
  )
})

test('赏析后两段与实际编曲一致，核对留白、军鼓渐强、回归与收尾', () => {
  assert.match(lesson.sections[4]!.body, /第\s*17\s*小节.*20\s*小节.*渐强/)
  assert.equal(measure('drums', 17).length + measure('arp', 17).length, 0)
  assert.ok(measure('piano', 17)[0]!.duration > measure('piano', 16)[0]!.duration)
  assert.ok(Math.max(...pitches('lead', 17)) < Math.max(...pitches('lead', 16)))
  const fill = measure('drums', 20)
  assert.equal(fill.length, 4)
  assert.ok(
    fill.every(
      (n, i) => n.midi === 38 && n.time >= 20 * bar - beat && (!i || n.velocity > fill[i - 1]!.velocity),
    ),
  )
  assert.match(lesson.sections[5]!.body, /第\s*25\s*小节.*A 大三和弦/)
  assert.deepEqual(pitches('lead', 1), pitches('lead', 25))
  assert.equal(original.chords[0]!.name, original.chords[24]!.name)
  assert.ok(['bass', 'drums', 'arp'].every((id) => measure(id, 25).length))
  assert.deepEqual(pitches('lead', 32), [81])
  assert.equal(pitches('bass', 32)[0]! % 12, 9)
  assert.equal(original.chords[31]!.name, 'A')
})

// Reconstruct each note from the emitted bytes, pairing events independently of export order.
function verifyPart(events: MidiEvent[], source: Track, channel: number) {
  const name = events.find((e) => e.type === 'trackName')
  assert.equal(name?.text, source.id)
  assert.equal(events.find((e) => e.type === 'programChange')?.channel, channel)
  const active = new Map<number, { start: number; velocity: number }>()
  const decoded: number[][] = []
  let tick = 0
  for (const event of events) {
    assert.ok(Number.isInteger(event.deltaTime) && event.deltaTime >= 0)
    tick += event.deltaTime
    if (event.type !== 'noteOn' && event.type !== 'noteOff') continue
    assert.equal(event.channel, channel)
    const pitch = event.noteNumber
    if (event.type === 'noteOn') {
      assert.ok(!active.has(pitch), source.id + ' 同音符重复打开')
      active.set(pitch, { start: tick, velocity: event.velocity })
    } else {
      const n = active.get(pitch)
      assert.ok(n && tick > n.start, source.id + ' 找不到匹配起音')
      decoded.push([pitch, n.start, tick, n.velocity])
      active.delete(pitch)
    }
  }
  assert.equal(active.size, 0)
  assert.equal(events.at(-1)?.type, 'endOfTrack')
  assert.equal(tick, 32 * 4 * 480)
  const ticks = (seconds: number) => Math.round((seconds * 480) / beat)
  const expected = source.notes.map((n) => [
    n.midi,
    ticks(n.time),
    ticks(n.time + n.duration),
    Math.round(n.velocity * 127),
  ])
  assert.deepEqual(decoded.sort(), expected.sort())
}

test('多轨 MIDI 与独立分轨可读回，每个起止时刻、音高、力度和鼓通道正确', () => {
  const output = parseMidi(midi(original))
  assert.deepEqual(output.header, { format: 1, numTracks: 6, ticksPerBeat: 480 })
  const conductor = output.tracks[0]!
  assert.equal(conductor.find((e) => e.type === 'setTempo')?.microsecondsPerBeat, 468750)
  const meter = conductor.find((e) => e.type === 'timeSignature')
  assert.deepEqual([meter?.numerator, meter?.denominator], [4, 4])
  assert.equal(
    conductor.reduce((ticks, e) => ticks + e.deltaTime, 0),
    61440,
  )
  original.tracks.forEach((part, i) => {
    const solo = parseMidi(midi(original, part.id))
    assert.equal(solo.header.numTracks, 2)
    assert.deepEqual(solo.tracks[0], conductor)
    verifyPart(output.tracks[i + 1]!, part, part.id === 'drums' ? 9 : i)
    verifyPart(solo.tracks[1]!, part, part.id === 'drums' ? 9 : 0)
  })
})

test('无拍速时 MIDI 使用 120 BPM，静音轨省略，相同音高重新起音前先释放', () => {
  const n = { ...track('lead').notes[0]!, duration: 0.5 }
  const tracks = [
    { ...track('lead'), notes: [n, { ...n, time: 0.5 }] },
    { ...track('arp'), notes: [] },
  ]
  const { tracks: parsed } = parseMidi(midi({ ...original, tracks, bpm: null, duration: 1 }))
  assert.equal(parsed.length, 2)
  assert.equal(parsed[0]!.find((e) => e.type === 'setTempo')?.microsecondsPerBeat, 500000)
  assert.deepEqual(
    parsed[1]!.filter((e) => e.type === 'noteOn' || e.type === 'noteOff').map((e) => [e.type, e.deltaTime]),
    [
      ['noteOn', 0],
      ['noteOff', 480],
      ['noteOn', 0],
      ['noteOff', 480],
    ],
  )
})

const library: Library = {
  source: 'test',
  warnings: [],
  playlists: [
    { id: '1', name: '喜欢', count: 2, kind: 'liked' },
    { id: '2', name: 'Jersey Club', count: 1, kind: 'created' },
  ],
  songs: [
    {
      id: 'x',
      title: '示例',
      artist: '甲',
      playlistIds: ['1', '2'],
      liked: true,
      priority: 70,
      priorityReasons: ['学琴'],
      order: 2,
    },
    {
      id: 'y',
      title: '示例二',
      artist: '乙',
      playlistIds: ['1'],
      liked: true,
      priority: 20,
      priorityReasons: [],
      playCount: 0,
      order: 1,
    },
  ],
}
const job = (id: string, status: Job['status'], songId?: string): Job => ({
  id,
  status,
  songId,
  title: '本机',
  artist: '用户',
  createdAt: '2026-01-01',
  progress: 0,
  stage: '',
})

test('歌单详情采用各自的顺序，不改动红心歌单排序和优先级', () => {
  const { inFolder, liked } = catalog(library, [], {})
  const folder = { id: '3', name: '中', kind: 'created', count: 2, trackIds: ['y', 'x'] }
  assert.deepEqual(
    inFolder(folder).map((s) => [s.id, s.order, s.priority]),
    [
      ['y', 1, 20],
      ['x', 2, 70],
    ],
  )
  assert.deepEqual(
    liked.map((s) => [s.id, s.order]),
    [
      ['x', 2],
      ['y', 1],
    ],
  )
})

test('目录分别统计喜欢、独立本地与乐谱版本，单曲关联最新完成任务', () => {
  const jobs = [
    job('5', 'running', 'x'),
    job('4', 'done', 'x'),
    job('3', 'done', 'x'),
    job('2', 'done'),
    job('1', 'error', 'y'),
  ]
  const { all, scores, local, liked, byId } = catalog(library, jobs, { y: '爵士' })
  assert.deepEqual([liked.length, local.length, all.length, scores.length], [2, 1, 3, 4])
  assert.equal(scores.at(-1)?.id, demo.id)
  assert.deepEqual(
    scores.slice(0, -1).map((s) => s.job?.id),
    ['4', '3', '2'],
  )
  assert.equal(byId.get('x')?.job?.id, '4')
  assert.equal(byId.get('y')?.job, undefined)
  assert.deepEqual(byId.get('x')?.folders, ['Jersey Club'])
  assert.equal(byId.get('x')?.style.genre, 'Jersey Club')
  assert.equal(byId.get('y')?.style.genre, '爵士')
  assert.equal(new Set(all.map((s) => s.id)).size, all.length)
})

test('CSV 可区分未知播放次数和零，保留多行与引号，并保护公式前缀', () => {
  const { liked } = catalog(library, [], { y: '爵士' })
  const csv = exportRows(liked)
  assert.ok(csv.startsWith('\uFEFF"歌曲编号","歌名"'))
  const rows = csv.split('\r\n')
  assert.equal(rows.length, 3)
  assert.equal(rows[0]!.split('","').length, 12)
  assert.ok(rows[1]!.endsWith('"70","学琴","","2"'))
  assert.ok(rows[2]!.endsWith('"20","","0","1"'))
  const quoted = exportRows([{ ...liked[0]!, title: '一行,"引号"\n另一行', artist: '=1+1', album: '@test' }])
  assert.ok(quoted.includes('"一行,""引号""\n另一行","\'=1+1","\'@test"'))
})
