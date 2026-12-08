import type { Language } from './i18n'
import { translate } from './i18n'
import { categoryLabel } from './hkoCategory'
import { forecastPointsAfterObserved, formatPressure, formatWind } from './forecast'
import { DISPLAY_TIME_ZONE, zonedParts } from './timeline'
import type { StormPoint, TropicalStorm } from '../types/weather'

export type TrackPointPhase = 'observed' | 'analysis' | 'forecast' | 'satellite'

/**
 * The direction the model has the intensity moving from one step to the next.
 *
 * The absolute wind is deliberately not what the forecast track shows. AI models
 * under-estimate intensity, so the number is the least trustworthy part of the step;
 * whether the run deepens or fills the storm between two steps is the part a reader can
 * still use. The trend is a display band, not a measured category -- see
 * `INTENSITY_TREND_FLOOR_KMH`.
 */
export type IntensityTrend = 'strengthening' | 'weakening' | 'steady'

/**
 * Half a metre per second, the same display band the advisory uses for a six-hour wind
 * difference. Six hours of a tropical cyclone's wind is noisy enough that anything smaller
 * is not reporting a change the reader would have noticed, and a label that flipped on
 * every model wobble would be worse than no label at all.
 */
const INTENSITY_TREND_FLOOR_KMH = 0.5 * 3.6

export const isIntensityTrend = (value: unknown): value is IntensityTrend =>
  value === 'strengthening' || value === 'weakening' || value === 'steady'

export const intensityTrendLabel = (
  trend: IntensityTrend,
  language: Language,
): string => translate(language, `trackPoint.trend.${trend}`)

export const intensityTrendBetween = (
  previous: Pick<StormPoint, 'windKmh'>,
  current: Pick<StormPoint, 'windKmh'>,
): IntensityTrend | undefined => {
  if (!Number.isFinite(previous.windKmh) || !Number.isFinite(current.windKmh)) {
    return undefined
  }
  const change = (current.windKmh as number) - (previous.windKmh as number)
  if (change >= INTENSITY_TREND_FLOOR_KMH) return 'strengthening'
  if (change <= -INTENSITY_TREND_FLOOR_KMH) return 'weakening'
  return 'steady'
}

/**
 * The trend beside each model step, keyed by the point itself.
 *
 * The comparison is backwards, to the previous forecast step, because the label sits at
 * one instant and says what the model thinks the storm is doing by then. The map may thin
 * the labels out when zoomed out; computing the trend over the whole series keeps the same
 * point saying the same thing at every zoom.
 */
export const forecastIntensityTrends = (
  storm: TropicalStorm,
): Map<StormPoint, IntensityTrend> => {
  const points = [...storm.points].sort(
    (left, right) => left.offsetHours - right.offsetHours,
  )
  const trends = new Map<StormPoint, IntensityTrend>()
  for (let index = 1; index < points.length; index += 1) {
    const trend = intensityTrendBetween(points[index - 1], points[index])
    if (trend) trends.set(points[index], trend)
  }
  return trends
}

export interface TrackPointLike {
  time?: string
  validTime?: string
  offsetHours?: number
  windKmh?: number
  pressure?: number
  category?: string
  source?: string
  trend?: IntensityTrend
}

export interface TrackPointDetails {
  phase: TrackPointPhase
  phaseLabel: string
  time: string
  wind: string
  trend: string
  pressure: string
  category: string
  source: string
  hasMeasurement: boolean
}

