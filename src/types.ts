import type { Classification } from './musicology'
export type Track = {
  id: string
  name: string
  instrument: string
  notes: Note[]
  audioFile?: string
  midiFile?: string
}
export type Note = {
  time: number
  duration: number
  midi: number
  velocity: number
  sample?: [number, number, number, number]
  bend?: [number, number][]
}
export type ScoreFeatures = {
  beatConfidence?: number | null
  keyConfidence?: number | null
  lowEnergyRatio?: number | null
  highEnergyRatio?: number | null
  dynamicRangeDb?: number | null
  onsetRate?: number | null
  spectralCentroidHz?: number | null
  rmsDb?: number | null
  waveform?: number[]
}
export type Score = {
  duration: number
  bpm: number | null
  key: string | null
  tracks: Track[]
  chords: { time: number; duration: number; name: string }[]
  features?: ScoreFeatures
  originalFile?: string
  midiFile?: string
  warnings: string[]
  mode: 'demo' | 'quick' | 'separate'
}
export type GuideMoment = {
  time: number
  bar?: number
  label: string
  note?: string
  tracks?: string[]
  audioFile?: string
}
export type GuideMeasured = {
  bpm?: number | null
  key?: string | null
  keyConfidence?: number | null
  beatConfidence?: number | null
  chords?: string[]
  summary?: string
  arrangement?: string
  vocals?: string
  moments?: GuideMoment[]
}
export type SongGuide = {
  id: string
  focus?: string
  fact?: string
  insight?: string
  listen?: string
  tryIt?: string
  sources?: { label: string; url: string }[]
  measured?: GuideMeasured
}
export type Song = {
  id: string
  title: string
  artist: string
  album?: string
  duration?: number
  order?: number
  playlistIds: string[]
  liked: boolean
  coverUrl?: string
  priority: number
  priorityReasons: string[]
  playCount?: number
  lastPlayedAt?: string
  genres?: string[]
}
export type Guide = Required<Omit<SongGuide, 'measured'>> & {
  topic: string
  measured?: GuideMeasured
  classification?: {
    scope: '单曲' | '专辑' | '演唱' | '关联版本' | '艺人'
    tags: string[]
    evidence: string
    source: number
  }
}
export type Entry = Song & {
  style: Classification
  folders: string[]
  job?: Job
  guide?: Guide
  studyNumber?: number
}
export type Job = {
  id: string
  title: string
  artist: string
  songId?: string
  createdAt: string
  status: 'queued' | 'running' | 'done' | 'error'
  progress: number
  stage: string
  error?: string
}
export type Library = {
  account?: string
  updatedAt?: string
  syncedAt?: string
  stale?: boolean
  source: string
  playlists: {
    id: string
    name: string
    count: number
    kind: string
    coverUrl?: string
    trackIds?: string[]
  }[]
  warnings: string[]
  songs: Song[]
  study?: { song: Song; guide: Guide }[]
}
export const empty: Library = { source: '网易云音乐', songs: [], playlists: [], warnings: [] }
export const snapshot = typeof document !== 'undefined' && document.getElementById('library-snapshot')
const guidesSnapshot = typeof document !== 'undefined' && document.getElementById('guides-snapshot')
const jobsSnapshot = typeof document !== 'undefined' && document.getElementById('jobs-snapshot')
let parsedJobs: { jobs?: Job[]; scores?: Record<string, Score> } | undefined
function readJobsSnapshot() {
  if (!parsedJobs) {
    try {
      parsedJobs = jobsSnapshot ? JSON.parse(jobsSnapshot.textContent || '{}') : {}
    } catch {
      parsedJobs = {}
    }
  }
  return parsedJobs!
}
declare const __SD_PAGES__: boolean
export const pagesMode = typeof __SD_PAGES__ !== 'undefined' && __SD_PAGES__
export function fileUrl(id: string, name: string) {
  if (pagesMode) {
    const file = name === 'bank.wav' ? 'bank.flac' : name.replace(/\.wav$/, '.mp3')
    return './songs/' + encodeURIComponent(id) + '/' + encodeURIComponent(file)
  }
  return '/api/jobs/' + encodeURIComponent(id) + '/files/' + encodeURIComponent(name)
}
export function downloadUrl(id: string, name: string) {
  if (pagesMode && name === 'fl-studio.zip')
    return 'https://github.com/Tendourisu/SoundDecode/releases/download/studio-v3/SoundDecode-' + encodeURIComponent(id) + '.zip'
  return fileUrl(id, name)
}
function pageData(path: string) {
  if (['library', 'guides', 'jobs', 'sessions'].includes(path)) return './' + path + '.json'
  const session = /^sessions\/(\d+)$/.exec(path)
  if (session) return './songs/' + session[1].padStart(2, '0') + '/analysis.json'
  const score = /^jobs\/(\d{2})\/result$/.exec(path)
  if (score) return './songs/' + score[1] + '/result.json'
  throw new Error('该功能需要本机工作室。')
}
export function fmt(s = 0) {
  return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
}
export async function api<T>(path: string, body?: Blob | null): Promise<T> {
  if (pagesMode) {
    if (body !== undefined) throw new Error('在线版只提供已发布的工程。')
    const response = await fetch(pageData(path))
    if (!response.ok) throw new Error('曲目数据载入失败，请刷新页面重试。')
    return response.json()
  }
  if (snapshot) {
    if (path === 'library' && body === undefined) return JSON.parse(snapshot.textContent || '{}')
    if (path === 'guides' && body === undefined)
      return (guidesSnapshot ? JSON.parse(guidesSnapshot.textContent || '{}') : {}) as T
    if (path === 'jobs' && body === undefined) return (readJobsSnapshot().jobs ?? []) as T
    const resultMatch = /^jobs\/([^/]+)\/result$/.exec(path)
    if (resultMatch && body === undefined) {
      const score = readJobsSnapshot().scores?.[resultMatch[1]!]
      if (score) return score as T
      throw new Error('离线快照中未包含该任务的乐谱数据。')
    }
    throw new Error('请用项目中的 start.cmd 打开完整版，使用同步与本地分析。')
  }
  const r = await fetch(
    '/api/' + path,
    body === undefined ? {} : { method: 'POST', headers: { 'X-SoundDecode': '1' }, body },
  )
  const data = await r.json()
  if (!r.ok) throw new Error(data.error || '请求失败')
  return data
}
