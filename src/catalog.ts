import type { Entry, Guide, Job, Library, Song } from './types'
import type { Classification } from './musicology'
import { classifySong } from './musicology.ts'
import { demo } from './demo.ts'

export function withGuideStyle(base: Classification, guide?: Guide): Classification {
  const item = guide?.classification
  if (!item || !guide?.sources[item.source] || !item.tags.length) return base
  const indirect = item.scope === '关联版本' || item.scope === '艺人'
  const retain = indirect && base.genre !== '待分类' && !item.tags.includes(base.genre)
  return {
    genre: retain ? base.genre : item.tags[0],
    confidence: retain ? base.confidence : item.scope === '单曲' ? '高' : indirect ? '低' : '中',
    evidence: [item.scope + '资料 · ' + item.evidence, ...base.evidence],
    tags: [...new Set([...item.tags, ...base.tags])],
  }
}
export function catalog(library: Library, jobs: Job[], overrides: Record<string, string>) {
  const names = new Map(library.playlists.filter((p) => p.kind !== 'liked').map((p) => [p.id, p.name]))
  const batch = library.study ?? []
  const guides = new Map(batch.map(({ guide }, i) => [guide.id, { guide, studyNumber: i + 1 }]))
  function enrich(song: Song, job?: Job): Entry {
    const folders = song.playlistIds.flatMap((id) => (names.has(id) ? [names.get(id)!] : []))
    const manual = overrides[song.id]
    const style = manual
      ? { genre: manual, tags: [manual], confidence: '高' as const, evidence: ['手动标记'] }
      : withGuideStyle(classifySong(song, folders), guides.get(song.id)?.guide)
    return { ...song, folders, style, job, ...guides.get(song.id) }
  }
  const completed = jobs.filter((j) => j.status === 'done')
  const history = new Map(
    completed
      .slice()
      .reverse()
      .map((j) => [j.songId, j]),
  )
  const liked = library.songs.map((s) => enrich(s, history.get(s.id)))
  const byId = new Map(liked.map((s) => [s.id, s]))
  // Keep the original sequence even when the user's favorites or scores change.
  const study = batch.map(({ song }) => {
    const existing = byId.get(song.id)
    if (existing) return existing
    const archived = enrich({ ...song, liked: false, playlistIds: [] }, history.get(song.id))
    byId.set(song.id, archived)
    return archived
  })
  const scores = completed.map((j) => {
    const ref = j.songId && byId.get(j.songId)
    if (ref) return { ...ref, job: j }
    return enrich(
      {
        id: 'local-' + j.id,
        title: j.title,
        artist: j.artist,
        liked: false,
        playlistIds: [],
        priority: 0,
        priorityReasons: [],
      },
      j,
    )
  })
  const local = scores.filter((s) => !s.liked && !s.guide)
  function inFolder(folder: Library['playlists'][number]) {
    if (!folder.trackIds) return liked.filter((s) => s.playlistIds.includes(folder.id))
    return folder.trackIds.flatMap((id, index) => {
      const entry = byId.get(id)
      return entry ? [{ ...entry, order: index + 1 }] : []
    })
  }
  return { liked, scores: [...scores, demo], local, all: [...local, ...liked], byId, inFolder, study }
}
export function exportRows(songs: Entry[]) {
  function field(value: string | number | undefined) {
    let text = String(value ?? '')
    if (/^[=+@\-\t\r]/.test(text)) text = "'" + text
    return '"' + text.replaceAll('"', '""') + '"'
  }
  const rows = [
    [
      '歌曲编号',
      '歌名',
      '艺人',
      '专辑',
      '曲风线索',
      '置信度',
      '线索依据',
      '所属歌单',
      '优先分',
      '优先依据',
      '个人播放次数',
      '原序号',
    ],
    ...songs.map((s) => [
      s.id,
      s.title,
      s.artist,
      s.album,
      s.style.genre,
      s.style.confidence,
      s.style.evidence.join(' / '),
      s.folders.join(' / '),
      s.priority,
      s.priorityReasons.join(' / '),
      s.playCount,
      s.order,
    ]),
  ]
  return '\uFEFF' + rows.map((row) => row.map(field).join(',')).join('\r\n')
}
