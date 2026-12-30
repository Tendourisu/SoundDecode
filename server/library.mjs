import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const source = '网易云音乐 · 本机歌单'
const asId = (value) =>
  (typeof value === 'string' || Number.isSafeInteger(value)) && /^[1-9]\d{0,24}$/.test(String(value))
    ? String(value)
    : ''
const clean = (value) => (typeof value === 'string' ? value.trim() : '')
const toDate = (millis) =>
  Number(millis) > 0 && Number(millis) < 8.64e15 ? new Date(Number(millis)).toISOString() : undefined
function parse(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function cover(value) {
  if (!value) return
  try {
    const url = new URL(value)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !/^p\d+\.music\.126\.net$/.test(url.hostname) ||
      url.username ||
      url.password ||
      url.port
    )
      return
    return 'https://' + url.hostname + url.pathname
  } catch {
    return
  }
}

// Intent is a heuristic about the user's folder names. A song gets only the
// strongest intent bonus even when several folders match.
function intent(name) {
  if (/想学|要学|学唱|想弹|扒谱|翻唱|练习|复刻|学编曲/i.test(name)) return 35
  if (/have\s*to\s*listen|必听|挚爱|最爱|循环|超爱/i.test(name)) return 28
  if (/^sell?ect(?:ed|ion)?$|精选|精挑|宝藏/i.test(name)) return 18
  return 0
}
function personalFolder(p) {
  return p && (!p.kind || p.kind === 'created') && !/每日歌曲推荐|年度歌单/.test(p.name)
}

/** Return scored copies. Stable ties retain the original order in the liked list. */
export function rankSongs(songs, playlists = []) {
  const byId = new Map(playlists.map((p) => [String(p.id), p]))
  return songs
    .map((song) => {
      let priority = 0
      const priorityReasons = []
      const add = (value, reason) => {
        priority += value
        priorityReasons.push(reason + ' +' + value)
      }
      if (song.liked) add(20, '我喜欢的音乐')
      const folders = [...new Set((song.playlistIds ?? []).map(String))]
        .map((id) => byId.get(id))
        .filter(personalFolder)
      if (folders.length) {
        add(Math.min(20, 10 + (folders.length - 1) * 5), '收进 ' + folders.length + ' 个自建歌单')
        const best = folders.reduce((a, b) => (intent(b.name) > intent(a.name) ? b : a))
        if (intent(best.name)) add(intent(best.name), '歌单「' + best.name + '」')
      }
      if (Number.isSafeInteger(song.playCount) && song.playCount > 0) {
        add(Math.min(25, Math.round(4 * Math.log2(1 + song.playCount))), '个人播放 ' + song.playCount + ' 次')
      } else if (song.playCount == null && song.lastPlayedAt) {
        add(5, '本机播放历史有记录')
      }
      return { ...song, priority, priorityReasons }
    })
    .sort((a, b) => b.priority - a.priority)
}

