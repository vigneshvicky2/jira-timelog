// Local preview: serves dist/ and mounts the Vercel Functions in api/ the way vercel.json does.
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
// Atlassian sign-in secrets for local runs live in web/.env.local (git-ignored); see README.
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

const jira = await import('../api/jira.js')
const ics = await import('../api/ics.js')
const poker = await import('../api/poker.js')
const auth = {
  login: await import('../api/auth/login.js'),
  callback: await import('../api/auth/callback.js'),
  session: await import('../api/auth/session.js'),
  app: await import('../api/auth/app.js'),
}

const PORT = Number(process.env.PORT || 4173)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' }

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  try {
    let handler
    if (url.pathname.startsWith('/api/jira/')) {
      url.searchParams.set('path', url.pathname.slice('/api/jira/'.length))
      url.pathname = '/api/jira'
      handler = jira[req.method]
    } else if (url.pathname === '/api/ics') handler = ics[req.method]
    else if (url.pathname === '/api/poker') handler = poker[req.method]
    else if (url.pathname.startsWith('/api/auth/')) handler = auth[url.pathname.slice('/api/auth/'.length)]?.[req.method]
    if (url.pathname.startsWith('/api/')) {
      if (!handler) return res.writeHead(405).end()
      const chunks = []
      for await (const c of req) chunks.push(c)
      const request = new Request(url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined })
      const r = await handler(request)
      const headers = Object.fromEntries(r.headers)
      const cookies = r.headers.getSetCookie()
      if (cookies.length) headers['set-cookie'] = cookies
      res.writeHead(r.status, headers)
      return res.end(Buffer.from(await r.arrayBuffer()))
    }
    const file = join('dist', url.pathname === '/' ? 'index.html' : url.pathname)
    const body = await readFile(file).catch(() => readFile('dist/index.html'))
    res.writeHead(200, { 'content-type': types[extname(file)] || 'text/html' })
    res.end(body)
  } catch (e) {
    res.writeHead(500).end(String(e))
  }
}).listen(PORT, () => console.log(`Timelog preview on http://localhost:${PORT}`))
