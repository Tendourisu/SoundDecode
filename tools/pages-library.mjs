import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { essays } from '../server/sessions.mjs'

// Only use the released sessions. Never copy the desktop account, playlists,
// listening history, local job IDs, paths, or unpublished guide files.
export async function writeLibrary(root, sessions) {
  if (
    sessions.length !== 10 ||
    sessions.some((s, i) => s.number !== i + 1 || s.jobId !== String(i + 1).padStart(2, '0'))
  ) {
    throw new Error('曲库需要按顺序提供前十首的公开编号。')
  }
  const playlistId = '10'
  const songs = sessions.map(({ number, songId, title, artist, duration, style }) => ({
    id: String(songId),
    title,
    artist,
    duration,
    order: number,
    playlistIds: [playlistId],
    liked: false,
    priority: 0,
    priorityReasons: [],
    genres: (style || essays[number][0]).split(' · '),
  }))
  const library = {
    source: 'SoundDecode',
    playlists: [
      {
        id: playlistId,
        name: '优先歌单',
        count: songs.length,
        kind: 'collection',
        trackIds: songs.map((s) => s.id),
      },
    ],
    songs,
    warnings: [],
  }
  const jobs = sessions.map(({ jobId, title, artist, songId, teto }) => ({
    id: jobId,
    title,
    artist,
    songId: String(songId),
    createdAt: '',
    status: 'done',
    progress: 100,
    stage: teto?.rendered ? 'Teto 试唱' : '器乐',
  }))
  const guides = Object.fromEntries(
    sessions.map(({ number, songId }) => {
      const [, focus, insight] = essays[number]
      return [String(songId), { id: String(songId), focus, insight }]
    }),
  )
  await mkdir(root, { recursive: true })
  await Promise.all(
    Object.entries({ library, jobs, guides }).map(([name, data]) =>
      writeFile(join(root, name + '.json'), JSON.stringify(data)),
    ),
  )
}
