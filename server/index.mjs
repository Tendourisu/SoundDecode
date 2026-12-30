import { createServer } from 'node:http'
import { createReadStream, existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { library } from './sync.mjs'
import { handleJobs } from './jobs.mjs'
import { sessionRoute } from './sessions.mjs'
import { loadGuides } from './guides.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
process.chdir(root)
const port = Number(process.env.SOUNDDECODE_PORT || 4319)
const dev = process.argv.includes('--dev')
const dist = resolve(root, 'dist')
const types = {
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}
const local = new Set(['127.0.0.1:' + port, 'localhost:' + port])
function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}
const server = createServer(async (req, res) => {
  const host = req.headers.host
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  const landing =
    req.method === 'GET' && req.url.split('?')[0] === '/' && req.headers['sec-fetch-mode'] === 'navigate'
  if (
    !local.has(host) ||
    (req.headers['sec-fetch-site'] === 'cross-site' && !landing) ||
    (req.headers.origin && req.headers.origin !== 'http://' + host) ||
    (!['GET', 'HEAD'].includes(req.method) && req.headers['x-sounddecode'] !== '1')
  ) {
    return json(res, 403, { error: '只允许本机同源访问' })
  }
  try {
    const url = new URL(req.url, 'http://' + host)
    const path = url.pathname
    if (path === '/api/sessions' || path.startsWith('/api/sessions/'))
      return await sessionRoute(req, res, url, json)
    if (path === '/api/library' && ['GET', 'POST'].includes(req.method))
      return json(res, 200, await library(req.method === 'POST'))
    if (path === '/api/guides' && req.method === 'GET') return json(res, 200, await loadGuides())
    if (path === '/api/jobs' || path.startsWith('/api/jobs/')) return await handleJobs(req, res, url)
    if (path === '/api/status')
      return json(res, 200, {
        name: 'SoundDecode',
        multitrack: true,
        quick: existsSync('engine/models/nmp.onnx'),
        separate: existsSync('engine/models/htdemucs.onnx'),
        teto: existsSync(
          resolve(
            process.env.USERPROFILE || '.',
            'Documents/Dreamtonics/Synthesizer V Studio/databases/Kasane_Teto',
          ),
        ),
      })
    if (path.startsWith('/api/') || !['GET', 'HEAD'].includes(req.method))
      return json(res, 404, { error: '无此接口' })
    if (vite) return vite.middlewares(req, res)
    const file = resolve(dist, '.' + (path === '/' ? '/index.html' : decodeURIComponent(path)))
    if (!file.startsWith(dist + sep) || !types[extname(file)] || !(await stat(file)).isFile())
      return json(res, 404, { error: '未找到文件' })
    res.setHeader('Content-Type', types[extname(file)])
    res.setHeader('Cache-Control', 'no-cache')
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res)
  } catch (e) {
    if (res.headersSent) return res.destroy()
    if (e.code === 'ENOENT') return json(res, 404, { error: '未找到文件，请先运行 npm run build' })
    console.error(e.message)
    json(res, 500, { error: '本机处理出错，请检查服务日志。' })
  }
})
const vite = dev
  ? await (
      await import('vite')
    ).createServer({
      server: {
        middlewareMode: true,
        hmr: { server },
        fs: { deny: ['**/.data/**', '**/.venv/**', '**/.git/**', '**/.env*', '**/engine/models/**'] },
      },
    })
  : null
server.on('error', (err) => {
  console.error(err.message)
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => console.log('SoundDecode  http://127.0.0.1:' + port))
