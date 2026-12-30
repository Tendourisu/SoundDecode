import type { Song } from './types'

// Keep this list in sync with server/jobs.mjs. The server revalidates each upload.
export const formats = '.wav,.flac,.mp3,.m4a,.aac,.ogg,.opus,.aif,.aiff,.ape,.webm,.wma'
const extensions = new Set(formats.split(','))

export function fileProblem(file: Pick<File, 'name' | 'size'>) {
  const dot = file.name.lastIndexOf('.')
  if (dot <= 0 || !extensions.has(file.name.slice(dot).toLowerCase())) return '请选择可直接播放的音频文件'
  if (!file.size) return '文件为空'
  if (file.size > 256 * 1024 * 1024) return '超过 256 MiB'
  return ''
}

export function stem(filename: string) {
  return filename.replace(/\.[^.]+$/, '').trim()
}

type Credit = Pick<Song, 'id' | 'title' | 'artist' | 'album'>
export const searchKey = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_\-–—/、,]+/gu, '')

// A release can contain two language editions with identical running times.
export function needsVersionCheck(song: Credit) {
  const title = searchKey(song.title)
  const album = searchKey(song.album ?? '')
  if (!title || !album.startsWith(title)) return false
  return /^[([【]?(?:korean|english|japanese|chinese|kor|eng|jp|jpn|cn|韓国語|英語|日本語|中国語|韩语|日语|英语|中文版)(?:ver\.?|version|版|[)\]】]|$)/iu.test(
    album.slice(title.length),
  )
}

/** Keep every candidate so the import dialog can ask about the exact recording. */
export function buildCandidates<T extends Credit>(songs: T[]) {
  const index = new Map<string, T[]>()
  function register(key: string, song: T) {
    if (!key) return
    const bucket = index.get(key) ?? []
    if (!bucket.some((s) => s.id === song.id)) bucket.push(song)
    index.set(key, bucket)
  }
  for (const song of songs) {
    const title = searchKey(song.title)
    const artist = searchKey(song.artist)
    if (!title) continue
    register(title, song)
    if (artist) {
      register(artist + title, song)
      register(title + artist, song)
    }
  }
  return (filename: string) => {
    const title = stem(filename)
    const key = searchKey(title)
    return index.get(key) ?? index.get(searchKey(title.replace(/^\d{1,3}[.、_-]\s*/u, ''))) ?? []
  }
}

export function uniqueRecording<T extends Credit>(candidates: T[]) {
  return candidates.length === 1 && !needsVersionCheck(candidates[0]) ? candidates[0] : undefined
}

export function buildMatcher<T extends Credit>(songs: T[]) {
  const candidates = buildCandidates(songs)
  return (filename: string) => uniqueRecording(candidates(filename))
}

export function uploadOrder<T extends { song?: Pick<Song, 'priority'> }>(items: T[]) {
  return [...items].sort((a, b) => (b.song?.priority ?? 0) - (a.song?.priority ?? 0))
}
