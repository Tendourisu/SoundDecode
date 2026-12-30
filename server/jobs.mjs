import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdir, open, readFile, readdir, rename, rm, statfs, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { sendFlExport } from './fl-export.mjs'

const project = fileURLToPath(new URL('../', import.meta.url))
const python = join(project, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const script = join(project, 'engine/analyze.py')
const limit = 256 * 1024 * 1024
const audioTypes = new Map(
  Object.entries({
    '.wav': 'audio/wav',
    '.flac': 'audio/flac',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.opus': 'audio/ogg',
    '.aif': 'audio/aiff',
    '.aiff': 'audio/aiff',
    '.ape': 'audio/ape',
    '.webm': 'audio/webm',
    '.wma': 'audio/x-ms-wma',
  }),
)
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const outputName = /^(?:(?:score|double)\.mid|(?:vocals|drums|bass|piano|other)\.(?:mid|wav)|(?:bank|backing|arrangement|remix)\.wav)$/

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(value))
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim())
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return start <= end && start < size ? { start, end } : null
}

export async function sendFile(req, res, file, mime) {
  const info = await lstat(file)
  if (!info.isFile()) fail(404, '文件不存在。')
  const size = info.size
  const partial = req.headers.range !== undefined
  const range = partial ? byteRange(req.headers.range, size) : { start: 0, end: size - 1 }
  res.setHeader('Accept-Ranges', 'bytes')
  if (!range) {
    res.setHeader('Content-Range', 'bytes */' + size)
    return json(res, 416, { error: '音频范围超出文件。' })
  }
  const { start, end } = range
  if (partial) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  res.writeHead(partial ? 206 : 200, {
    'Content-Type': mime,
    'Content-Length': end - start + 1,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  if (req.method === 'HEAD') return res.end()
  await pipeline(createReadStream(file, { start, end }), res)
}

async function saveUpload(req, destination) {
  const file = await open(destination, 'wx')
  let size = 0
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length
      if (size > limit) fail(413, '音频文件不能超过 256 MiB。')
      await file.writeFile(chunk)
    }
    if (!size) fail(400, '音频文件为空。')
  } finally {
    await file.close()
  }
}

function runEngine(job, folder) {
  return new Promise((resolve, reject) => {
    const args = [script, '--input', join(folder, job.originalFile), '--out', folder]
    if (job.separate) args.push('--separate')
    const child = spawn(python, args, {
      cwd: project,
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUTF8: '1' },
    })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (text) => {
      stderr = (stderr + text).slice(-4096)
    })
    createInterface({ input: child.stdout }).on('line', (line) => {
      try {
        const event = JSON.parse(line)
        if (Number.isFinite(event.progress)) job.progress = Math.min(99, Math.max(0, event.progress))
        if (typeof event.stage === 'string') job.stage = event.stage
      } catch {
        /* Ignore third-party log lines. */
      }
    })
    child.once('error', () => reject(new Error('无法启动本地引擎，请按 docs/engine.md 安装 Python 环境。')))
    child.once('close', (code) => {
      if (code === 0) return resolve()
      const last = stderr.trim().split(/\r?\n/).at(-1) || ''
      reject(
        new Error(
          /^[\u3400-\u9fff]/.test(last)
            ? last.slice(0, 250)
            : '分析失败，请检查音频格式、FFmpeg 和本地模型。',
        ),
      )
    })
  })
}

