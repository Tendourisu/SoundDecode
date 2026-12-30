import { mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanLibrary } from './library.mjs'
import { attachGuides } from './study-list.mjs'
const dir = fileURLToPath(new URL('../.data/', import.meta.url))
const path = resolve(dir, 'library.json')
async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}
let pending
export async function library(refresh = false) {
  return attachGuides(await readLibrary(refresh), dir)
}
async function readLibrary(refresh) {
  if (!refresh) {
    const saved = await readJson(path)
    if (saved) return saved
  }
  pending ??= scan().finally(() => {
    pending = undefined
  })
  return pending
}
async function scan() {
  const playCounts = await readJson(resolve(dir, 'play-counts.json'))
  const fresh = await scanLibrary({ playCounts })
  if (!fresh.songs.length) {
    const saved = await readJson(path)
    if (saved)
      return {
        ...saved,
        stale: true,
        warnings: [...fresh.warnings, '沿用上一次同步结果。', ...saved.warnings],
      }
    return fresh
  }
  fresh.syncedAt = new Date().toISOString()
  await mkdir(dir, { recursive: true })
  const tmp = path + '.' + process.pid + '.tmp'
  await writeFile(tmp, JSON.stringify(fresh))
  await rename(tmp, path)
  return fresh
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await library(true)
  console.log(
    '喜欢的音乐',
    result.songs.length,
    '首，与',
    Math.max(0, result.playlists.length - 1),
    '个歌单有交集。',
  )
  console.log(result.warnings.join('\n'))
  if (result.songs.length) console.log(path)
  if (result.stale || !result.songs.length) process.exitCode = 1
}
