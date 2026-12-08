import * as maplibregl from 'maplibre-gl'

import {
  compactSatelliteTime,
  gibsTileUrl,
  satelliteProduct,
  satelliteTimeFromCompact,
  tileRangeForBounds,
  type SatelliteFrame,
  type SatelliteProduct,
} from './satellite'

/**
 * A tiny custom tile protocol in front of NASA GIBS.
 *
 * GIBS sends `Cache-Control: no-store` on every tile because its own cache is the
 * authority. That is correct for the service and useless to an animation that is
 * asked to replay the same forty frames. The protocol handler fetches the tile once
 * and keeps it in the Cache API, so a loop is a local read after the first pass.
 *
 * The URL is deliberately self-describing:
 *
 *   wxsat://tile/himawari-ir/20261025T054000Z/6/54/12.png
 *
 * MapLibre substitutes `{z}/{x}/{y}` itself; the handler only has to turn the
 * product and compact time back into a GIBS URL. Keeping the product out of a
 * mutable module variable is what lets a basemap rebuild and an in-flight prefetch
 * coexist without one of them writing tiles for the other product.
 */

const PROTOCOL = 'wxsat'
const CACHE_NAME = 'knowind-satellite-v2'
const MEMORY_LIMIT_BYTES = 48 * 1024 * 1024
const CACHE_TILE_LIMIT = 1_500
const WRITES_BETWEEN_PRUNE = 64

// GIBS lists a granule before all of its tiles are resident, and a CDN edge can return
// a transient 404 for a tile that is available seconds later. Retry a missing tile a
// couple of times before drawing a transparent hole. These delays are short enough not
// to hold up a map frame but long enough to cover the normal processing/CDN window.
const TILE_RETRY_DELAYS_MS = [400, 1_000] as const
// A failed tile is not cached with the successful ones. Re-request it later, but avoid
// hammering GIBS on every MapLibre repaint while the same frame is on screen.
const MISSING_TTL_MS = 20_000

const memory = new Map<string, ArrayBuffer>()
const missing = new Map<string, number>()
let memoryBytes = 0
let registered = false
let writesSincePrune = 0
let cachePromise: Promise<Cache | null> | null = null

const remember = (key: string, buffer: ArrayBuffer): void => {
  const existing = memory.get(key)
  if (existing) {
    memoryBytes -= existing.byteLength
    memory.delete(key)
  }
  memory.set(key, buffer)
  memoryBytes += buffer.byteLength
  while (memoryBytes > MEMORY_LIMIT_BYTES && memory.size > 1) {
    const oldestKey = memory.keys().next().value as string | undefined
    if (oldestKey === undefined) break
    const oldest = memory.get(oldestKey)
    if (oldest) memoryBytes -= oldest.byteLength
    memory.delete(oldestKey)
  }
}

const cachedTile = (key: string): ArrayBuffer | null => {
  const found = memory.get(key)
  if (!found) return null
  // Refresh insertion order, so the tiles in the current loop survive a long session.
  remember(key, found)
  return found
}

const transparentPng = (): ArrayBuffer => {
  const base64 =
    'iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAAABFUlEQVR42u3BMQEAAADCoPVP7WsIoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeAMBPAAB2ClDBAAAAABJRU5ErkJggg=='
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes.buffer
}

let transparent: ArrayBuffer | null = null
const transparentTile = (): ArrayBuffer => {
  if (!transparent) transparent = transparentPng()
  return transparent
}

const abortError = (signal?: AbortSignal): Error => {
  if (signal?.reason instanceof Error) return signal.reason
  return new DOMException('Aborted', 'AbortError')
}

const pause = (milliseconds: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, milliseconds)
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError(signal))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })

const openCache = (): Promise<Cache | null> => {
  if (cachePromise) return cachePromise
  cachePromise = (async () => {
    if (typeof caches === 'undefined') return null
    try {
      return await caches.open(CACHE_NAME)
    } catch {
      return null
    }
  })()
  return cachePromise
}

const pruneCache = async (cache: Cache): Promise<void> => {
  try {
    const keys = await cache.keys()
    if (keys.length <= CACHE_TILE_LIMIT) return
    for (const request of keys.slice(0, keys.length - CACHE_TILE_LIMIT)) {
      await cache.delete(request)
    }
  } catch {
    // A full or unavailable cache is a performance loss, never a reason to stop
    // drawing tiles. The network path below still works.
  }
}

