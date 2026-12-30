// Usage: node --experimental-strip-types server/batch-analyze.mjs [options]
// Example:
//   node --experimental-strip-types server/batch-analyze.mjs --dir .data/sources --concurrency 4 --demucs-threads 4
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, lstatSync, openSync } from 'node:fs'
import { copyFile, link, mkdir, readdir, readFile, rename, rm, statfs, writeFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { buildMatcher, formats, stem } from '../src/importFiles.ts'

const project = fileURLToPath(new URL('../', import.meta.url))
const defaultPython = join(project, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const defaultScript = join(project, 'engine/analyze.py')
const defaultSongs = join(project, '.data/priority-89.json')
const defaultSources = join(project, '.data/sources')
const defaultJobsRoot = join(project, '.data/jobs')

const ordinary = new Set(formats.split(','))
const allowed = 'wav,mp3,flac,aac,ogg,ape,aiff,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,asf'
const lossless = /^(?:flac|alac|ape|pcm_.+|wmalossless)$/
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const positive = (v) => (Number.isFinite(+v) && +v > 0 ? +v : undefined)

export function probeAudio(file) {
  if (!ordinary.has(extname(file).toLowerCase())) throw new Error('不支持此文件格式')
  const fd = openSync(file, 'r')
  try {
    const run = spawnSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'fd',
        '-format_whitelist',
        allowed,
        '-i',
        'fd:',
        '-select_streams',
        'a:0',
        '-of',
        'json',
        '-show_entries',
        'stream=codec_name,sample_rate,bit_rate,duration:format=duration,bit_rate',
      ],
      { stdio: [fd, 'pipe', 'pipe'], encoding: 'utf8', timeout: 15000, windowsHide: true },
    )
    if (run.status !== 0) throw new Error('无法探测音频')
    const { streams, format } = JSON.parse(run.stdout)
    const audio = streams?.[0]
    if (!audio?.codec_name) throw new Error('未发现音频轨道')
    return {
      codec: audio.codec_name,
      sampleRate: positive(audio.sample_rate),
      bitRate: positive(audio.bit_rate) ?? positive(format?.bit_rate),
      duration: positive(audio.duration) ?? positive(format?.duration),
    }
  } finally {
    closeSync(fd)
  }
}

async function walkFiles(dir, visited = new Set(), out = []) {
  const root = resolve(dir)
  if (visited.has(root)) return out
  visited.add(root)
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return out
    throw error
  }
  for (const item of entries) {
    if (item.isSymbolicLink()) continue
    const path = join(root, item.name)
    if (item.isDirectory()) await walkFiles(path, visited, out)
    else if (item.isFile()) {
      const extension = extname(item.name).toLowerCase()
      if (ordinary.has(extension)) out.push({ name: item.name, path, extension })
    }
  }
  return out
}

export async function findDoneSongIds(jobsRoot = defaultJobsRoot) {
  const done = new Map()
  let entries
  try {
    entries = await readdir(jobsRoot, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return done
    throw error
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !uuid.test(entry.name)) continue
    try {
      const folder = join(jobsRoot, entry.name)
      const job = JSON.parse(await readFile(join(folder, 'job.json'), 'utf8'))
      if (job.id !== entry.name || job.status !== 'done' || !job.songId) continue
      // Verify result.json exists and is valid JSON before treating as done.
      JSON.parse(await readFile(join(folder, 'result.json'), 'utf8'))
      const prev = done.get(String(job.songId))
      if (!prev || String(job.createdAt).localeCompare(String(prev.createdAt)) > 0) {
        done.set(String(job.songId), job)
      }
    } catch {
      /* Ignore incomplete or corrupted job directories. */
    }
  }
  return done
}

async function readManifestMap(root) {
  const map = new Map()
  try {
    const raw = JSON.parse(await readFile(join(root, 'outer-manifest.json'), 'utf8'))
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : []
    for (const item of list) {
      if (item?.status === 'ok' && item?.filename && item?.id) {
        map.set(String(item.filename).toLowerCase(), String(item.id))
      }
    }
  } catch {
    /* Manifest is optional. */
  }
  return map
}

