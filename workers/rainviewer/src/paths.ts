/** The small, testable path and index helpers used by the RainViewer Worker. */

export interface RainViewerFrame {
  time: number
  path: string
}

export interface RainViewerIndex {
  version?: string
  generated?: number
  host?: string
  radar?: {
    past?: RainViewerFrame[]
    [key: string]: unknown
  }
  [key: string]: unknown
}

const TILE_PATH =
  /^\/v2\/(?:radar|coverage)\/[A-Za-z0-9_-]+\/(256|512)\/(\d{1,2})\/(\d+)\/(\d+)\/[0-9_]+\/[0-9_]+\.png$/

/**
 * Accept only the RainViewer tile shapes the frontend can produce. The Worker is a
 * public cache, not an arbitrary outbound proxy.
 */
export const isTilePath = (path: string): boolean => {
  const match = TILE_PATH.exec(path)
  if (!match) return false
  const zoom = Number(match[2])
  const x = Number(match[3])
  const y = Number(match[4])
  if (!Number.isInteger(zoom) || zoom < 0 || zoom > 7) return false
  const dimension = 2 ** zoom
  return Number.isInteger(x) && Number.isInteger(y) && x < dimension && y < dimension
}

export const tileKey = (path: string): string => `rainviewer${path}`

export const rewriteIndexHost = (index: RainViewerIndex, host: string): RainViewerIndex => ({
  ...index,
  host,
})
