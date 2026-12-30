import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { loadGuides } from './guides.mjs'
import { runBatch } from './batch-analyze.mjs'
import { createJobs } from './jobs.mjs'

test('loadGuides merges part-*.json and measured-*.json patches and strips unsafe URLs', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sounddecode-guides-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(
    join(dir, 'part-1.json'),
    JSON.stringify([
      {
        id: '101',
        focus: '基础听点',
        fact: '背景资料',
        insight: '拆解内容',
        listen: '听辨提示',
        tryIt: '练习步骤',
        sources: [
          { label: '官方', url: 'https://example.com/ok' },
          { label: '危险', url: 'javascript:alert(1)' },
        ],
      },
    ]),
  )
  await writeFile(
    join(dir, 'measured-1.json'),
    JSON.stringify({
      101: {
        measured: {
          bpm: 132.4,
          key: 'F# minor',
          chords: ['F#m', 'D', 'A', 'E'],
          summary: '实测摘要',
          moments: [{ time: 14.5, bar: 9, label: '副歌进入', tracks: ['drums', 'bass'] }],
        },
      },
    }),
  )
  const guides = await loadGuides(dir)
  assert.equal(Object.keys(guides).length, 1)
  assert.equal(guides['101'].focus, '基础听点')
  assert.deepEqual(guides['101'].sources, [{ label: '官方', url: 'https://example.com/ok' }])
  assert.equal(guides['101'].measured.bpm, 132.4)
  assert.equal(guides['101'].measured.moments[0].bar, 9)
})

test('runBatch supports manifest matching, dry-run, failure isolation, resume, and jobs.mjs compatibility', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'sounddecode-batch-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const sourcesDir = join(root, 'sources')
  const jobsRoot = join(root, 'jobs')
  await writeFile(join(root, 'placeholder'), '')
  await rm(join(root, 'placeholder'))
  const { mkdir } = await import('node:fs/promises')
  await mkdir(sourcesDir, { recursive: true })
  await mkdir(jobsRoot, { recursive: true })

  const songs = [
    { id: '1', title: 'Alpha', artist: 'A', duration: 10 },
    { id: '2', title: 'ギジコイ', artist: 'B', album: 'ギジコイ(Korean ver.)', duration: 10 },
    { id: '3', title: 'Gamma', artist: 'C', duration: 10 },
    { id: '4', title: 'Missing', artist: 'D', duration: 10 },
  ]
  await writeFile(join(sourcesDir, '01. Alpha.wav'), Buffer.from('RIFF0000WAVE'))
  await writeFile(join(sourcesDir, '02. ギジコイ.wav'), Buffer.from('RIFF0000WAVE'))
  await writeFile(join(sourcesDir, '03. Gamma.wav'), Buffer.from('RIFF0000WAVE'))
  await writeFile(
    join(sourcesDir, 'outer-manifest.json'),
    JSON.stringify([{ id: '2', filename: '02. ギジコイ.wav', status: 'ok' }]),
  )

  const inspect = () => ({ codec: 'pcm_s16le', sampleRate: 44100, bitRate: 1411200, duration: 10.1 })

  // 1. Dry run
  const plan = await runBatch({
    songs,
    directories: [sourcesDir],
    jobsRoot,
    dryRun: true,
    inspect,
    log: () => {},
  })
  assert.equal(plan.counts.planned, 3)
  assert.equal(plan.counts.missing, 1)

  // 2. Real run with one simulated failure (song 3) and 2 successes (songs 1 & 2)
  let failGamma = true
  const ran = []
  const runner = async ({ out, input, demucsThreads, bpThreads, onProgress }) => {
    ran.push({ out, input, demucsThreads, bpThreads })
    const job = JSON.parse(await readFile(join(out, 'job.json'), 'utf8'))
    onProgress({ progress: 50, stage: '分离四个声部' })
    if (job.songId === '3' && failGamma) throw new Error('模拟单首失败')
    await writeFile(
      join(out, 'result.json'),
      JSON.stringify({
        duration: 10.1,
        bpm: 128,
        key: 'C major',
        tracks: [{ id: 'vocals', name: '人声', instrument: 'vocals', notes: [] }],
        chords: [{ time: 0, duration: 2, name: 'C' }],
        midiFile: 'score.mid',
        warnings: [],
        mode: 'separate',
      }),
    )
  }

  const first = await runBatch({
    songs,
    directories: [sourcesDir],
    jobsRoot,
    concurrency: 2,
    demucsThreads: 4,
    bpThreads: 2,
    inspect,
    runner,
    log: () => {},
  })
  assert.equal(first.counts.succeeded, 2)
  assert.equal(first.counts.failed, 1)
  assert.equal(first.counts.missing, 1)
  assert.ok(ran.every((r) => r.demucsThreads === 4 && r.bpThreads === 2))

  // 3. Resume: skips songs 1 & 2, retries song 3 and succeeds
  failGamma = false
  const second = await runBatch({
    songs,
    directories: [sourcesDir],
    jobsRoot,
    concurrency: 2,
    inspect,
    runner,
    log: () => {},
  })
  assert.equal(second.counts.skippedDone, 2)
  assert.equal(second.counts.succeeded, 1)
  assert.equal(second.counts.failed, 0)

  // 4. Verify server/jobs.mjs seamlessly loads all completed jobs written by runBatch
  const handler = createJobs({ root: jobsRoot })
  const server = createServer((req, res) => handler(req, res, new URL(req.url, 'http://localhost')))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port + '/api/jobs'
  const listed = await fetch(base).then((r) => r.json())
  const doneJobs = listed.filter((j) => j.status === 'done')
  assert.equal(doneJobs.length, 3)
  const result = await fetch(base + '/' + doneJobs[0].id + '/result').then((r) => r.json())
  assert.equal(result.originalFile, 'original.wav')
  assert.equal(result.bpm, 128)
})
