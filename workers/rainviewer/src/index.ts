/**
 * Cache RainViewer's public radar tiles behind Cloudflare R2.
 *
 * The browser never needs to spend its own RainViewer request budget. The first reader
 * after a frame is published fetches the tile; later readers and playback loops read the
 * immutable object from R2. The index is cached separately for five minutes and its
 * `host` is rewritten to this Worker, so the existing frontend tile URL builder keeps
 * working unchanged.
 *
 * The Worker deliberately does not pre-populate the tile pyramid. R2 holds only the
 * tiles readers have actually asked for, which keeps the cache bounded on the free tier.
 */
import {
  isTilePath,
  rewriteIndexHost,
  tileKey,
  type RainViewerIndex,
} from './paths'

interface Env {
  DATA_BUCKET: R2Bucket
}

export const PROXY_PREFIX = '/rainviewer'
const ORIGIN = 'https://tilecache.rainviewer.com'
const INDEX_ORIGIN = 'https://api.rainviewer.com/public/weather-maps.json'
const INDEX_KEY = 'rainviewer/index.json'
const INDEX_TTL_MS = 5 * 60_000
const FETCH_TIMEOUT_MS = 15_000
const IMMUTABLE = 'public, max-age=31536000, immutable'
const NO_CACHE = 'no-cache'
const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
  'access-control-expose-headers':
    'X-RainViewer-Cache, Retry-After, X-RateLimit-Limit, X-RateLimit-Used, X-RateLimit-Window, X-RateLimit-Burst-Limit, X-RateLimit-Burst-Used',
} as const
const RATE_LIMIT_HEADERS = [
  'retry-after',
  'x-ratelimit-limit',
  'x-ratelimit-used',
  'x-ratelimit-window',
  'x-ratelimit-burst-limit',
  'x-ratelimit-burst-used',
] as const