// Read only the public metadata fields of the desktop client's saved playlist
// directory. Request parameters and account credentials are never selected.
function readDirectory(db, tables, preferredId) {
  if (tables.has('requestCache')) {
    const rows = db
      .prepare(
        `
      SELECT c.rowid AS snapshot,
             json_extract(p.value,'$.id') AS id,
             json_extract(p.value,'$.name') AS name,
             json_extract(p.value,'$.coverImgUrl') AS picture,
             json_extract(p.value,'$.userId') AS owner,
             json_extract(p.value,'$.creator.nickname') AS nickname,
             json_extract(p.value,'$.specialType') AS special,
             json_extract(p.value,'$.subscribed') AS subscribed,
             json_extract(p.value,'$.trackCount') AS count
      FROM requestCache c, json_each(
        CASE WHEN json_valid(c.jsonStr) THEN
          CASE WHEN json_valid(json_extract(c.jsonStr,'$.cache'))
          THEN json_extract(c.jsonStr,'$.cache') END END, '$.playlist'
      ) p
      WHERE c.id LIKE '%/user/playlist"%' AND p.type = 'object'
      ORDER BY c.rowid DESC
    `,
      )
      .all()
    const liked = rows.find(
      (row) =>
        asId(row.id) &&
        !row.subscribed &&
        (preferredId ? asId(row.id) === preferredId : Number(row.special) === 5),
    )
    if (liked) {
      const lists = new Map()
      for (const row of rows) {
        const id = asId(row.id)
        if (!id || row.snapshot !== liked.snapshot) continue
        const own = !row.subscribed && (!liked.owner || String(liked.owner) === String(row.owner))
        lists.set(id, {
          id,
          name: clean(row.name) || '歌单 ' + id,
          coverUrl: cover(row.picture),
          kind: id === asId(liked.id) ? 'liked' : own ? 'created' : 'subscribed',
          catalogCount: Number.isSafeInteger(row.count) ? row.count : undefined,
        })
      }
      return { lists, likedId: asId(liked.id), account: clean(liked.nickname) || undefined }
    }
  }
  // Without a directory we only trust a unique, explicit liked-list title.
  // Other recently viewed playlists may belong to someone else.
  const candidates = tables.has('historyPlaylists')
    ? db
        .prepare(
          `
    SELECT id FROM historyPlaylists WHERE json_valid(jsonStr)
      AND json_extract(jsonStr, '$.name') LIKE '%喜欢的音乐'
  `,
        )
        .all()
    : []
  const likedId = preferredId || (candidates.length === 1 ? asId(candidates[0].id) : '')
  const lists = new Map([[likedId, { id: likedId, name: '我喜欢的音乐', kind: 'liked' }]])
  return { lists, likedId, partial: true }
}

