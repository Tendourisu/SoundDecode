// node server/fl-export.mjs --check .data/jobs
// node server/fl-export.mjs --zip .data/jobs/<job-id> output/track.zip
import { execFile, spawn } from 'node:child_process'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const python = join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const args = ['-X', 'utf8', join(root, 'engine/fl_export.py')]

export async function inspectFlExport(folder) {
  const { stdout } = await promisify(execFile)(python, [...args, '--inspect', folder], { windowsHide: true })
  return JSON.parse(stdout)
}

export async function sendFlExport(req, res, folder) {
  const head = req.method === 'HEAD'
  const child = spawn(python, [...args, head ? '--headers' : '--stream', folder], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const cancel = () => child.kill()
  res.once('close', cancel)
  try {
    // The helper validates WAVs and the score before emitting a one-line header on stderr.
    // Keep stdout paused until then so the ZIP never needs buffering or a temporary copy.
    const info = await new Promise((resolve, reject) => {
      const lines = createInterface({ input: child.stderr })
      child.once('error', reject)
      child.once('close', () =>
        reject(Object.assign(new Error('请检查任务的四轨 WAV、原曲与 MIDI 是否完整。'), { status: 409 })),
      )
      lines.once('line', (line) => {
        try {
          resolve(JSON.parse(line))
        } catch {
          // A validation failure prints a diagnostic instead. The close handler returns a safe message.
        }
      })
    })
    const title = info.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()
    const name = encodeURIComponent([...title].slice(0, 72).join('') + ' - FL Studio.zip').replaceAll(
      "'",
      '%27',
    )
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="FL-Studio.zip"; filename*=UTF-8''${name}`,
      'Content-Length': info.bytes,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    if (head) return res.end()
    await pipeline(child.stdout, res)
  } finally {
    res.off('close', cancel)
    if (child.exitCode === null) cancel()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const child = spawn(python, [...args, ...process.argv.slice(2)], { windowsHide: true, stdio: 'inherit' })
  child.on('close', (code) => (process.exitCode = code ?? 1))
}