export async function matchSources(
  songs,
  directories,
  { inspect = probeAudio, skipProbe = false, allowDurationMismatch = false } = {},
) {
  const match = buildMatcher(songs)
  const byId = new Map(songs.map((s) => [String(s.id), s]))
  const groups = new Map(songs.map((s) => [String(s.id), []]))
  const visited = new Set()
  for (const directory of directories) {
    const root = resolve(directory)
    try {
      if (!lstatSync(root).isDirectory()) continue
    } catch {
      continue
    }
    const manifestMap = await readManifestMap(root)
    const items = await walkFiles(root, visited)
    for (const item of items) {
      const manifestId = manifestMap.get(item.name.toLowerCase())
      const song = (manifestId && byId.get(manifestId)) || match(item.name) || byId.get(stem(item.name))
      if (!song) continue
      if (skipProbe) {
        groups.get(String(song.id)).push({ ...item, codec: item.extension.slice(1) })
        continue
      }
      try {
        const info = inspect(item.path)
        const delta =
          positive(song.duration) && positive(info.duration) ? info.duration - song.duration : undefined
        const issue = !positive(info.duration)
          ? '时长未知'
          : !allowDurationMismatch && delta !== undefined && Math.abs(delta) > 2
            ? '时长不符'
            : undefined
        groups.get(String(song.id)).push({ ...item, ...info, delta, issue })
      } catch {
        groups.get(String(song.id)).push({ ...item, issue: '无法读取音频信息' })
      }
    }
  }
  return songs.map((song) => {
    const candidates = groups.get(String(song.id)) ?? []
    const valid = candidates.filter((c) => !c.issue)
    const preferred = valid.some((c) => lossless.test(c.codec || ''))
      ? valid.filter((c) => lossless.test(c.codec || ''))
      : valid
    if (preferred.length === 1) return { song, status: 'matched', file: preferred[0] }
    if (preferred.length > 1) {
      // Deterministic tie-breaker: prefer higher bitrate, then sample rate, else mark ambiguous.
      const sorted = [...preferred].sort(
        (a, b) => (b.bitRate || 0) - (a.bitRate || 0) || (b.sampleRate || 0) - (a.sampleRate || 0),
      )
      return { song, status: 'matched', file: sorted[0], note: `多候选(${preferred.length})已选最优` }
    }
    if (candidates.length) {
      return { song, status: 'issue', issue: candidates[0].issue, delta: candidates[0].delta }
    }
    return { song, status: 'missing' }
  })
}

async function persistJob(folder, job) {
  await writeFile(join(folder, 'job.tmp'), JSON.stringify(job))
  await rename(join(folder, 'job.tmp'), join(folder, 'job.json'))
}

async function linkOrCopy(src, dest) {
  try {
    await link(src, dest)
    return 'hardlink'
  } catch {
    await copyFile(src, dest)
    return 'copy'
  }
}

