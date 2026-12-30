import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { rankSongs, scanLibrary } from './library.mjs'

function fixture(t, configure) {
  const folder = mkdtempSync(join(tmpdir(), 'sounddecode-library-'))
  t.after(() => rmSync(folder, { recursive: true }))
  const file = join(folder, 'fixture.dat')
  const db = new DatabaseSync(file)
  try {
    db.exec(`
      CREATE TABLE dbTrack(id TEXT PRIMARY KEY, jsonStr TEXT);
      CREATE TABLE playlistTrackIds(id TEXT PRIMARY KEY, jsonStr TEXT);
      CREATE TABLE historyTracks(id TEXT PRIMARY KEY, playtime INTEGER);
      CREATE TABLE historyPlaylists(id TEXT PRIMARY KEY, jsonStr TEXT);
      CREATE TABLE requestCache(id TEXT PRIMARY KEY, jsonStr TEXT);
    `)
    const playlist = (id, trackIds) =>
      db
        .prepare('INSERT INTO playlistTrackIds VALUES (?, ?)')
        .run(id, JSON.stringify({ trackIds, updateTime: 1742371200000 }))
    const directory = (playlist, suffix) =>
      db
        .prepare('INSERT INTO requestCache VALUES (?, ?)')
        .run(
          '{"url":"/eapi/user/playlist","method":"POST"}-' + suffix,
          JSON.stringify({ cache: JSON.stringify({ playlist }) }),
        )
    const track = (id, fields) =>
      db.prepare('INSERT INTO dbTrack VALUES (?, ?)').run(id, JSON.stringify(fields))
    configure({ db, playlist, directory, track })
  } finally {
    db.close()
  }
  return file
}

test('重新同步读取后来加载的自建歌单，保持歌单原序并去重', async (t) => {
  const databasePath = fixture(t, ({ playlist, directory, track }) => {
    directory(
      [
        { id: '10', userId: 1, specialType: 5 },
        { id: '11', userId: 1, name: '中', trackCount: 2 },
      ],
      1,
    )
    playlist('10', [101, 102, 103])
    for (const id of [101, 102, 103]) track(id, { name: String(id) })
  })
  const before = await scanLibrary({ databasePath })
  assert.equal(before.playlists.length, 1)
  const db = new DatabaseSync(databasePath)
  try {
    db.prepare('INSERT INTO playlistTrackIds VALUES (?, ?)').run(
      '11',
      JSON.stringify({ trackIds: [103, 101, 103] }),
    )
  } finally {
    db.close()
  }
  const after = await scanLibrary({ databasePath })
  const folder = after.playlists.find((p) => p.name === '中')
  assert.equal(folder.count, 2)
  assert.deepEqual(folder.trackIds, ['103', '101'])
  assert.equal(after.songs.length, 3)
})

test('只读选取最近的账号目录，并仅返回红心歌曲和对应歌单交集', async (t) => {
  const databasePath = fixture(t, ({ db, playlist, directory, track }) => {
    directory([{ id: '1', specialType: 5, userId: 99, name: '旧账号喜欢的音乐' }], 1)
    directory(
      [
        {
          id: '2',
          specialType: 5,
          userId: 11,
          name: '新账号喜欢的音乐',
          creator: { nickname: '新账号' },
          trackCount: 6,
        },
        { id: '3', userId: 11, name: '想学的歌' },
        { id: '4', userId: 22, subscribed: true, name: '精选' },
      ],
      2,
    )
    playlist('1', ['8'])
    playlist('2', [{ id: 13 }, '7', { id: '13' }, { id: '14' }, 15])
    playlist('3', [13, 8])
    playlist('4', [7])
    playlist('dailyRecommend:11', [14])
    track('13', {
      name: '灯',
      artists: [{ name: '蓝' }, { name: '绿' }],
      duration: 212345,
      album: { name: '颜色', picUrl: 'http://p4.music.126.net/c/1.jpg?other=2' },
    })
    track('7', {
      name: '鲸',
      ar: [{ name: '海' }],
      dt: 321500,
      al: { picUrl: 'https://p3.music.126.net.example.com/0' },
    })
    track('8', { name: '非红心' })
    db.exec("INSERT INTO dbTrack VALUES ('14','{'); INSERT INTO historyTracks VALUES ('13', 1742371200000);")
  })
  const bytes = readFileSync(databasePath)
  const result = await scanLibrary({ databasePath })
  assert.deepEqual(readFileSync(databasePath), bytes)
  assert.equal(result.account, '新账号')
  assert.equal(result.updatedAt, new Date(1742371200000).toISOString())
  assert.deepEqual(
    result.playlists.map((p) => [p.kind, p.id, p.count]),
    [
      ['liked', '2', 4],
      ['created', '3', 1],
      ['subscribed', '4', 1],
    ],
  )
  assert.deepEqual(
    result.songs.map((s) => s.id),
    ['13', '7', '14', '15'],
  )
  assert.deepEqual(
    result.songs.map((s) => s.order),
    [1, 2, 4, 5],
  )
  const [first, second] = result.songs
  assert.equal(first.duration, 212.345)
  assert.equal(first.coverUrl, 'https://p4.music.126.net/c/1.jpg')
  assert.equal(first.artist, '蓝 / 绿')
  assert.equal(first.album, '颜色')
  assert.deepEqual(first.playlistIds, ['2', '3'])
  assert.equal(first.lastPlayedAt, result.updatedAt)
  assert.equal(first.playCount, undefined)
  assert.equal(second.coverUrl, undefined)
  assert.equal(second.priority, 20)
  assert.equal(second.artist, '海')
  assert.ok(result.warnings.some((item) => item.includes('6 首')))
  assert.ok(result.warnings.some((item) => item.includes('2 首歌缺少')))
})

