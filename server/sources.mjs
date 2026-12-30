// Usage: node --experimental-strip-types server/sources.mjs <authorized local music directory> ...
import { spawnSync } from 'node:child_process'
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCandidates, formats, needsVersionCheck, uniqueRecording } from '../src/importFiles.ts'

const ordinary = new Set(formats.split(','))
const allowed = 'wav,mp3,flac,aac,ogg,ape,aiff,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,asf'
const lossless = /^(?:flac|alac|ape|pcm_.+|wmalossless)$/
const number = (value) => (Number.isFinite(+value) && +value > 0 ? +value : undefined)

function probe(file) {
  // Restrict ffprobe to this descriptor, without file: or network protocols.
  if (!ordinary.has(extname(file).toLowerCase())) throw new Error('不支持此文件格式')
  const fd = openSync(file, 'r')
  try {
    const run = spawnSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'fd',
        '-format_whitelist',
        allowed,
        '-i',
        'fd:',
        '-select_streams',
        'a:0',
        '-of',
        'json',
        '-show_entries',
        'stream=codec_name,sample_rate,bit_rate,duration:format=duration,bit_rate',
      ],
      { stdio: [fd, 'pipe', 'pipe'], encoding: 'utf8', timeout: 15000, windowsHide: true },
    )
    if (run.status !== 0) throw new Error('无法探测音频')
    const { streams, format } = JSON.parse(run.stdout)
    const audio = streams?.[0]
    if (!audio?.codec_name) throw new Error('未发现音频轨道')
    return {
      codec: audio.codec_name,
      sampleRate: number(audio.sample_rate),
      bitRate: number(audio.bit_rate) ?? number(format?.bit_rate),
      duration: number(audio.duration) ?? number(format?.duration),
    }
  } finally {
    closeSync(fd)
  }
}

function* files(dir, visited) {
  if (visited.has(dir)) return
  visited.add(dir)
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    if (item.isSymbolicLink()) continue
    const path = join(dir, item.name)
    if (item.isDirectory()) yield* files(path, visited)
    else if (item.isFile()) yield { name: item.name, path, extension: extname(item.name).toLowerCase() }
  }
}

function choose({ candidates, protectedNames, ambiguous }) {
  const valid = candidates.filter((c) => !c.issue)
  const preferred = valid.some((c) => lossless.test(c.codec))
    ? valid.filter((c) => lossless.test(c.codec))
    : valid
  if (preferred.length === 1) return { status: '已匹配', ...preferred[0] }
  if (ambiguous === 'version') return { status: '待核对（语言版本）' }
  if (preferred.length > 1 || ambiguous) return { status: '待核对（同名）' }
  if (candidates.length) {
    const first = candidates[0]
    return {
      status: '待核对（' + first.issue + '）',
      delta: candidates.length === 1 ? first.delta : undefined,
    }
  }
  if (protectedNames.length)
    return { status: '受保护（NCM，仅核对文件名，待提供）', name: protectedNames.join('、') }
  return { status: '待提供' }
}

export function checkSources(songs, directories, inspect = probe) {
  if (!directories.length) throw new Error('请明确指定一个或多个已授权的本地音乐目录。')
  const match = buildCandidates(songs)
  const groups = new Map(songs.map((song) => [song.id, { candidates: [], protectedNames: [] }]))
  const visited = new Set()
  let protectedCount = 0
  for (const directory of directories) {
    const root = resolve(directory)
    if (
      !directory.trim() ||
      /^(?:[\\/]{2}|[a-z]+:\/\/)/i.test(directory) ||
      root.startsWith('\\\\') ||
      !lstatSync(root).isDirectory()
    )
      throw new Error('仅接受本地普通音乐目录。')
    for (const { name, path, extension } of files(root, visited)) {
      if (extension === '.ncm') protectedCount++
      else if (!ordinary.has(extension)) continue
      const options = match(name)
      const song = uniqueRecording(options)
      if (!song) {
        for (const entry of options) {
          const group = groups.get(entry.id)
          if (extension === '.ncm') group.protectedNames.push(name)
          else group.ambiguous = needsVersionCheck(entry) ? 'version' : true
        }
        continue
      }
      const group = groups.get(song.id)
      if (extension === '.ncm') {
        group.protectedNames.push(name)
        continue
      }
      try {
        const info = inspect(path)
        const delta =
          number(song.duration) && number(info.duration) ? info.duration - song.duration : undefined
        const issue = !number(info.duration) ? '时长未知' : Math.abs(delta) > 2 ? '时长不符' : undefined
        group.candidates.push({ ...info, name, delta, issue })
      } catch {
        group.candidates.push({ issue: '无法读取音频信息' })
      }
    }
  }
  return {
    protectedCount,
    rows: songs.map(({ id, title, artist }) => ({ id, title, artist, ...choose(groups.get(id)) })),
  }
}

function cell(value) {
  let text = String(value ?? '')
  if (typeof value === 'string' && /^\s*[=+@-]/.test(text)) text = "'" + text
  return '"' + text.replaceAll('"', '""') + '"'
}

export function toCsv(rows) {
  const lines = [
    [
      '编号',
      '歌曲 ID',
      '歌名',
      '歌手',
      '来源状态',
      '已匹配本地文件名',
      '编码',
      '采样率 (Hz)',
      '比特率 (kbps)',
      '时长偏差 (秒)',
    ],
  ]
  rows.forEach((r, i) =>
    lines.push([
      i + 1,
      r.id,
      r.title,
      r.artist,
      r.status,
      r.name,
      r.codec,
      r.sampleRate,
      r.bitRate ? Math.round(r.bitRate / 1000) : '',
      r.delta === undefined ? '' : Math.round(r.delta * 1000) / 1000,
    ]),
  )
  return '\uFEFF' + lines.map((line) => line.map(cell).join(',')).join('\r\n') + '\r\n'
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const project = fileURLToPath(new URL('../', import.meta.url))
    const songs = JSON.parse(readFileSync(join(project, '.data/priority-89.json'), 'utf8'))
    const { rows, protectedCount } = checkSources(songs, process.argv.slice(2))
    mkdirSync(join(project, 'output'), { recursive: true })
    writeFileSync(join(project, 'output/音源核对.csv'), toCsv(rows))
    const counts = {}
    for (const { status } of rows) counts[status] = (counts[status] || 0) + 1
    console.log('output/音源核对.csv', rows.length, '首', counts, '目录中 NCM 文件名数', protectedCount)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
