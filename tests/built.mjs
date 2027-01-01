// Serves the production build with the headers from vercel.json, so a policy that breaks a feature
// fails here first. Has the same shape as the Vite server that the browser tests use otherwise.
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { handler } from '../server/handler.ts'
import { localStore } from '../server/local.ts'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
}
export async function builtServer(port) {
  const rules = JSON.parse(readFileSync('vercel.json', 'utf8')).headers
  const api = handler(localStore(process.env.SW_LOCAL_DIR), process.env.ADMIN_PASSWORD, true)
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost')
    for (const { source, headers } of rules)
      if (new RegExp('^' + source + '$').test(pathname))
        for (const { key, value } of headers) res.setHeader(key, value)
    if (pathname === '/api/sports') return api(req, res)
    const path = join('dist', pathname === '/' ? 'index.html' : decodeURIComponent(pathname))
    if (!existsSync(path)) {
      res.statusCode = 404
      return res.end()
    }
    res.setHeader('Content-Type', types[extname(path)] || 'application/octet-stream')
    res.end(readFileSync(path))
  })
  return {
    resolvedUrls: { local: ['http://127.0.0.1:' + port + '/'] },
    listen: () => new Promise((resolve) => server.listen(port, '127.0.0.1', resolve)),
    close: () => server.close(),
  }
}
