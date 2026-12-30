import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { writeMidi } from 'midi-file'
import { inspectFlExport, sendFlExport } from './fl-export.mjs'

const python = fileURLToPath(
  new URL(
    process.platform === 'win32' ? '../.venv/Scripts/python.exe' : '../.venv/bin/python',
    import.meta.url,
  ),
)
const installed = existsSync(python)

function midi(pitch) {
  const end = { type: 'endOfTrack', deltaTime: 0 }
  return Buffer.from(
    writeMidi({
      header: { format: 1, ticksPerBeat: 480 },
      tracks: [
        [{ type: 'setTempo', microsecondsPerBeat: 500000, deltaTime: 0 }, end],
        [
          { type: 'trackName', text: 'drums', deltaTime: 0 },
          { type: 'noteOn', channel: 9, noteNumber: pitch, velocity: 127, deltaTime: 120 },
          { type: 'noteOff', channel: 9, noteNumber: pitch, velocity: 0, deltaTime: 60 },
          end,
        ],
      ],
    }),
  )
}

async function fixture(t) {
  const folder = await mkdtemp(join(tmpdir(), 'sounddecode-fl-'))
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 3 }))
  const originalFile = 'original.wav'
  const job = { id: 'test', status: 'done', title: '試/音', artist: 'test', originalFile, separate: true }
  const tracks = ['drums', 'bass', 'other', 'vocals'].map((id) => ({ id, notes: [] }))
  tracks[0].notes.push({ midi: 36, velocity: 1, time: 0.125, duration: 0.0625 })
  const result = { mode: 'separate', bpm: null, duration: 0.25, originalFile, tracks }
  await writeFile(join(folder, 'job.json'), JSON.stringify(job))
  await writeFile(join(folder, 'result.json'), JSON.stringify(result))
  await writeFile(join(folder, 'score.mid'), midi(36))
  await writeFile(join(folder, 'drums.mid'), midi(36))
  const audio = Buffer.alloc(44 + 44100)
  audio.write('RIFF')
  audio.writeUInt32LE(audio.length - 8, 4)
  audio.write('WAVEfmt ', 8)
  audio.writeUInt32LE(16, 16)
  audio.writeUInt16LE(1, 20)
  audio.writeUInt16LE(2, 22)
  audio.writeUInt32LE(44100, 24)
  audio.writeUInt32LE(44100 * 4, 28)
  audio.writeUInt16LE(4, 32)
  audio.writeUInt16LE(16, 34)
  audio.write('data', 36)
  audio.writeUInt32LE(audio.length - 44, 40)
  for (const name of ['original', ...tracks.map((t) => t.id)])
    await writeFile(join(folder, name + '.wav'), audio)
  const server = createServer(async (req, res) => {
    try {
      await sendFlExport(req, res, folder)
    } catch (error) {
      if (res.headersSent) res.destroy()
      else res.writeHead(error.status || 500).end()
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  return { folder, url: 'http://127.0.0.1:' + server.address().port }
}

test(
  'FL Studio ZIP aligns reference and stems, preserves empty parts and includes optional files',
  { skip: !installed },
  async (t) => {
    const { folder, url } = await fixture(t)
    const info = await inspectFlExport(folder)
    assert.equal(info.frames, 11025)
    assert.equal(info.fallbackTempo, true)
    assert.equal(info.files.includes('teto.wav'), false)
    await writeFile(join(folder, 'vocals.svp'), '{}')
    await writeFile(join(folder, 'teto.json'), '{"rendered":false}')
    await writeFile(join(folder, 'teto.wav'), 'stale render')
    const head = await fetch(url, { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(head.headers.get('content-type'), 'application/zip')
    assert.match(head.headers.get('content-disposition'), /%E8%A9%A6_%E9%9F%B3/)
    const response = await fetch(url)
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.equal(bytes.length, Number(head.headers.get('content-length')))
    assert.equal(bytes.length, Number(response.headers.get('content-length')))
    execFileSync(
      python,
      [
        '-c',
        `
import io, json, sys, zipfile
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
    assert z.testzip() is None
    assert z.read("reference.wav") == z.read("original.wav") == z.read("other.wav")
    assert z.read("vocals.svp") == b'{}'
    assert 'vocals.mid' not in z.namelist() and 'teto.wav' not in z.namelist()
    assert json.loads(z.read("manifest.json"))["tracks"][0]["channel"] == 10
`,
      ],
      { input: bytes, windowsHide: true },
    )
  },
)

test(
  'FL Studio export rejects mismatched MIDI, truncated PCM, and unsafe original names before streaming',
  { skip: !installed },
  async (t) => {
    const { folder, url } = await fixture(t)
    await writeFile(join(folder, 'drums.mid'), midi(38))
    assert.equal((await fetch(url)).status, 409)
    await writeFile(join(folder, 'drums.mid'), midi(36))
    await truncate(join(folder, 'bass.wav'), 100)
    assert.equal((await fetch(url, { method: 'HEAD' })).status, 409)
    await writeFile(
      join(folder, 'job.json'),
      JSON.stringify({ status: 'done', separate: true, originalFile: '../original.wav' }),
    )
    await assert.rejects(inspectFlExport(folder), /原曲文件名不匹配/)
  },
)
