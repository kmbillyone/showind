import { columnLongitude, rowLatitude, type HeightGrid } from './heightGrid'

/**
 * The high and low centres of a mean-sea-level-pressure field.
 *
 * A weather chart marks the H and L that a reader would otherwise have to find by
 * following closed isobars. The centres are local extrema with enough prominence to be
 * a feature rather than grid noise: the candidate must be lower (or higher) than every
 * finite point in a neighbourhood, and must differ from the ring at the edge of that
 * neighbourhood by at least `minProminence`. Candidates are then thinned by distance so
 * one broad low does not produce a cluster of labels, and limited per kind.
 */
export interface PressureCentre {
  kind: 'high' | 'low'
  pressure: number
  longitude: number
  latitude: number
  /** The rise (low) or fall (high) from the surrounding ring, in hPa. */
  prominence: number
}

export interface PressureCentreOptions {
  /** Radius of the comparison neighbourhood, in degrees. */
  radiusDegrees?: number
  /** Minimum difference from the surrounding ring, in hPa. */
  minProminence?: number
  /** Maximum number of centres per kind. */
  limit?: number
}

const distanceDegrees = (aLongitude: number, aLatitude: number, bLongitude: number, bLatitude: number): number => {
  let deltaLongitude = Math.abs(aLongitude - bLongitude)
  if (deltaLongitude > 180) deltaLongitude = 360 - deltaLongitude
  return Math.hypot(deltaLongitude, aLatitude - bLatitude)
}

export const pressureCentresFromGrid = (
  grid: HeightGrid,
  { radiusDegrees = 4, minProminence = 1.5, limit = 6 }: PressureCentreOptions = {},
): PressureCentre[] => {
  const { width, height, resolutionDegrees, metres } = grid
  const at = (row: number, column: number): number => {
    if (row < 0 || row >= height) return Number.NaN
    const wrapped = ((column % width) + width) % width
    return metres[row * width + wrapped]
  }
  const radius = Math.max(2, Math.round(radiusDegrees / resolutionDegrees))
  const candidates: PressureCentre[] = []
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const value = at(row, column)
      if (!Number.isFinite(value)) continue
      let isMinimum = true
      let isMaximum = true
      let ringMinimum = Number.POSITIVE_INFINITY
      let ringMaximum = Number.NEGATIVE_INFINITY
      for (let rowOffset = -radius; rowOffset <= radius; rowOffset += 1) {
        const sourceRow = row + rowOffset
        if (sourceRow < 0 || sourceRow >= height) continue
        for (let columnOffset = -radius; columnOffset <= radius; columnOffset += 1) {
          if (rowOffset === 0 && columnOffset === 0) continue
          const other = at(sourceRow, column + columnOffset)
          if (!Number.isFinite(other)) continue
          if (other < value) isMinimum = false
          if (other > value) isMaximum = false
          if (Math.max(Math.abs(rowOffset), Math.abs(columnOffset)) === radius) {
            ringMinimum = Math.min(ringMinimum, other)
            ringMaximum = Math.max(ringMaximum, other)
          }
        }
      }
      const longitude = columnLongitude(column, resolutionDegrees)
      const latitude = rowLatitude(row, resolutionDegrees)
      if (isMinimum && Number.isFinite(ringMinimum) && ringMinimum - value >= minProminence) {
        candidates.push({
          kind: 'low',
          pressure: value,
          longitude,
          latitude,
          prominence: ringMinimum - value,
        })
      }
      if (isMaximum && Number.isFinite(ringMaximum) && value - ringMaximum >= minProminence) {
        candidates.push({
          kind: 'high',
          pressure: value,
          longitude,
          latitude,
          prominence: value - ringMaximum,
        })
      }
    }
  }

  const accepted: PressureCentre[] = []
  const byKind = new Map<PressureCentre['kind'], PressureCentre[]>()
  for (const candidate of candidates) {
    const list = byKind.get(candidate.kind) ?? []
    list.push(candidate)
    byKind.set(candidate.kind, list)
  }
  for (const kind of ['low', 'high'] as const) {
    const list = (byKind.get(kind) ?? []).sort((a, b) => b.prominence - a.prominence)
    const kept: PressureCentre[] = []
    for (const candidate of list) {
      if (
        kept.some(
          (other) =>
            distanceDegrees(
              other.longitude,
              other.latitude,
              candidate.longitude,
              candidate.latitude,
            ) < radiusDegrees * 1.5,
        )
      ) {
        continue
      }
      kept.push(candidate)
      if (kept.length >= limit) break
    }
    accepted.push(...kept)
  }
  return accepted
}
