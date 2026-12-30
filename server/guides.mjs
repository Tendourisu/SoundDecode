import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const defaultDir = fileURLToPath(new URL('../.data/guides', import.meta.url))
const textFields = ['focus', 'fact', 'insight', 'listen', 'tryIt']

function safeUrl(value) {
  if (typeof value !== 'string') return ''
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : ''
  } catch {
    return ''
  }
}

function cleanSources(items) {
  if (!Array.isArray(items)) return []
  const seen = new Set()
  const result = []
  for (const item of items) {
    const url = safeUrl(item?.url)
    const label = typeof item?.label === 'string' ? item.label.trim() : ''
    if (!url || !label || seen.has(url)) continue
    seen.add(url)
    result.push({ label, url })
  }
  return result
}

function cleanMoment(item) {
  if (!item || typeof item !== 'object') return null
  const time = Number(item.time)
  const label = typeof item.label === 'string' ? item.label.trim() : ''
  if (!Number.isFinite(time) || time < 0 || !label) return null
  const moment = { time: Math.round(time * 1000) / 1000, label }
  if (Number.isFinite(Number(item.bar)) && Number(item.bar) > 0) moment.bar = Math.round(Number(item.bar))
  if (typeof item.note === 'string' && item.note.trim()) moment.note = item.note.trim()
  if (Array.isArray(item.tracks)) {
    const tracks = item.tracks.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim())
    if (tracks.length) moment.tracks = tracks
  }
  if (typeof item.audioFile === 'string' && /^[a-z0-9_.-]+\.(?:wav|mp3|flac|m4a)$/i.test(item.audioFile)) {
    moment.audioFile = item.audioFile
  }
  return moment
}

function cleanMeasured(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out = {}
  if (Number.isFinite(Number(raw.bpm)) && Number(raw.bpm) > 0) out.bpm = Number(raw.bpm)
  if (typeof raw.key === 'string' && raw.key.trim()) out.key = raw.key.trim()
  if (Number.isFinite(Number(raw.keyConfidence))) out.keyConfidence = Number(raw.keyConfidence)
  if (Number.isFinite(Number(raw.beatConfidence))) out.beatConfidence = Number(raw.beatConfidence)
  if (Array.isArray(raw.chords)) {
    const chords = raw.chords.filter((c) => typeof c === 'string' && c.trim()).map((c) => c.trim())
    if (chords.length) out.chords = chords
  }
  for (const field of ['summary', 'arrangement', 'vocals']) {
    if (typeof raw[field] === 'string' && raw[field].trim()) out[field] = raw[field].trim()
  }
  if (Array.isArray(raw.moments)) {
    const moments = raw.moments.map(cleanMoment).filter(Boolean)
    if (moments.length) out.moments = moments
  }
  return Object.keys(out).length ? out : undefined
}

function normalizeEntries(parsed) {
  if (Array.isArray(parsed)) return parsed
  if (parsed && typeof parsed === 'object') {
    return Object.entries(parsed).map(([id, value]) =>
      value && typeof value === 'object' ? { id, ...value } : null,
    )
  }
  return []
}

function mergeGuide(existing, incoming) {
  const id = String(incoming?.id ?? '').trim()
  if (!id) return null
  const merged = existing ? { ...existing } : { id }
  for (const field of textFields) {
    if (typeof incoming[field] === 'string' && incoming[field].trim()) {
      merged[field] = incoming[field].trim()
    }
  }
  const sources = cleanSources([...(merged.sources ?? []), ...(incoming.sources ?? [])])
  if (sources.length) merged.sources = sources
  const measured = cleanMeasured(incoming.measured)
  if (measured) {
    merged.measured = existing?.measured ? { ...existing.measured, ...measured } : measured
  }
  return merged
}

function compareNames(a, b) {
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })
}

export async function loadGuides(dir = defaultDir) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
  const names = entries.filter((e) => e.isFile() && e.name.endsWith('.json')).map((e) => e.name)
  const parts = names.filter((n) => /^part-.*\.json$/i.test(n)).sort(compareNames)
  const measured = names.filter((n) => /^measured-.*\.json$/i.test(n)).sort(compareNames)
  const guides = {}
  for (const file of [...parts, ...measured]) {
    let parsed
    try {
      parsed = JSON.parse(await readFile(join(dir, file), 'utf8'))
    } catch {
      continue
    }
    for (const raw of normalizeEntries(parsed)) {
      if (!raw || typeof raw !== 'object') continue
      const id = String(raw.id ?? '').trim()
      if (!id) continue
      const next = mergeGuide(guides[id], raw)
      if (next) guides[id] = next
    }
  }
  return guides
}