const fetchWithTimeout = async (
  url: string,
  accept: string,
): Promise<Response> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    return await fetch(url, {
      headers: {
        accept,
        'user-agent': 'windscope-rainviewer/1.0',
      },
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

const baseHeaders = (cacheControl: string): Headers => {
  const headers = new Headers(CORS_HEADERS)
  headers.set('cache-control', cacheControl)
  return headers
}

const rateLimitHeaders = (source: Response): Headers => {
  const headers = new Headers()
  for (const name of RATE_LIMIT_HEADERS) {
    const value = source.headers.get(name)
    if (value) headers.set(name, value)
  }
  return headers
}

const withCacheStatus = (response: Response, status: string): Response => {
  const headers = new Headers(response.headers)
  headers.set('x-rainviewer-cache', status)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

const proxyBase = (request: Request): string =>
  `${new URL(request.url).origin}${PROXY_PREFIX}`

const rewriteIndex = (value: unknown, base: string): RainViewerIndex => {
  if (!value || typeof value !== 'object') {
    throw new Error('RainViewer index was not an object')
  }
  const index = value as RainViewerIndex
  if (!index.radar || !Array.isArray(index.radar.past)) {
    throw new Error('RainViewer index had no radar frames')
  }
  return rewriteIndexHost(index, base)
}

const indexResponse = (body: string, status: 'HIT' | 'MISS' | 'STALE'): Response => {
  const headers = baseHeaders(NO_CACHE)
  headers.set('content-type', 'application/json; charset=utf-8')
  headers.set('x-rainviewer-cache', status)
  if (status === 'STALE') headers.set('warning', '110 - "Response is stale"')
  return new Response(body, { status: 200, headers })
}

const cachedIndexResponse = async (
  cached: R2ObjectBody,
  request: Request,
  status: 'HIT' | 'STALE',
): Promise<Response> => {
  try {
    const body = JSON.stringify(
      rewriteIndex(JSON.parse(await cached.text()), proxyBase(request)),
    )
    return indexResponse(body, status)
  } catch (error) {
    console.error('rainviewer: cached index could not be parsed', error)
    return errorResponse(502, 'RainViewer cached index was invalid')
  }
}

const errorResponse = (
  status: number,
  message: string,
  upstream?: Response,
): Response => {
  const headers = baseHeaders(NO_CACHE)
  headers.set('content-type', 'text/plain; charset=utf-8')
  if (upstream) {
    for (const [name, value] of rateLimitHeaders(upstream)) {
      headers.set(name, value)
    }
  }
  return new Response(`${message}\n`, { status, headers })
}

const handleIndex = async (
  request: Request,
  env: Env,
): Promise<Response> => {
  const cached = await env.DATA_BUCKET.get(INDEX_KEY)
  const fresh =
    cached !== null && Date.now() - cached.uploaded.getTime() < INDEX_TTL_MS
  if (cached && fresh) {
    return cachedIndexResponse(cached, request, 'HIT')
  }

  let upstream: Response
  try {
    upstream = await fetchWithTimeout(INDEX_ORIGIN, 'application/json')
  } catch (error) {
    console.error('rainviewer: index fetch failed', error)
    if (cached) return cachedIndexResponse(cached, request, 'STALE')
    return errorResponse(502, 'RainViewer index unavailable')
  }

  if (upstream.status === 429) {
    if (cached) return cachedIndexResponse(cached, request, 'STALE')
    return errorResponse(429, 'RainViewer index rate limited', upstream)
  }
  if (!upstream.ok) {
    if (cached) return cachedIndexResponse(cached, request, 'STALE')
    return errorResponse(502, `RainViewer index failed with ${upstream.status}`)
  }

  let body: string
  try {
    body = JSON.stringify(rewriteIndex(await upstream.json(), proxyBase(request)))
  } catch (error) {
    console.error('rainviewer: index could not be parsed', error)
    if (cached) return cachedIndexResponse(cached, request, 'STALE')
    return errorResponse(502, 'RainViewer index was invalid')
  }

  try {
    await env.DATA_BUCKET.put(INDEX_KEY, body, {
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
        cacheControl: NO_CACHE,
      },
    })
  } catch (error) {
    console.error('rainviewer: index cache write failed', error)
  }
  return indexResponse(body, 'MISS')
}

const objectResponse = (object: R2ObjectBody, status: 'HIT' | 'STALE'): Response => {
  const headers = baseHeaders(
    object.httpMetadata?.cacheControl ?? IMMUTABLE,
  )
  headers.set(
    'content-type',
    object.httpMetadata?.contentType ?? 'image/png',
  )
  headers.set('x-rainviewer-cache', status)
  if (status === 'STALE') headers.set('warning', '110 - "Response is stale"')
  return new Response(object.body, { status: 200, headers })
}

const handleTile = async (
  request: Request,
  env: Env,
  context: ExecutionContext,
): Promise<Response> => {
  const url = new URL(request.url)
  const path = url.pathname.slice(PROXY_PREFIX.length)
  if (!isTilePath(path)) {
    return errorResponse(404, 'RainViewer path not found')
  }

  const cache = caches.default
  const cacheRequest = new Request(url.toString(), { method: 'GET' })
  const cached = await cache.match(cacheRequest)
  if (cached) return withCacheStatus(cached, 'HIT')

  const key = tileKey(path)
  const object = await env.DATA_BUCKET.get(key)
  if (object) {
    const response = objectResponse(object, 'HIT')
    context.waitUntil(cache.put(cacheRequest, response.clone()))
    return response
  }

  let upstream: Response
  try {
    upstream = await fetchWithTimeout(
      `${ORIGIN}${path}`,
      'image/png,image/*;q=0.8',
    )
  } catch (error) {
    console.error('rainviewer: tile fetch failed', error)
    return errorResponse(504, 'RainViewer tile unavailable')
  }

  if (upstream.status === 429) {
    return errorResponse(429, 'RainViewer tile rate limited', upstream)
  }
  if (!upstream.ok) {
    return errorResponse(502, `RainViewer tile failed with ${upstream.status}`)
  }

  const body = await upstream.arrayBuffer()
  const contentType = upstream.headers.get('content-type') ?? 'image/png'
  const headers = baseHeaders(IMMUTABLE)
  headers.set('content-type', contentType)
  headers.set('x-rainviewer-cache', 'MISS')
  for (const [name, value] of rateLimitHeaders(upstream)) {
    headers.set(name, value)
  }

  const response = new Response(body, { status: 200, headers })
  try {
    await env.DATA_BUCKET.put(key, body, {
      httpMetadata: {
        contentType,
        cacheControl: IMMUTABLE,
      },
    })
  } catch (error) {
    console.error('rainviewer: tile cache write failed', error)
  }
  context.waitUntil(cache.put(cacheRequest, response.clone()))
  return response
}

export default {
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: baseHeaders(NO_CACHE) })
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return errorResponse(405, 'Method not allowed')
    }

    const url = new URL(request.url)
    if (url.pathname === `${PROXY_PREFIX}/index.json`) {
      return handleIndex(request, env)
    }
    if (url.pathname.startsWith(`${PROXY_PREFIX}/v2/`)) {
      return handleTile(request, env, context)
    }
    return errorResponse(404, 'RainViewer path not found')
  },
}