function runPythonAnalyze({
  python,
  script,
  input,
  out,
  separate,
  demucsThreads,
  bpThreads,
  onProgress,
}) {
  return new Promise((resolveRun, rejectRun) => {
    const args = [script, '--input', input, '--out', out]
    if (separate) args.push('--separate')
    const env = {
      ...process.env,
      PYTHONUTF8: '1',
      SOUNDDECODE_DEMUCS_THREADS: String(demucsThreads),
      SOUNDDECODE_BP_THREADS: String(bpThreads),
    }
    const child = spawn(python, args, {
      cwd: project,
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (text) => {
      stderr = (stderr + text).slice(-4096)
    })
    createInterface({ input: child.stdout }).on('line', (line) => {
      try {
        const event = JSON.parse(line)
        onProgress?.(event)
      } catch {
        /* Ignore non-JSON log lines. */
      }
    })
    child.once('error', (err) => rejectRun(new Error('无法启动 Python 分析引擎: ' + err.message)))
    child.once('close', (code) => {
      if (code === 0) return resolveRun()
      const last = stderr.trim().split(/\r?\n/).at(-1) || ''
      rejectRun(new Error(last ? last.slice(0, 300) : `分析进程异常退出 (code ${code})`))
    })
  })
}

export async function runBatch({
  songs,
  directories = [defaultSources],
  jobsRoot = defaultJobsRoot,
  ids = null,
  concurrency = 4,
  demucsThreads = 4,
  bpThreads = 3,
  separate = true,
  dryRun = false,
  skipProbe = false,
  allowDurationMismatch = false,
  python = defaultPython,
  script = defaultScript,
  inspect = probeAudio,
  runner = runPythonAnalyze,
  log = console.log,
} = {}) {
  const startedAt = new Date().toISOString()
  const t0 = Date.now()
  const filterSet = ids?.length ? new Set(ids.map(String)) : null
  const targetSongs = filterSet ? songs.filter((s) => filterSet.has(String(s.id))) : songs
  const doneMap = await findDoneSongIds(jobsRoot)
  const matched = await matchSources(targetSongs, directories, {
    inspect,
    skipProbe,
    allowDurationMismatch,
  })

  const results = []
  const queue = []

  for (const entry of matched) {
    const id = String(entry.song.id)
    if (doneMap.has(id)) {
      results.push({
        songId: id,
        title: entry.song.title,
        artist: entry.song.artist,
        status: 'skipped_done',
        jobId: doneMap.get(id).id,
      })
      continue
    }
    if (entry.status !== 'matched') {
      results.push({
        songId: id,
        title: entry.song.title,
        artist: entry.song.artist,
        status: entry.status,
        issue: entry.issue,
        delta: entry.delta,
      })
      continue
    }
    queue.push(entry)
  }

  log(
    `[batch] 目标=${targetSongs.length} 已完成跳过=${results.filter((r) => r.status === 'skipped_done').length} 待扒谱=${queue.length} 缺失/异常=${results.filter((r) => r.status !== 'skipped_done').length} | separate=${separate} concurrency=${concurrency} demucsThreads=${demucsThreads} bpThreads=${bpThreads}${dryRun ? ' (DRY-RUN)' : ''}`,
  )

  if (dryRun) {
    for (const item of queue) {
      results.push({
        songId: String(item.song.id),
        title: item.song.title,
        artist: item.song.artist,
        status: 'planned',
        file: item.file.path,
        codec: item.file.codec,
        duration: item.file.duration,
      })
    }
  } else if (queue.length) {
    await mkdir(jobsRoot, { recursive: true })
    let cursor = 0
    let finished = 0
    const workerCount = Math.max(1, Math.min(concurrency, queue.length))

    async function worker(workerIndex) {
      while (cursor < queue.length) {
        const idx = cursor++
        const { song, file } = queue[idx]
        const songId = String(song.id)
        const startMs = Date.now()
        const jobId = randomUUID()
        const folder = join(jobsRoot, jobId)
        const originalFile = 'original' + file.extension
        const job = {
          id: jobId,
          title: String(song.title || stem(file.name)).slice(0, 300),
          artist: String(song.artist || '未知艺人').slice(0, 300),
          songId,
          originalFile,
          separate,
          status: 'running',
          progress: 0,
          stage: '启动分析',
          createdAt: new Date().toISOString(),
        }
        try {
          const estBytes = separate ? Math.ceil((file.duration || song.duration || 240) * 44100 * 16) : 0
          const disk = await statfs(jobsRoot)
          if (disk.bavail * disk.bsize < estBytes + 64 * 1024 * 1024) {
            throw new Error('可用磁盘空间不足，跳过该歌曲。')
          }
          await mkdir(folder, { recursive: true })
          const linkMode = await linkOrCopy(file.path, join(folder, originalFile))
          await persistJob(folder, job)
          log(`[W${workerIndex + 1}] (${idx + 1}/${queue.length}) 开始: ${song.title} [${songId}] (${linkMode})`)

          let lastLoggedProgress = -10
          let lastStage = ''
          await runner({
            python,
            script,
            input: join(folder, originalFile),
            out: folder,
            separate,
            demucsThreads,
            bpThreads,
            onProgress: (event) => {
              if (Number.isFinite(event.progress)) {
                job.progress = Math.min(99, Math.max(0, event.progress))
              }
              if (typeof event.stage === 'string') job.stage = event.stage
              if (job.stage !== lastStage || job.progress - lastLoggedProgress >= 20) {
                lastStage = job.stage
                lastLoggedProgress = job.progress
                log(`[W${workerIndex + 1}] ${song.title}: ${job.progress}% ${job.stage}`)
              }
            },
          })

          const resultPath = join(folder, 'result.json')
          const result = JSON.parse(await readFile(resultPath, 'utf8'))
          result.originalFile = originalFile
          await writeFile(join(folder, 'result.tmp'), JSON.stringify(result))
          await rename(join(folder, 'result.tmp'), resultPath)

          Object.assign(job, { status: 'done', progress: 100, stage: '分析完成' })
          await persistJob(folder, job)
          const sec = Math.round((Date.now() - startMs) / 100) / 10
          finished++
          log(
            `[W${workerIndex + 1}] 完成 (${finished}/${queue.length}): ${song.title} | ${sec}s | BPM=${result.bpm ?? '-'} Key=${result.key ?? '-'} Chords=${result.chords?.length ?? 0}`,
          )
          results.push({
            songId,
            title: song.title,
            artist: song.artist,
            status: 'done',
            jobId,
            elapsedSec: sec,
            bpm: result.bpm ?? null,
            key: result.key ?? null,
            chords: result.chords?.length ?? 0,
            tracks: result.tracks?.map((t) => ({ id: t.id, notes: t.notes.length })),
          })
        } catch (error) {
          const sec = Math.round((Date.now() - startMs) / 100) / 10
          const message = error instanceof Error ? error.message : String(error)
          Object.assign(job, { status: 'error', stage: '分析失败', error: message })
          try {
            await persistJob(folder, job)
          } catch {
            await rm(folder, { recursive: true, force: true }).catch(() => {})
          }
          finished++
          log(`[W${workerIndex + 1}] 失败 (${finished}/${queue.length}): ${song.title} [${songId}] -> ${message}`)
          results.push({
            songId,
            title: song.title,
            artist: song.artist,
            status: 'error',
            jobId,
            elapsedSec: sec,
            error: message,
          })
        }
      }
    }

    await Promise.all(Array.from({ length: workerCount }, (_, i) => worker(i)))
  }

  const finishedAt = new Date().toISOString()
  const counts = {
    total: targetSongs.length,
    skippedDone: results.filter((r) => r.status === 'skipped_done').length,
    planned: results.filter((r) => r.status === 'planned').length,
    succeeded: results.filter((r) => r.status === 'done').length,
    failed: results.filter((r) => r.status === 'error').length,
    missing: results.filter((r) => r.status === 'missing').length,
    issue: results.filter((r) => r.status === 'issue').length,
  }
  return {
    startedAt,
    finishedAt,
    elapsedSec: Math.round((Date.now() - t0) / 100) / 10,
    dryRun,
    separate,
    concurrency,
    demucsThreads,
    bpThreads,
    counts,
    items: results,
  }
}

function parseArgs(argv) {
  const opts = {
    directories: [],
    songsPath: defaultSongs,
    jobsRoot: defaultJobsRoot,
    ids: null,
    concurrency: 4,
    demucsThreads: 4,
    bpThreads: 3,
    separate: true,
    dryRun: false,
    skipProbe: false,
    allowDurationMismatch: false,
    summaryPath: '',
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dir' && argv[i + 1]) opts.directories.push(argv[++i])
    else if (arg === '--songs' && argv[i + 1]) opts.songsPath = resolve(argv[++i])
    else if (arg === '--jobs-root' && argv[i + 1]) opts.jobsRoot = resolve(argv[++i])
    else if (arg === '--ids' && argv[i + 1]) {
      opts.ids = argv[++i]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    } else if (arg === '--concurrency' && argv[i + 1]) opts.concurrency = Math.max(1, Number(argv[++i]) || 4)
    else if (arg === '--demucs-threads' && argv[i + 1])
      opts.demucsThreads = Math.max(1, Number(argv[++i]) || 4)
    else if (arg === '--bp-threads' && argv[i + 1]) opts.bpThreads = Math.max(1, Number(argv[++i]) || 3)
    else if (arg === '--summary' && argv[i + 1]) opts.summaryPath = resolve(argv[++i])
    else if (arg === '--quick') opts.separate = false
    else if (arg === '--separate') opts.separate = true
    else if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--skip-probe') opts.skipProbe = true
    else if (arg === '--allow-duration-mismatch') opts.allowDurationMismatch = true
    else if (!arg.startsWith('--')) opts.directories.push(arg)
  }
  if (!opts.directories.length) opts.directories.push(defaultSources)
  return opts
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2))
  const songs = JSON.parse(await readFile(opts.songsPath, 'utf8'))
  const summary = await runBatch({
    songs,
    directories: opts.directories,
    jobsRoot: opts.jobsRoot,
    ids: opts.ids,
    concurrency: opts.concurrency,
    demucsThreads: opts.demucsThreads,
    bpThreads: opts.bpThreads,
    separate: opts.separate,
    dryRun: opts.dryRun,
    skipProbe: opts.skipProbe,
    allowDurationMismatch: opts.allowDurationMismatch,
  })
  const serialized = JSON.stringify(summary, null, 2)
  if (opts.summaryPath) await writeFile(opts.summaryPath, serialized, 'utf8')
  console.log(serialized)
  if (summary.counts.failed > 0) process.exitCode = 1
}
