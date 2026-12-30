import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createJobs } from './jobs.mjs'

function sine() {
  const sampleRate = 22050
  const samples = 2 * sampleRate
  const file = Buffer.alloc(44 + samples * 2)
  file.write('RIFF')
  file.writeUInt32LE(file.length - 8, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(1, 22)
  file.writeUInt32LE(sampleRate, 24)
  file.writeUInt32LE(2 * sampleRate, 28)
  file.writeUInt16LE(2, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(2 * samples, 40)
  for (let i = 0; i < samples; i++) {
    file.writeInt16LE(Math.round(6800 * Math.sin((2 * Math.PI * 440 * i) / sampleRate)), 44 + i * 2)
  }
  return file
}

async function fixture(t, run) {
  const root = await mkdtemp(join(tmpdir(), 'sounddecode-queue-'))
  let handler = createJobs({ root, run })
  const server = createServer((req, res) => handler(req, res, new URL(req.url, 'http://localhost')))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    await rm(root, { force: true, recursive: true, maxRetries: 3 })
  })
  const url = 'http://127.0.0.1:' + server.address().port + '/api/jobs'
  const list = () => fetch(url).then((res) => res.json())
  async function finished(id) {
    for (let i = 0; i < 300; i++) {
      const job = (await list()).find((task) => task.id === id)
      if (['error', 'done'].includes(job.status)) {
        // The terminal status must be durable for a fresh process too.
        const saved = await readFile(join(root, id, 'job.json'), 'utf8').then(JSON.parse)
        if (saved.status === job.status) return job
      }
      await delay(100)
    }
    assert.fail('Analysis job did not finish')
  }
  return {
    root,
    url,
    list,
    finished,
    restart: () => {
      handler = createJobs({ root, run })
    },
  }
}

test('upload rejects unsupported files, empty files and oversized requests', async (t) => {
  const { root, url } = await fixture(t)
  const upload = (filename, body) => fetch(url + '?filename=' + filename, { method: 'POST', body })
  assert.equal((await upload('test.ncm', 'unsupported')).status, 415)
  assert.equal((await upload('test.wav', '')).status, 400)
  const status = await new Promise((resolve, reject) => {
    const req = request(
      url + '?filename=huge.wav',
      { method: 'POST', headers: { 'Content-Length': 256 * 1024 * 1024 + 1 } },
      (res) => {
        res.resume()
        resolve(res.statusCode)
      },
    )
    req.on('error', reject)
    req.end()
  })
  assert.equal(status, 413)
  assert.deepEqual(await readdir(root), [])
})

test('serial queue recovers from errors, persists results and serves safe byte ranges', async (t) => {
  const data = sine()
  const gate = Promise.withResolvers()
  const starts = []
  const { url, list, finished, restart } = await fixture(t, async (job, folder) => {
    starts.push(job.title)
    if (job.title === 'first') {
      await gate.promise
      throw new Error('测试失败')
    }
    await writeFile(join(folder, 'result.json'), '{"duration":2}')
  })
  const submit = async (title) => {
    const params = new URLSearchParams({
      filename: '../目录/声音.WAV',
      songId: '111',
      artist: '测试',
      title,
      separate: '1',
    })
    const response = await fetch(url + '?' + params, { method: 'POST', body: data })
    assert.equal(response.status, 202)
    return response.json()
  }
  const first = await submit('first')
  const second = await submit('second')
  const base = url + '/' + second.id
  assert.equal((await fetch(base + '/result')).status, 409)
  assert.equal((await list()).find((j) => j.id === second.id).status, 'queued')
  assert.equal(second.separate, true)
  assert.equal(second.songId, '111')
  gate.resolve()
  assert.equal((await finished(first.id)).status, 'error')
  assert.equal((await finished(second.id)).status, 'done')
  assert.deepEqual(starts, ['first', 'second'])
  restart()
  const result = await fetch(base + '/result').then((r) => r.json())
  assert.equal(result.originalFile, 'original.wav')
  const file = base + '/files/' + result.originalFile
  const full = await fetch(file)
  assert.equal(full.headers.get('content-type'), 'audio/wav')
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), data)
  const partial = (range) => fetch(file, { headers: { range } })
  const range = await partial('bytes=2-10')
  assert.equal(range.status, 206)
  assert.equal(range.headers.get('content-range'), 'bytes 2-10/' + data.length)
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), data.subarray(2, 11))
  assert.deepEqual(Buffer.from(await (await partial('bytes=-5')).arrayBuffer()), data.subarray(-5))
  assert.equal((await partial('bytes=12345678-')).status, 416)
  assert.equal((await partial('bytes=3-1')).status, 416)
  assert.equal((await fetch(file, { method: 'HEAD' })).headers.get('content-length'), String(data.length))
  for (const denied of ['job.json', 'result.json', '..%2fjob.json', 'score.mid', 'original.wav%00']) {
    assert.equal((await fetch(base + '/files/' + denied)).status, 404)
  }
})

const installed = existsSync(new URL('../engine/models/nmp.onnx', import.meta.url))
test(
  'real worker transcribes a locally generated 440 Hz tone and serves the MIDI',
  { skip: !installed },
  async (t) => {
    const { url, finished } = await fixture(t)
    const job = await fetch(url + '?filename=440hz.wav', { method: 'POST', body: sine() }).then((r) =>
      r.json(),
    )
    const done = await finished(job.id)
    assert.equal(done.status, 'done', done.error)
    const base = url + '/' + job.id
    const result = await fetch(base + '/result').then((r) => r.json())
    assert.equal(result.originalFile, 'original.wav')
    assert.ok(result.tracks.some((line) => line.notes.some((n) => n.midi === 69)))
    const midi = await fetch(base + '/files/' + result.midiFile)
    assert.equal(midi.headers.get('content-type'), 'audio/midi')
    assert.equal(Buffer.from(await midi.arrayBuffer()).toString('ascii', 0, 4), 'MThd')
  },
)