const storeTile = async (url: string, buffer: ArrayBuffer): Promise<void> => {
  const cache = await openCache()
  if (!cache) return
  try {
    await cache.put(
      url,
      new Response(buffer.slice(0), {
        headers: { 'Content-Type': url.endsWith('.jpeg') ? 'image/jpeg' : 'image/png' },
      }),
    )
    writesSincePrune += 1
    if (writesSincePrune >= WRITES_BETWEEN_PRUNE) {
      writesSincePrune = 0
      await pruneCache(cache)
    }
  } catch {
    // Quota exceeded or a private mode that refuses storage. Forget the cache and
    // continue; the in-memory copy remains useful for this loop.
    cachePromise = null
  }
}

/**
 * Fetch one tile, from memory, then the Cache API, then GIBS.
 *
 * A 404 is answered with a transparent pixel rather than an exception. GIBS uses a
 * missing tile for a place outside the satellite's disk as well as for a genuinely
 * absent granule, and a loop that spends half its frames in an error banner is less
 * useful than one with a hole in the corner of the world.
 */
export const readSatelliteTile = async (
  url: string,
  signal?: AbortSignal,
): Promise<ArrayBuffer> => {
  const fromMemory = cachedTile(url)
  if (fromMemory) return fromMemory

  const missingAt = missing.get(url)
  if (missingAt !== undefined) {
    if (Date.now() - missingAt < MISSING_TTL_MS) return transparentTile()
    missing.delete(url)
  }

  const cache = await openCache()
  if (cache) {
    try {
      const hit = await cache.match(url)
      if (hit) {
        const buffer = await hit.arrayBuffer()
        remember(url, buffer)
        missing.delete(url)
        return buffer
      }
    } catch {
      // Fall through to the network.
    }
  }

  let lastError: unknown = null
  for (let attempt = 0; attempt <= TILE_RETRY_DELAYS_MS.length; attempt += 1) {
    // The first request uses the canonical URL. Retries add a short cache-buster: some
    // GIBS edge caches briefly retain a 404 even after the tile becomes available.
    const target =
      attempt === 0
        ? url
        : `${url}${url.includes('?') ? '&' : '?'}retry=${attempt}-${Date.now()}`
    let response: Response
    try {
      response = await fetch(target, { signal, cache: 'no-store' })
    } catch (error) {
      if (signal?.aborted) throw abortError(signal)
      lastError = error
      if (attempt < TILE_RETRY_DELAYS_MS.length) {
        await pause(TILE_RETRY_DELAYS_MS[attempt], signal)
        continue
      }
      throw error
    }

    if (response.ok) {
      const buffer = await response.arrayBuffer()
      missing.delete(url)
      remember(url, buffer)
      void storeTile(url, buffer)
      return buffer
    }

    if (response.status === 404) {
      if (attempt < TILE_RETRY_DELAYS_MS.length) {
        await pause(TILE_RETRY_DELAYS_MS[attempt], signal)
        continue
      }
      // Do not remember this as a permanent transparent tile. A tile outside the
      // satellite disk is expected to be absent, but a newly processed tile must be
      // allowed to appear later in the same session.
      missing.set(url, Date.now())
      return transparentTile()
    }

    lastError = new Error(`Satellite tile failed with ${response.status}`)
    if ((response.status === 429 || response.status >= 500) && attempt < TILE_RETRY_DELAYS_MS.length) {
      await pause(TILE_RETRY_DELAYS_MS[attempt], signal)
      continue
    }
    throw lastError
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Satellite tile failed after retries')
}

interface ParsedSatelliteTile {
  productId: string
  compactTime: string
  z: number
  x: number
  y: number
}

const parseSatelliteTileUrl = (url: string): ParsedSatelliteTile | null => {
  const match = new RegExp(
    `^${PROTOCOL}:\\/\\/tile\\/([^/]+)\\/([^/]+)\\/(-?\\d+)\\/(-?\\d+)\\/(-?\\d+)\\.(?:png|jpeg)$`,
  ).exec(url)
  if (!match) return null
  return {
    productId: decodeURIComponent(match[1]),
    compactTime: match[2],
    z: Number(match[3]),
    x: Number(match[4]),
    y: Number(match[5]),
  }
}

/** The MapLibre tile template for one product and frame. */
export const satelliteTileTemplate = (
  product: SatelliteProduct,
  frame: SatelliteFrame,
): string =>
  `${PROTOCOL}://tile/${encodeURIComponent(product.id)}/` +
  `${compactSatelliteTime(product, frame.time)}/{z}/{x}/{y}.${product.extension}`

/**
 * Register the protocol once. Safe to call on every map mount; MapLibre's protocol
 * registry is global.
 */
export const registerSatelliteProtocol = (): void => {
  if (registered) return
  maplibregl.addProtocol(PROTOCOL, async (params, abortController) => {
    const parsed = parseSatelliteTileUrl(params.url)
    if (!parsed) throw new Error(`Unsupported satellite tile URL: ${params.url}`)
    const product = satelliteProduct(parsed.productId)
    if (!product) throw new Error(`Unknown satellite product: ${parsed.productId}`)
    const time = satelliteTimeFromCompact(product, parsed.compactTime)
    if (!time) throw new Error(`Unsupported satellite time: ${parsed.compactTime}`)
    const world = 2 ** parsed.z
    const x = ((parsed.x % world) + world) % world
    const url = gibsTileUrl(product, time, parsed.z, x, parsed.y)
    const data = await readSatelliteTile(url, abortController.signal)
    return { data }
  })
  registered = true
}

/**
 * Warm the next few frames at the current viewport.
 *
 * Only tiles the reader can currently see are prefetched, and only a short run
 * ahead: a forty-frame loop downloaded in full would be tens of megabytes for a
 * reader who never presses play. The current frame is skipped because MapLibre has
 * already asked for it.
 */
export const prefetchSatelliteFrames = async (
  map: maplibregl.Map,
  product: SatelliteProduct,
  frames: readonly SatelliteFrame[],
  activeIndex: number,
  options: { ahead?: number; signal?: AbortSignal } = {},
): Promise<void> => {
  if (frames.length === 0 || activeIndex < 0) return
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
  // A reader who has asked the browser to save data gets the visible frame and one
  // ahead, not the full look-ahead. The current frame is already on its way from
  // MapLibre, so one is still a meaningful warm-up rather than no prefetch at all.
  const saveData =
    typeof navigator !== 'undefined' &&
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
  const ahead = Math.max(0, options.ahead ?? 2)
  if (ahead === 0) return
  const bounds = map.getBounds()
  const zoom = Math.min(product.maxZoom, Math.max(0, Math.round(map.getZoom())))
  const tiles = tileRangeForBounds(
    {
      west: bounds.getWest(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      north: bounds.getNorth(),
    },
    zoom,
    { margin: 0, limit: 16 },
  )
  if (tiles.length === 0) return

  const queue: string[] = []
  const lookAhead = saveData ? Math.min(ahead, 1) : ahead
  for (let step = 1; step <= lookAhead; step += 1) {
    const frame = frames[activeIndex + step]
    if (!frame) break
    for (const tile of tiles) {
      queue.push(gibsTileUrl(product, frame.time, tile.z, tile.x, tile.y))
    }
  }

  const concurrency = 4
  for (let index = 0; index < queue.length; index += concurrency) {
    if (options.signal?.aborted) return
    const batch = queue.slice(index, index + concurrency)
    await Promise.all(
      batch.map(async (url) => {
        try {
          await readSatelliteTile(url, options.signal)
        } catch {
          // Prefetch is opportunistic. A missing next frame is not an error until
          // the playhead actually asks for it.
        }
      }),
    )
  }
}

/** Remove every cached satellite tile. Used by the settings dialog. */
export const clearSatelliteCache = async (): Promise<void> => {
  memory.clear()
  missing.clear()
  memoryBytes = 0
  writesSincePrune = 0
  if (typeof caches === 'undefined') return
  try {
    await caches.delete(CACHE_NAME)
  } catch {
    // Nothing to do: the cache is already unavailable.
  }
  cachePromise = null
}

/** Number of tiles currently held in memory, for diagnostics and the settings row. */
export const satelliteMemoryTileCount = (): number => memory.size
