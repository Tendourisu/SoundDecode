import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { loadGuides } from './guides.mjs'

const fields = ['topic', 'focus', 'fact', 'insight', 'listen', 'tryIt']
const hasText = (value) => typeof value === 'string' && value.trim().length > 0
function validClassification({ classification: item, sources }) {
  if (item === undefined) return true
  return (
    ['单曲', '专辑', '演唱', '关联版本', '艺人'].includes(item?.scope) &&
    Array.isArray(item.tags) &&
    item.tags.length > 0 &&
    item.tags.every(hasText) &&
    hasText(item.evidence) &&
    Number.isInteger(item.source) &&
    !!sources[item.source]
  )
}
const isReference = (source) => {
  if (!hasText(source?.label) || !hasText(source.url) || !URL.canParse(source.url)) return false
  const url = new URL(source.url)
  return url.protocol === 'https:' && !url.username && !url.password
}

// The frozen list is private to the original liked playlist. Never write it back
// into the imported NetEase metadata or the public frontend bundle.
export function withGuides(library, frozen, articles) {
  const owner = library.playlists.find((p) => p.kind === 'liked')?.id
  if (!owner || !frozen.length || !frozen.every((s) => s.playlistIds.includes(owner))) return library
  const ids = new Set(frozen.map((s) => s.id))
  const byId = new Map()
  if (ids.size !== frozen.length) throw new Error('赏析清单中有重复歌曲')
  for (const row of articles) {
    if (
      !ids.has(row?.id) ||
      byId.has(row.id) ||
      !fields.every((key) => hasText(row[key])) ||
      !Array.isArray(row.sources) ||
      !row.sources.every(isReference) ||
      !validClassification(row)
    )
      throw new Error('文字导读编号、内容或出处不完整')
    byId.set(row.id, row)
  }
  if (byId.size !== ids.size) throw new Error('导读与赏析清单的曲目数量不一致')
  return { ...library, study: frozen.map((song) => ({ song, guide: byId.get(song.id) })) }
}

export async function attachGuides(library, dir) {
  const folder = join(dir, 'guides')
  const read = async (file) => JSON.parse(await readFile(file, 'utf8'))
  try {
    const files = (await readdir(folder)).filter((file) => /^part-\d+\.json$/.test(file))
    if (!files.length) return library
    const frozen = await read(join(dir, 'priority-89.json'))
    const parts = await Promise.all(files.map((name) => read(join(folder, name))))
    const enriched = withGuides(library, frozen, parts.flat())
    if (!enriched.study?.length) return enriched
    const merged = await loadGuides(folder)
    return {
      ...enriched,
      study: enriched.study.map(({ song, guide }) => {
        const patch = merged[guide.id]?.measured
        return patch ? { song, guide: { ...guide, measured: patch } } : { song, guide }
      }),
    }
  } catch (error) {
    if (error.code === 'ENOENT') return library
    console.warn('本机文字导读加载失败', error.message)
    return { ...library, warnings: [...library.warnings, '文字导读未能加载，请检查本机导读文件。'] }
  }
}