test('不猜测多个喜欢列表的归属，可由本机明确指定编号', async (t) => {
  const databasePath = fixture(t, ({ db, playlist, track }) => {
    db.exec('DROP TABLE requestCache; DROP TABLE historyTracks;')
    for (const [id, name] of [
      ['22', 'A喜欢的音乐'],
      ['23', 'B喜欢的音乐'],
    ]) {
      db.prepare('INSERT INTO historyPlaylists VALUES (?,?)').run(id, JSON.stringify({ name }))
      playlist(id, [Number(id) + 100])
      track(String(Number(id) + 100), { name })
    }
  })
  assert.equal((await scanLibrary({ databasePath })).songs.length, 0)
  const snapshot = await scanLibrary({ databasePath, likedPlaylistId: '23' })
  assert.deepEqual(
    snapshot.songs.map((s) => s.id),
    ['123'],
  )
})

test('找不到数据库时保留空状态且不会创建数据库文件', async (t) => {
  const databasePath = fixture(t, () => {}) + '.missing'
  const snapshot = await scanLibrary({ databasePath })
  assert.equal(snapshot.songs.length, 0)
  assert.ok(snapshot.warnings.length > 0)
  assert.equal(existsSync(databasePath), false)
})

test('只接受按歌曲编号提供的个人次数，忽略平台热度与歌单总播放量', async (t) => {
  const databasePath = fixture(t, ({ playlist, directory, track }) => {
    directory([{ id: '10', specialType: 5, name: '我喜欢的音乐', playCount: 453 }], 1)
    playlist('10', ['123', '124', '125', '126'])
    for (const id of ['123', '124', '125', '126']) track(id, { name: id, popularity: 99, playCount: 111 })
  })
  const { songs, warnings } = await scanLibrary({ databasePath, playCounts: { 124: 21, 125: 0, 126: -1 } })
  assert.deepEqual(
    songs.map((s) => [s.id, s.playCount]),
    [
      ['124', 21],
      ['123', undefined],
      ['125', 0],
      ['126', undefined],
    ],
  )
  assert.deepEqual(
    songs.map((s) => s.order),
    [2, 1, 3, 4],
  )
  assert.ok(warnings.some((s) => s.includes('2 首有个人播放次数')))
})

test('个人次数和歌单意图分别计分，重叠项去重，保留并列顺序', () => {
  const lists = [
    { id: '1', name: '我喜欢的音乐', kind: 'liked' },
    { id: '2', name: '想学的歌', kind: 'created' },
    { id: '3', name: 'Sellect', kind: 'created' },
    { id: '4', name: 'have to listen！', kind: 'created' },
    { id: '5', name: '想学的歌', kind: 'subscribed' },
    { id: '6', name: '2025年度歌单', kind: 'created' },
  ]
  const songs = [
    { id: 'A', liked: true, playlistIds: ['1', '5', '6'] },
    { id: 'B', liked: true, playlistIds: ['1'] },
    {
      id: 'C',
      liked: true,
      playlistIds: ['2', '2', '3', '4'],
      playCount: 999999,
      lastPlayedAt: '2026-01-01',
    },
    { id: 'D', liked: true, playlistIds: ['3', '3'] },
    { id: 'E', liked: true, playlistIds: [], playCount: 18 },
  ]
  const ranked = rankSongs(songs, lists)
  assert.deepEqual(
    ranked.map((s) => s.id),
    ['C', 'D', 'E', 'A', 'B'],
  )
  assert.equal(ranked[0].priority, 100)
  assert.equal(ranked[1].priority, 48)
  assert.equal(ranked[0].priorityReasons.length, 4)
  assert.equal(songs[0].priority, undefined)
})
