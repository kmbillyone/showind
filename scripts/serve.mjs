#!/usr/bin/env node
// Serve the built site with the cache policy the deployment declares.
//
// `vite preview` answers every request with `no-cache`, including the frame files. This
// server applies the same rules as `public/_headers` for the app and
// `deploy/data-headers.txt` for the forecast, which is what the Playwright suite observes
// over HTTP rather than reading a file and believing it.
//
// It also stands in for the separate data origin in local tests, so it sends the same CORS
// headers the public data host sends. Without that, the suite would test a same-origin
// arrangement that no longer exists anywhere.

import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { fallbackPolicyFor, policyFor, rulesFrom, rulesFromFile } from './cachePolicy.mjs'

const ROOT = resolve(process.argv[2] ?? 'dist')
const PORT = Number(process.env.PORT ?? process.argv[3] ?? 5174)
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATA_RULES = join(REPO, 'deploy', 'data-headers.txt')
/** The forecast host serves these prefixes, and is cross-origin to the app. */
const DATA_PREFIXES = ['/aifs/', '/radar/', '/guidance/', '/aigfs/']

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
}

const rules = [
  ...(existsSync(join(ROOT, '_headers')) ? rulesFrom(ROOT) : []),
  ...(existsSync(DATA_RULES) ? rulesFromFile(DATA_RULES) : []),
]

/** Resolve a request path to a file inside a root, or null if it escapes. */
const resolveFile = (root, urlPath) => {
  const clean = normalize(decodeURIComponent(urlPath.split('?')[0]))
  const candidate = join(root, clean)
  // A traversal check rather than trusting normalize: normalize collapses `..` but says
  // nothing about where the result landed.
  if (!candidate.startsWith(root)) return null
  if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  const indexed = join(candidate, 'index.html')
  if (existsSync(indexed) && statSync(indexed).isFile()) return indexed
  return null
}

const server = createServer((request, response) => {
  const path = request.url ?? '/'
  const pathname = path.split('?')[0]
  const originalFile = resolveFile(ROOT, pathname)
  const policy = policyFor(rules, pathname) ?? fallbackPolicyFor(pathname)

  if (!originalFile) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' })
    response.end('Not found\n')
    return
  }

  // The publisher writes .bin.gz beside every frame. Serving that copy when the client
  // accepts gzip mirrors the R2 objects, which carry Content-Encoding: gzip under the
  // original .bin key.
  const acceptsGzip = /\bgzip\b/i.test(request.headers['accept-encoding'] ?? '')
  const gzipFile = `${originalFile}.gz`
  const gzipAvailable = existsSync(gzipFile) && statSync(gzipFile).isFile()
  const encoded = acceptsGzip && gzipAvailable
  const file = encoded ? gzipFile : originalFile

  const headers = {
    'Content-Type': TYPES[extname(encoded ? originalFile.slice(0, -3) : originalFile)] ?? 'application/octet-stream',
    'Cache-Control': policy,
    'Content-Length': statSync(file).size,
  }
  if (gzipAvailable) headers['Vary'] = 'Accept-Encoding'
  if (encoded) headers['Content-Encoding'] = 'gzip'

  if (DATA_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    headers['Access-Control-Allow-Origin'] = '*'
    headers['Access-Control-Allow-Methods'] = 'GET, HEAD, OPTIONS'
    headers['Access-Control-Expose-Headers'] =
      'Content-Length, Content-Type, Content-Range, Accept-Ranges, ETag, Last-Modified'
  }

  response.writeHead(200, headers)
  createReadStream(file).pipe(response)
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`serving ${ROOT} on http://127.0.0.1:${PORT} with ${rules.length} cache rules`)
})