export const formatTrackPointTime = (
  time: string | undefined,
  language: Language,
): string => {
  if (!time) return ''
  const at = new Date(time)
  if (Number.isNaN(at.getTime())) return ''
  const locale = language === 'zh-Hant' ? 'zh-HK' : 'en-GB'
  const formatted = new Intl.DateTimeFormat(locale, {
    timeZone: DISPLAY_TIME_ZONE,
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(at)
  return `${formatted} HKT`
}

const phaseLabel = (
  phase: TrackPointPhase,
  offsetHours: number | undefined,
  language: Language,
): string => {
  if (phase === 'observed') return translate(language, 'trackPoint.observed')
  if (phase === 'analysis') return translate(language, 'trackPoint.analysis')
  if (phase === 'satellite') return translate(language, 'trackPoint.satellite')
  if (Number.isFinite(offsetHours)) {
    return translate(language, 'trackPoint.forecastLead', { hours: offsetHours as number })
  }
  return translate(language, 'trackPoint.forecast')
}

export const trackPointDetails = (
  point: TrackPointLike,
  phase: TrackPointPhase,
  language: Language,
): TrackPointDetails => {
  const wind = Number.isFinite(point.windKmh)
    ? formatWind(point.windKmh)
    : ''
  const trend = point.trend ? intensityTrendLabel(point.trend, language) : ''
  const pressure = Number.isFinite(point.pressure)
    ? formatPressure(point.pressure)
    : ''
  const category = categoryLabel(point.category, language)
  return {
    phase,
    phaseLabel: phaseLabel(phase, point.offsetHours, language),
    time: formatTrackPointTime(point.validTime ?? point.time, language),
    wind,
    trend,
    pressure,
    category,
    source: typeof point.source === 'string' && point.source ? point.source.toUpperCase() : '',
    hasMeasurement: Boolean(wind || trend || pressure || category),
  }
}

export interface TrackLabelPoint {
  time: string
  longitude: number
  latitude: number
  phase: TrackPointPhase
  category?: string
  windKmh?: number
  trend?: IntensityTrend
}

export interface TrackLabelVector {
  x: number
  y: number
}

export interface TrackPointLabelText {
  time: string
  category: string
  wind: string
  trend: string
}

const pad2 = (value: number): string => String(value).padStart(2, '0')

/**
 * The short label written beside a point on the map.
 *
 * The date is relative to the reader's day in Hong Kong, because "Today 14:00" is what
 * places a forecast in time without spending a line on the year. A point further out
 * falls back to day and month in the Hong Kong order, which still strips the year the
 * map does not need.
 *
 * Forecast points show the trend instead of the model's wind. The absolute number is the
 * part of an AI forecast that is least trustworthy, while the direction between two steps
 * still says what the run is doing. An observed fix keeps its measured wind, and the
 * model's +0 h analysis keeps its wind as the baseline when it has no earlier step to
 * compare against.
 */
export const trackPointLabelText = (
  point: Pick<TrackLabelPoint, 'time' | 'category' | 'windKmh' | 'phase' | 'trend'>,
  language: Language,
  now: Date = new Date(),
): TrackPointLabelText => {
  const at = new Date(point.time)
  if (Number.isNaN(at.getTime())) return { time: '', category: '', wind: '', trend: '' }
  const parts = zonedParts(at)
  const today = zonedParts(now)
  const dayOffset = parts.dayIndex - today.dayIndex
  const day =
    dayOffset === 0
      ? translate(language, 'trackPoint.today')
      : dayOffset === -1
        ? translate(language, 'trackPoint.yesterday')
        : dayOffset === 1
          ? translate(language, 'trackPoint.tomorrow')
          : `${pad2(parts.day)}/${pad2(parts.month)}`
  const trend = point.trend ? intensityTrendLabel(point.trend, language) : ''
  return {
    time: `${day} ${pad2(parts.hour)}:${pad2(parts.minute)}`,
    category: categoryLabel(point.category, language),
    // A forecast with no trend (its first point, or a step whose wind is missing) says
    // nothing rather than falling back to a number the reader was promised not to see.
    wind:
      !trend && point.phase !== 'forecast' && Number.isFinite(point.windKmh)
        ? formatWind(point.windKmh)
        : '',
    trend,
  }
}

/**
 * Every point worth a label, with the latest observation first.
 *
 * The current fix is the one label that should survive a collision with the forecast:
 * it says where the storm is now, while the forecast end says where it may go. The
 * remaining points stay newest-first, so the forecast end is next in line when space
 * only permits one of the two.
 */
export const trackLabelPoints = (storm: TropicalStorm | null): TrackLabelPoint[] => {
  if (!storm) return []
  const trends = forecastIntensityTrends(storm)
  const points: TrackLabelPoint[] = []
  const add = (point: StormPoint, phase: TrackPointPhase) => {
    if (!Number.isFinite(point.longitude) || !Number.isFinite(point.latitude)) return
    const trend = trends.get(point)
    points.push({
      time: point.validTime ?? point.time,
      longitude: point.longitude,
      latitude: point.latitude,
      phase,
      ...(point.category ? { category: point.category } : {}),
      ...(Number.isFinite(point.windKmh) ? { windKmh: point.windKmh } : {}),
      ...(trend ? { trend } : {}),
    })
  }
  for (const point of storm.observed ?? []) {
    add(point, point.kind === 'satellite' ? 'satellite' : 'observed')
  }
  for (const point of forecastPointsAfterObserved(storm)) {
    add(point, point.offsetHours === 0 ? 'analysis' : 'forecast')
  }
  const newestFirst = points.sort((left, right) => {
    const leftAt = Date.parse(left.time)
    const rightAt = Date.parse(right.time)
    if (Number.isNaN(leftAt) && Number.isNaN(rightAt)) return 0
    if (Number.isNaN(leftAt)) return 1
    if (Number.isNaN(rightAt)) return -1
    return rightAt - leftAt
  })
  const latestObservation = newestFirst.find(
    (point) => point.phase === 'observed' || point.phase === 'satellite',
  )
  if (!latestObservation || newestFirst[0] === latestObservation) return newestFirst
  return [
    latestObservation,
    ...newestFirst.filter((point) => point !== latestObservation),
  ]
}

/**
 * The direction away from the track, in screen coordinates, at one point.
 *
 * The tangent is taken from the neighbouring points rather than from a single segment,
 * so a bend does not send the text into the line it is describing. The caller tries the
 * opposite direction too when the first placement hits the line or the edge.
 */
export const trackLabelNormal = (
  candidate: { x: number; y: number },
  before: { x: number; y: number } | null,
  after: { x: number; y: number } | null,
): TrackLabelVector => {
  let dx = 0
  let dy = 0
  if (before && after) {
    dx = after.x - before.x
    dy = after.y - before.y
  } else if (after) {
    dx = after.x - candidate.x
    dy = after.y - candidate.y
  } else if (before) {
    dx = candidate.x - before.x
    dy = candidate.y - before.y
  }
  const length = Math.hypot(dx, dy)
  if (!length) return { x: 1, y: 0 }
  return { x: -dy / length, y: dx / length }
}

/**
 * Keep the first candidate in each patch of screen that is not already used.
 *
 * The input order is the priority order. Distances are measured on screen rather than
 * in degrees or hours, because the same track looks crowded at one zoom and sparse at
 * another.
 */
export const decimateByScreenDistance = <T>(
  candidates: readonly T[],
  position: (candidate: T) => { x: number; y: number },
  minimumDistance: number,
): T[] => {
  const kept: { candidate: T; x: number; y: number }[] = []
  for (const candidate of candidates) {
    const at = position(candidate)
    if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) continue
    if (
      kept.some(
        (other) => Math.hypot(at.x - other.x, at.y - other.y) < minimumDistance,
      )
    ) continue
    kept.push({ candidate, x: at.x, y: at.y })
  }
  return kept.map((entry) => entry.candidate)
}
