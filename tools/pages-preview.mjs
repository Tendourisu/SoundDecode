import { realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { sendFile } from '../server/jobs.mjs'

const root = await realpath(new URL('../.data/pages-content/', import.meta.url))
const base = '/SoundDecode/'
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.flac': 'audio/flac',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.mid': 'audio/midi',
  '.lrc': 'text/plain; charset=utf-8',
  '.svp': 'application/octet-stream',
}

createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
  }
  const path = req.url.split('?')[0]
  if (!path.startsWith(base)) return res.writeHead(404).end()
  const name = path.slice(base.length) || 'index.html'
  const mime = types[extname(name)]
  // Match only build output paths, excluding the deployment repository's .git directory.
  if (!mime || !/^(?:assets\/|songs\/\d{2}\/)?[\w-]+\.[a-z0-9]+$/.test(name)) {
    return res.writeHead(404).end()
  }
  const file = join(root, name)
  try {
    if ((await realpath(file)) !== file) return res.writeHead(404).end()
    await sendFile(req, res, file, mime)
  } catch (error) {
    if (res.headersSent) return res.destroy()
    res.writeHead(error.code === 'ENOENT' || error.status === 404 ? 404 : 500).end()
  }
}).listen(4321, '127.0.0.1', () => console.log('http://127.0.0.1:4321' + base))