function readSnapshot(db, preferredId, playCounts) {
  const warnings = []
  const empty = (warning) => ({ source, songs: [], playlists: [], warnings: [warning] })
  const tables = new Set(
    db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table'
    AND name IN ('playlistTrackIds','dbTrack','requestCache','historyPlaylists','historyTracks')`,
      )
      .all()
      .map((t) => t.name),
  )
  if (!tables.has('playlistTrackIds') || !tables.has('dbTrack')) {
    return empty('此版本网易云没有可读取的歌单明细。请在客户端打开喜欢歌单后再同步。')
  }
  const { lists, likedId, account, partial } = readDirectory(db, tables, preferredId)
  if (!likedId) return empty('未能唯一识别「我喜欢的音乐」，请在网易云客户端打开该歌单后重新同步。')
  if (partial) warnings.push('未读取到自建歌单目录，仅导入本机「我喜欢的音乐」。')
  const queryList = db.prepare('SELECT jsonStr FROM playlistTrackIds WHERE id = ?')
  const getList = (id) => parse(queryList.get(id)?.jsonStr)
  const liked = getList(likedId)
  if (!Array.isArray(liked?.trackIds))
    return empty('本机暂无「我喜欢的音乐」明细，请在网易云客户端打开后重新同步。')
  const updatedAt = toDate(liked.updateTime)
  const trackId = (t) => asId(t?.id ?? t)
  const memberships = new Map()
  liked.trackIds.forEach((item, index) => {
    const id = trackId(item)
    if (id && !memberships.has(id)) memberships.set(id, { order: index + 1, playlistIds: [likedId] })
  })
  if (memberships.size !== liked.trackIds.length) warnings.push('已跳过重复或无效的歌曲编号。')
  const first = lists.get(likedId)
  const playlists = [{ ...first, name: '我喜欢的音乐', count: memberships.size }]
  if (first.catalogCount != null && first.catalogCount !== memberships.size) {
    warnings.push(
      '本机喜欢列表有 ' +
        memberships.size +
        ' 条明细，另一份歌单目录标注 ' +
        first.catalogCount +
        ' 首，两份缓存时间可能不同。',
    )
  }
  let missingFolders = 0
  for (const p of lists.values()) {
    if (p.id === likedId) continue
    const list = getList(p.id)
    if (!Array.isArray(list?.trackIds)) {
      if (personalFolder(p) && p.catalogCount) missingFolders++
      continue
    }
    const folderIds = new Set(list.trackIds.map(trackId).filter(Boolean))
    const trackIds = []
    for (const id of folderIds) {
      if (!memberships.has(id)) continue
      memberships.get(id).playlistIds.push(p.id)
      trackIds.push(id)
    }
    if (trackIds.length)
      playlists.push({
        ...p,
        trackIds,
        count: trackIds.length,
        cachedCount: folderIds.size,
        updatedAt: toDate(list.updateTime),
      })
    if (personalFolder(p) && p.catalogCount != null && p.catalogCount !== folderIds.size) missingFolders++
  }
  if (missingFolders)
    warnings.push(missingFolders + ' 个自建歌单的明细缺失或与目录数量不符，优先级仅使用已缓存的交集。')
  const track = db.prepare('SELECT jsonStr FROM dbTrack WHERE id = ?')
  const history = tables.has('historyTracks')
    ? db.prepare('SELECT playtime FROM historyTracks WHERE id = ?')
    : null
  const songs = []
  let missing = 0
  let knownCounts = 0
  for (const [id, { order, playlistIds }] of memberships) {
    const row = parse(track.get(id)?.jsonStr)
    const title = clean(row?.name)
    if (!title) missing++
    const artists = row?.artists ?? row?.ar
    const album = row?.album ?? row?.al
    const duration = Number(row?.duration ?? row?.dt)
    const plays = Object.hasOwn(playCounts, id) ? playCounts[id] : undefined
    const playCount = Number.isSafeInteger(plays) && plays >= 0 ? plays : undefined
    if (playCount != null) knownCounts++
    songs.push({
      id,
      order,
      title: title || '待补全 · ' + id,
      artist: Array.isArray(artists)
        ? artists
            .map((a) => clean(a?.name))
            .filter(Boolean)
            .join(' / ')
        : '',
      album: clean(album?.name) || undefined,
      duration: Number.isFinite(duration) && duration > 0 ? duration / 1000 : undefined,
      coverUrl: cover(album?.picUrl),
      liked: true,
      playlistIds,
      playCount,
      lastPlayedAt: toDate(history?.get(id)?.playtime),
    })
  }
  if (missing) warnings.push(missing + ' 首歌缺少曲目信息，已保留歌曲编号。')
  if (songs.length && !knownCounts) warnings.push('本机没有个人播放次数，排序依据自建歌单和本机历史记录。')
  else if (knownCounts < songs.length)
    warnings.push('仅 ' + knownCounts + ' 首有个人播放次数，其余依据自建歌单和本机历史记录排序。')
  return { source, account, updatedAt, playlists, songs: rankSongs(songs, playlists), warnings }
}

/** Optional path is for a trusted local caller or a test fixture, never a URL parameter. */
export async function scanLibrary({ databasePath, likedPlaylistId, playCounts } = {}) {
  const path =
    databasePath ??
    (process.env.LOCALAPPDATA &&
      join(process.env.LOCALAPPDATA, 'NetEase', 'CloudMusic', 'Library', 'webdb.dat'))
  const empty = (warning) => ({ source, songs: [], playlists: [], warnings: [warning] })
  if (!path) return empty('没有找到网易云音乐 Windows 客户端的本机曲库。')
  let db
  try {
    db = new DatabaseSync(path, { readOnly: true, allowExtension: false })
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1200; BEGIN;')
    return readSnapshot(db, asId(likedPlaylistId), playCounts ?? {})
  } catch (err) {
    if (err.errcode === 14) return empty('无法打开网易云本机曲库，请确认已在 Windows 客户端登录。')
    if (err.errcode === 5 || err.errcode === 6) return empty('网易云正在更新曲库，请稍后重新同步。')
    return empty('无法读取本机歌单，客户端数据结构可能已变化。可继续使用本地音频导入。')
  } finally {
    db?.close()
  }
}
