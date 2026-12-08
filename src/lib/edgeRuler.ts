/**
 * The small latitude/longitude ruler drawn along the desktop map's top and left
 * edges. These functions are pure so the step choice, wrapping and formatting can be
 * tested without a map.
 */

export const RULER_STEPS = [30, 15, 10, 5, 2, 1, 0.5, 0.25] as const

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface SafeFrame {
  left: number
  top: number
  right: number
  bottom: number
}

/** Choose the smallest step that still leaves a readable gap on screen. */
export const chooseRulerStep = (pixelsPerDegree: number, spacing = 88): number => {
  if (!Number.isFinite(pixelsPerDegree) || pixelsPerDegree <= 0) return 10
  for (const step of [...RULER_STEPS].reverse()) {
    if (step * pixelsPerDegree >= spacing) return step
  }
  return RULER_STEPS[0]
}

export const normalizeRulerLongitude = (value: number): number =>
  ((((value + 180) % 360) + 360) % 360) - 180

const degreeText = (value: number): string => {
  const absolute = Math.abs(value)
  const rounded = Math.abs(absolute - Math.round(absolute)) < 1e-6
    ? String(Math.round(absolute))
    : absolute.toFixed(1)
  return rounded
}

export const formatRulerLongitude = (value: number): string => {
  const normalized = normalizeRulerLongitude(value)
  if (Math.abs(normalized) < 1e-6) return '0°'
  if (Math.abs(Math.abs(normalized) - 180) < 1e-6) return '180°'
  return `${degreeText(normalized)}°${normalized >= 0 ? 'E' : 'W'}`
}

export const formatRulerLatitude = (value: number): string => {
  if (Math.abs(value) < 1e-6) return '0°'
  return `${degreeText(value)}°${value >= 0 ? 'N' : 'S'}`
}

export const rulerValues = (minimum: number, maximum: number, step: number): number[] => {
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || !Number.isFinite(step) || step <= 0) {
    return []
  }
  const low = Math.min(minimum, maximum)
  const high = Math.max(minimum, maximum)
  const values: number[] = []
  const start = Math.ceil(low / step) * step
  for (let value = start; value <= high + step * 1e-6; value += step) {
    values.push(Math.abs(value) < step * 1e-6 ? 0 : value)
  }
  return values
}

/** Keep the ruler out from under the title, panel and bottom strip. */
export const safeRulerFrame = (
  width: number,
  height: number,
  insets: {
    titleBottom?: number
    statusBottom?: number
    panelLeft?: number | null
    bottomTop?: number | null
  },
): SafeFrame => {
  // The ruler snaps to the screen edges. The title's height is deliberately not part
  // of this frame: top labels sit at y=0 above the title's baseline, and the latitude
  // labels that would cross the title are filtered out by the component.
  const left = 0
  const top = 0
  const right = Math.max(left + 1, (insets.panelLeft ?? width) - 6)
  const bottom = Math.min(height - 10, (insets.bottomTop ?? height) - 10)
  return { left, top, right, bottom }
}
