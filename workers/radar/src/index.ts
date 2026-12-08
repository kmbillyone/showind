/**
 * Publish HKO radar frames into the winddata R2 bucket.
 *
 * HKO sends no CORS headers, so a browser cannot read its KML or PNGs directly. This
 * Worker runs three Cron Triggers, one per HKO range, and copies only new frames into R2.
 * It writes `radar/latest.json` after the frames. R2 then serves the browser through the
 * custom domain with the existing CORS and cache rules.
 *
 * The Worker is the only writer to `radar/`. It does not need public HTTP routes; the
 * fetch handler exists for a plain health check and is not exposed in the deployment.
 */
import {
  buildRadarDocument,
  frameKey,
  frameTimestamp,
  parseHkoKml,
  toDocumentProduct,
  type ParsedRadarProduct,
  type RadarDocument,
  type RadarDocumentProduct,
} from './kml'

interface Env {
  RADAR_BUCKET: R2Bucket
}

const HKO_ROOT = 'https://www.hko.gov.hk/wxinfo/radars'
const kmlPath = (rangeKm: number): string => {
  const range = String(rangeKm).padStart(3, '0')
  return `R4_GIS_rad_${range}/R4_GIS_server_Radar_${range}.kml`
}
// One product per invocation, because a cold publish needs 20 HKO image fetches and the
// Workers Free plan allows 50 external subrequests per invocation. Three Cron Triggers,
// one minute apart, keep every product on a five-minute cadence without exceeding that
// budget. Steady state uses one KML fetch and usually one image per product.
const RANGE_BY_CRON: Record<string, number> = {
  '0,5,10,15,20,25,30,35,40,45,50,55 * * * *': 256,
  '1,6,11,16,21,26,31,36,41,46,51,56 * * * *': 128,
  '2,7,12,17,22,27,32,37,42,47,52,57 * * * *': 64,
}
const RADAR_DOCUMENT = 'radar/latest.json'
const RETENTION_HOURS = 24
const FETCH_TIMEOUT_MS = 20_000

const IMMUTABLE = 'public, max-age=31536000, immutable'
const NO_CACHE = 'no-cache'

const fetchWithTimeout = async (url: string, accept: string): Promise<Response> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      headers: {
        'user-agent': 'windscope-radar/1.0',
        accept,
      },
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`${url} returned ${response.status}`)
    return response
  } finally {
    clearTimeout(timer)
  }
}

const readExisting = async (bucket: R2Bucket): Promise<RadarDocument | null> => {
  const object = await bucket.get(RADAR_DOCUMENT)
  if (!object) return null
  try {
    const value = (await object.json()) as Partial<RadarDocument>
    if (!Array.isArray(value.products)) return null
    return value as RadarDocument
  } catch (error) {
    console.warn('radar: existing document could not be parsed', error)
    return null
  }
}

const copyFrames = async (
  bucket: R2Bucket,
  product: ParsedRadarProduct,
): Promise<ParsedRadarProduct> => {
  for (const frame of product.frames) {
    const key = frameKey(product.rangeKm, frame.filename)
    const existing = await bucket.head(key)
    if (existing) continue
    const response = await fetchWithTimeout(frame.sourceUrl, 'image/png')
    const body = await response.arrayBuffer()
    await bucket.put(key, body, {
      httpMetadata: {
        contentType: 'image/png',
        cacheControl: IMMUTABLE,
      },
    })
  }
  return product
}

const pruneOldFrames = async (bucket: R2Bucket, now: Date): Promise<number> => {
  const cutoff = now.getTime() - RETENTION_HOURS * 60 * 60 * 1000
  let cursor: string | undefined
  let deleted = 0
  do {
    const listing = await bucket.list({ prefix: 'radar/frames/', cursor })
    const stale = listing.objects
      .map((object) => ({ key: object.key, stamp: frameTimestamp(object.key) }))
      .filter((entry): entry is { key: string; stamp: Date } => entry.stamp !== null)
      .filter((entry) => entry.stamp.getTime() < cutoff)
      .map((entry) => entry.key)
    if (stale.length > 0) {
      await bucket.delete(stale)
      deleted += stale.length
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  return deleted
}

export const publishRadar = async (
  bucket: R2Bucket,
  rangeKm: number,
  now = new Date(),
): Promise<RadarDocument> => {
  const existing = await readExisting(bucket)
  const products = new Map<number, RadarDocumentProduct>(
    (existing?.products ?? [])
      .filter((product) => Number.isInteger(product.rangeKm) && Array.isArray(product.frames))
      .map((product) => [product.rangeKm, product]),
  )

  const kmlUrl = `${HKO_ROOT}/${kmlPath(rangeKm)}`
  try {
    const response = await fetchWithTimeout(
      kmlUrl,
      'application/vnd.google-earth.kml+xml,text/xml,application/xml',
    )
    const parsed = parseHkoKml(await response.text(), { kmlUrl, rangeKm })
    if (!parsed) throw new Error('KML contained no frames')
    await copyFrames(bucket, parsed)
    products.set(rangeKm, toDocumentProduct(parsed))
    console.log(`radar: ${rangeKm} km published ${parsed.frames.length} frames`)
  } catch (error) {
    console.error(
      `radar: ${rangeKm} km refresh failed${products.has(rangeKm) ? '; keeping the previous product' : ''}`,
      error,
    )
  }

  const document = buildRadarDocument([...products.values()], now)
  if (document.products.length === 0) {
    throw new Error('radar: no product could be published and no previous document exists')
  }

  await bucket.put(RADAR_DOCUMENT, `${JSON.stringify(document, null, 2)}\n`, {
    httpMetadata: {
      contentType: 'application/json',
      cacheControl: NO_CACHE,
    },
  })

  // All three triggers share the same frame tree; one of them pruning is enough. The
  // 256 km run is the first trigger of the cycle.
  if (rangeKm === 256) {
    const deleted = await pruneOldFrames(bucket, now)
    if (deleted > 0) console.log(`radar: pruned ${deleted} frame(s) older than ${RETENTION_HOURS}h`)
  }
  return document
}

export default {
  async scheduled(controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    const rangeKm = RANGE_BY_CRON[controller.cron]
    if (!rangeKm) {
      console.error(`radar: no product is mapped to cron ${controller.cron}`)
      return
    }
    await publishRadar(env.RADAR_BUCKET, rangeKm, new Date(controller.scheduledTime))
  },

  async fetch(_request: Request, env: Env): Promise<Response> {
    const document = await readExisting(env.RADAR_BUCKET)
    if (!document) {
      return new Response('radar publisher: no published document\n', {
        status: 503,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      })
    }
    return new Response(
      `${JSON.stringify({ generatedAt: document.generatedAt, products: document.products.length })}\n`,
      {
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      },
    )
  },
}