// The outer server checks Host, Origin and the write header before calling here.
// Each job gets its own UUID directory. User strings never become filesystem paths.
export function createJobs({ root = join(project, '.data/jobs'), run = runEngine } = {}) {
  const jobs = new Map()
  const pending = []
  let ready
  let busy = false

  async function persist(job) {
    const folder = join(root, job.id)
    await writeFile(join(folder, 'job.tmp'), JSON.stringify(job))
    await rename(join(folder, 'job.tmp'), join(folder, 'job.json'))
  }

  async function load() {
    await mkdir(root, { recursive: true })
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !uuid.test(entry.name)) continue
      try {
        if (jobs.has(entry.name)) continue
        const job = JSON.parse(await readFile(join(root, entry.name, 'job.json'), 'utf8'))
        if (
          job.id !== entry.name ||
          !audioTypes.has(extname(job.originalFile)) ||
          job.originalFile !== 'original' + extname(job.originalFile)
        )
          continue
        if (['queued', 'running'].includes(job.status)) {
          Object.assign(job, { status: 'error', stage: '已中断', error: '上次分析被中断，请重新导入音频。' })
        }
        jobs.set(job.id, job)
      } catch {
        /* An incomplete directory must not block access to other jobs. */
      }
    }
  }

  async function drain() {
    if (busy) return
    busy = true
    try {
      while (pending.length) {
        const job = pending.shift()
        const folder = join(root, job.id)
        try {
          Object.assign(job, { status: 'running', stage: '启动分析' })
          await persist(job)
          await run(job, folder)
          const result = JSON.parse(await readFile(join(folder, 'result.json'), 'utf8'))
          result.originalFile = job.originalFile
          await writeFile(join(folder, 'result.json'), JSON.stringify(result))
          Object.assign(job, { status: 'done', progress: 100, stage: '分析完成' })
        } catch (error) {
          const message = error.code ? '无法写入或读取分析结果，请检查可用磁盘空间。' : error.message
          Object.assign(job, { status: 'error', stage: '分析失败', error: message })
        }
        try {
          await persist(job)
        } catch {
          Object.assign(job, { status: 'error', stage: '保存失败', error: '无法保存任务，请检查磁盘空间。' })
        }
      }
    } finally {
      busy = false
    }
  }

  async function submit(req, res, query) {
    const filename = query.get('filename') || ''
    const extension = extname(filename).toLowerCase()
    if (!audioTypes.has(extension)) fail(415, '请选择可直接解码的本地音频，如 WAV、FLAC、MP3 或 M4A。')
    const expected = Number(req.headers['content-length'] ?? limit)
    if (expected > limit) fail(413, '音频文件不能超过 256 MiB。')
    const disk = await statfs(root)
    if (disk.bavail * disk.bsize < expected + 32 * 1024 * 1024) {
      fail(507, '可用磁盘空间不足，请腾出空间后再上传。')
    }
    const field = (name) => query.get(name)?.trim().slice(0, 300)
    const job = {
      id: randomUUID(),
      title:
        field('title') ||
        filename.split(/[\\/]/).at(-1).slice(0, -extension.length).slice(0, 300) ||
        '本地录音',
      artist: field('artist') || '未知艺人',
      songId: field('songId') || undefined,
      originalFile: 'original' + extension,
      separate: query.get('separate') === '1',
      status: 'queued',
      progress: 0,
      stage: '等待分析',
      createdAt: new Date().toISOString(),
    }
    const folder = join(root, job.id)
    await mkdir(folder)
    try {
      await saveUpload(req, join(folder, job.originalFile))
      await persist(job)
    } catch (error) {
      await rm(folder, { recursive: true, force: true })
      throw error
    }
    jobs.set(job.id, job)
    pending.push(job)
    json(res, 202, job)
    void drain()
  }

  return async function handleJobs(req, res, url) {
    try {
      ready ??= load()
      await ready
      if (url.pathname === '/api/jobs') {
        if (req.method === 'POST') return await submit(req, res, url.searchParams)
        if (req.method !== 'GET') fail(405, '不支持此请求方式。')
        return json(
          res,
          200,
          [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        )
      }
      const match = /^\/api\/jobs\/([^/]+)\/(result|files\/([^/]+))$/.exec(url.pathname)
      // The priority batch writes independently of the upload queue.
      if (match && uuid.test(match[1]) && jobs.get(match[1])?.status !== 'done') {
        const file = join(root, match[1], 'job.json')
        const current = await readFile(file, 'utf8')
          .then(JSON.parse)
          .catch(() => null)
        if (
          current?.id === match[1] &&
          current.status === 'done' &&
          audioTypes.has(extname(current.originalFile)) &&
          current.originalFile === 'original' + extname(current.originalFile)
        )
          jobs.set(current.id, current)
      }
      const job = match && jobs.get(match[1])
      if (!job) fail(404, '任务不存在。')
      if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, '不支持此请求方式。')
      if (job.status !== 'done') fail(409, job.error || '任务尚未完成。')
      const folder = join(root, job.id)
      if (match[2] === 'result')
        return json(res, 200, JSON.parse(await readFile(join(folder, 'result.json'), 'utf8')))
      const name = match[3]
      if (job.separate && name === 'fl-studio.zip') return await sendFlExport(req, res, folder)
      if (job.separate && name === 'vocals.svp')
        return await sendFile(req, res, join(folder, name), 'application/octet-stream')
      if (job.separate && name === 'lyrics.lrc')
        return await sendFile(req, res, join(folder, name), 'text/plain; charset=utf-8')
      if (job.separate && ['teto.wav', 'teto-mix.mp3'].includes(name)) {
        const meta = JSON.parse(await readFile(join(folder, 'teto.json'), 'utf8'))
        if (meta.rendered !== true || meta.singer !== 'Kasane Teto') fail(404, '等待 Teto 渲染。')
        return await sendFile(req, res, join(folder, name), audioTypes.get(extname(name)))
      }
      if (name !== job.originalFile && !outputName.test(name)) fail(404, '文件不存在。')
      const extension = extname(name)
      await sendFile(req, res, join(folder, name), audioTypes.get(extension) || 'audio/midi')
    } catch (error) {
      if (res.headersSent || res.destroyed) return res.destroy()
      if (!req.complete) {
        req.resume()
        res.setHeader('Connection', 'close')
      }
      const status = error.status || (error.code === 'ENOENT' ? 404 : 500)
      json(res, status, {
        error: error.status ? error.message : status === 404 ? '文件不存在。' : '无法访问任务文件。',
      })
    }
  }
}

export const handleJobs = createJobs()
