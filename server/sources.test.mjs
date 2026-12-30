import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { checkSources, toCsv } from './sources.mjs'

function directory(t, names = []) {
  const root = mkdtempSync(join(tmpdir(), 'sounddecode-sources-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const name of names) writeFileSync(join(root, name), '')
  return root
}

const song = { id: '42', title: '信号', artist: '测试', duration: 1 }

test('only explicit local directories, never probe protected or unrelated files', (t) => {
  const root = directory(t, ['无关歌曲.mp3', '信号.NCM', '其他.ncm', '信号.txt'])
  assert.throws(() => checkSources([song], []), /指定/)
  assert.throws(() => checkSources([song], ['https://example.invalid/']), /本地/)
  assert.throws(() => checkSources([song], ['\\\\server\\music']), /本地/)
  const opened = []
  const { protectedCount, rows } = checkSources(
    [song, { id: '2', title: '缺失', artist: '' }],
    [root],
    (path) => opened.push(path),
  )
  assert.deepEqual(opened, [])
  assert.equal(protectedCount, 2)
  assert.match(rows[0].status, /受保护/)
  assert.equal(rows[0].name, '信号.NCM')
  assert.equal(rows[0].codec, undefined)
  assert.equal(rows[1].status, '待提供')
})

test('same-length editions marked only at album level require review without opening audio', (t) => {
  const root = directory(t, ['测试 - 信号.wav'])
  let opened = false
  const { rows } = checkSources([{ ...song, album: '信号(Korean ver.)' }], [root], () => {
    opened = true
    return { codec: 'pcm_s16le', duration: 1 }
  })
  assert.match(rows[0].status, /语言版本/)
  assert.equal(opened, false)
})

test('prefer a unique lossless match over lossy, excluding wrong lengths', (t) => {
  const root = directory(t, ['信号.mp3', '测试 - 信号.flac', '信号.aiff'])
  const metadata = {
    '信号.mp3': { codec: 'mp3', duration: 1.02 },
    '测试 - 信号.flac': { codec: 'flac', duration: 1.01 },
    '信号.aiff': { codec: 'pcm_s16be', duration: 123 },
  }
  const { rows } = checkSources([song], [root, root], (file) => metadata[basename(file)])
  assert.equal(rows[0].status, '已匹配')
  assert.equal(rows[0].codec, 'flac')
  assert.equal(rows[0].name, '测试 - 信号.flac')
})

test('ambiguous credits, duplicate files and length mismatch require review', (t) => {
  const root = directory(t, ['信号.wav'])
  const second = { ...song, id: '23', artist: '乙' }
  const metadata = () => ({ codec: 'pcm_s16le', duration: 1 })
  const duplicate = checkSources([song, second], [root], metadata)
  assert.ok(duplicate.rows.every((row) => row.status.includes('同名') && !row.name))
  const mismatch = checkSources([song], [root], () => ({ codec: 'pcm_s16le', duration: 4.25 }))
  assert.match(mismatch.rows[0].status, /时长不符/)
  assert.equal(mismatch.rows[0].name, undefined)
  assert.equal(mismatch.rows[0].delta, 3.25)
  mkdirSync(join(root, '副本'))
  writeFileSync(join(root, '副本/信号.wav'), '')
  assert.match(checkSources([song], [root], metadata).rows[0].status, /同名/)
})

test('ffprobe reads a generated one-second PCM test signal via the allowed descriptor', (t) => {
  const root = directory(t)
  const buffer = Buffer.alloc(44 + 16000)
  buffer.write('RIFF')
  buffer.writeUInt32LE(buffer.length - 8, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(8000, 24)
  buffer.writeUInt32LE(16000, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(16000, 40)
  for (let i = 0; i < 8000; i++)
    buffer.writeInt16LE(Math.round(1000 * Math.sin((i * 2 * Math.PI * 440) / 8000)), 44 + i * 2)
  writeFileSync(join(root, '01. 测试 - 信号.wav'), buffer)
  const { rows } = checkSources([song], [root])
  assert.equal(rows[0].status, '已匹配')
  assert.equal(rows[0].codec, 'pcm_s16le')
  assert.equal(rows[0].sampleRate, 8000)
  assert.equal(rows[0].bitRate, 128000)
  assert.equal(rows[0].delta, 0)
  const csv = toCsv([{ ...rows[0], title: '=x,"测试"' }])
  assert.ok(csv.startsWith('\uFEFF'))
  assert.ok(csv.includes(`"'=x,""测试"""`))
  assert.ok(csv.includes('"8000","128","0"'))
  assert.ok(!csv.includes(root))
})
