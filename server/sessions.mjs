import { readFile, readdir, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { sendFile } from './jobs.mjs'
import notesA from './liner-a.mjs'
import notesB from './liner-b.mjs'
import notesC from './liner-c.mjs'

export const essays = { ...notesA, ...notesB, ...notesC }
const read = async (file) => JSON.parse(await readFile(file, 'utf8'))
const uid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const exists = async (file) =>
  lstat(file)
    .then((s) => s.isFile() && s.size > 0)
    .catch(() => false)

export async function listSessions(root = '.data') {
  const jobsRoot = join(root, 'jobs')
  const entries = await readdir(jobsRoot, { withFileTypes: true }).catch(() => [])
  const completed = new Map()
  const files = await Promise.all(
    entries
      .filter((e) => e.isDirectory() && uid.test(e.name))
      .map(async (e) => {
        const path = join(jobsRoot, e.name)
        const job = await read(join(path, 'job.json')).catch(() => null)
        if (job?.id !== e.name || !job.separate || !job.songId || job.status !== 'done') return
        const teto = await read(join(path, 'teto.json')).catch(() => null)
        const voice =
          teto?.singer === 'Kasane Teto' && (await exists(join(path, 'vocals.svp')))
            ? {
                notes: teto.notes,
                recognized: teto.recognized,
                ties: teto.ties,
                vowels: teto.vowels,
                rendered: !!teto.rendered && (await exists(join(path, 'teto.wav'))),
                mix: !!teto.rendered && (await exists(join(path, 'teto-mix.mp3'))),
              }
            : null
        return { job, voice }
      }),
  )
  for (const entry of files) {
    if (!entry) continue
    const key = String(entry.job.songId),
      prev = completed.get(key)
    if (
      !prev ||
      (!prev.voice && entry.voice) ||
      (!!prev.voice === !!entry.voice && entry.job.createdAt > prev.job.createdAt)
    )
      completed.set(key, entry)
  }
  const list = await read(join(root, 'listening', 'index.json'))
  const audit = await read(join(root, 'listening', 'vocal-audit.json')).catch(() => [])
  const status = new Map(audit.map((x) => [x.jobId, x.status]))
  return list.slice(0, 10).map(({ number, songId, title, artist, duration, source }) => {
    const match = completed.get(String(songId))
    return {
      number,
      songId,
      title,
      artist,
      duration,
      extension: source.endsWith('.mp3') ? 'mp3' : 'm4a',
      style: essays[number]?.[0],
      jobId: match?.job.id,
      teto: match?.voice,
      vocalStatus: status.get(match?.job.id),
    }
  })
}

export async function sessionRoute(req, res, url, json, root = '.data') {
  if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, { error: '只支持读取' })
  if (url.pathname === '/api/sessions') return json(res, 200, await listSessions(root))
  const found = /^\/api\/sessions\/([1-9]\d?)(\/original)?$/.exec(url.pathname)
  if (!found) return json(res, 404, { error: '找不到曲目' })
  const n = Number(found[1])
  if (n > 10) return json(res, 404, { error: '曲目不在优先歌单中' })
  const measurement = await read(join(root, 'listening', String(n).padStart(2, '0') + '.json'))
  if (measurement.number !== n) return json(res, 404, { error: '序号不匹配' })
  if (found[2]) {
    const name = measurement.source
    if (!/^\d{2}\. [^\/\\:]+?\.(mp3|m4a)$/i.test(name) || !name.startsWith(String(n).padStart(2, '0') + '. '))
      return json(res, 404, { error: '音频文件名不匹配' })
    return sendFile(req, res, join(root, 'sources', name), name.endsWith('.mp3') ? 'audio/mpeg' : 'audio/mp4')
  }
  return json(res, 200, { ...measurement, essay: essays[n] })
}
