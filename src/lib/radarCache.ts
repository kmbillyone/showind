import type { Map as MapLibreMap } from 'maplibre-gl'

import { radarTileUrl, type RadarFrame, type RadarProduct } from './radar'
import { tileRangeForBounds } from './satellite'

/**
 * Warm the frames a radar loop is about to show.
 *
 * MapLibre replaces a raster source's tile template when the frame changes, so an
 * unprefetched loop spends the first pass showing holes while each frame's tiles arrive.
 * Fetching the same tile URLs first puts them in the browser HTTP cache; MapLibre then
 * draws the next frame from that cache instead of starting from an empty source.
 *
 * This is deliberately a request-time warm-up, not a second tile store: the Worker/R2
 * layer remains the cache of record, and the browser cache is the cheap local one.
 */
export const prefetchRadarFrames = async (
  map: MapLibreMap,
  product: RadarProduct,
  frames: readonly RadarFrame[],
  activeIndex: number,
  options: { ahead?: number; all?: boolean; signal?: AbortSignal } = {},
): Promise<void> => {
  if (frames.length === 0 || activeIndex < 0) return
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return

  const saveData =
    typeof navigator !== 'undefined' &&
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
  const all = options.all === true && !saveData && frames.length <= 8
  const ahead = saveData ? 1 : Math.max(0, options.ahead ?? 2)
  if (!all && ahead === 0) return

  const bounds = map.getBounds()
  const tileZoom = Math.max(
    0,
    Math.min(
      product.maxZoom,
      Math.floor(map.getZoom() + Math.log2(512 / product.tileSize)),
    ),
  )
  const tiles = tileRangeForBounds(
    {
      west: bounds.getWest(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      north: bounds.getNorth(),
    },
    tileZoom,
    { margin: 1, limit: 24 },
  )
  if (tiles.length === 0) return

  const queue: string[] = []
  if (all) {
    for (let index = 0; index < frames.length; index += 1) {
      if (index === activeIndex) continue
      for (const tile of tiles) {
        const url = radarTileUrl(frames[index], tile.z, tile.x, tile.y)
        if (url) queue.push(url)
      }
    }
  } else {
    for (let step = 1; step <= ahead; step += 1) {
      const frame = frames[activeIndex + step]
      if (!frame) break
      for (const tile of tiles) {
        const url = radarTileUrl(frame, tile.z, tile.x, tile.y)
        if (url) queue.push(url)
      }
    }
  }

  const concurrency = 6
  for (let index = 0; index < queue.length; index += concurrency) {
    if (options.signal?.aborted) return
    await Promise.all(
      queue.slice(index, index + concurrency).map(async (url) => {
        try {
          const response = await fetch(url, {
            signal: options.signal,
            cache: 'force-cache',
          })
          if (response.ok) await response.arrayBuffer()
        } catch {
          // Prefetch is opportunistic. A missing next frame is not an error until
          // the playhead actually asks for it.
        }
      }),
    )
  }
}
