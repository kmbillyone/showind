import type { Advisory, AdvisoryRendered } from './advisory'
import { advisoryReport } from './advisory'
import type { AuthorityObservation, StormPoint, SatelliteFix, TropicalStorm } from '../types/weather'

/**
 * The advisory's latest authority fix, as a track point.
 *
 * The sync clips an agency track at the model run time, but the advisory is issued later and
 * quotes a newer fix. The map's black past line and the advisory then end at different hours,
 * which reads as a stale track. The pipeline publishes the fix in `advisory.current`; older
 * packets only have the prose report, so the position is parsed from its current section as
 * a fallback. Both paths are guarded and return nothing rather than a guessed position.
 */
const wrapLongitude = (longitude: number): number =>
  ((((longitude + 180) % 360) + 360) % 360) - 180

const finite = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const parseCoordinate = (text: string): { latitude: number; longitude: number } | null => {
  const chinese = /北緯\s*([0-9]+(?:\.[0-9]+)?)\s*度\s*[、,，]?\s*東經\s*([0-9]+(?:\.[0-9]+)?)\s*度/.exec(text)
  if (chinese) {
    const latitude = Number(chinese[1])
    const longitude = Number(chinese[2])
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) return { latitude, longitude }
  }
  const english = /at\s+([0-9]+(?:\.[0-9]+)?)\s*°?\s*N[,\s]+([0-9]+(?:\.[0-9]+)?)\s*°?\s*E/i.exec(text)
  if (english) {
    const latitude = Number(english[1])
    const longitude = Number(english[2])
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) return { latitude, longitude }
  }
  return null
}

const parseWind = (text: string): number | undefined => {
  const chinese = /持續風速為每小時\s*([0-9]+(?:\.[0-9]+)?)\s*公里/.exec(text)
  if (chinese) return Number(chinese[1])
  const english = /([0-9]+(?:\.[0-9]+)?)\s*km\/h/i.exec(text)
  return english ? Number(english[1]) : undefined
}

const parsePressure = (text: string): number | undefined => {
  const chinese = /中心氣壓\s*([0-9]+(?:\.[0-9]+)?)\s*百帕/.exec(text)
  if (chinese) return Number(chinese[1])
  const english = /central pressure[^0-9]*([0-9]+(?:\.[0-9]+)?)\s*hPa/i.exec(text)
  return english ? Number(english[1]) : undefined
}

const currentSectionText = (report: AdvisoryRendered): string =>
  report.sections?.find((section) => section.id === 'current')?.text ?? report.text

const reportCurrentFix = (
  advisory: Advisory,
  locale: string,
): StormPoint | null => {
  const report = advisoryReport(advisory, locale)
  if (!report) return null
  const text = currentSectionText(report)
  const coordinate = parseCoordinate(text)
  const time = report.issuedIso ?? null
  if (!coordinate || !time) return null
  const windKmh = parseWind(text)
  const pressure = parsePressure(text)
  return {
    offsetHours: 0,
    time,
    validTime: time,
    longitude: wrapLongitude(coordinate.longitude),
    latitude: coordinate.latitude,
    ...(windKmh === undefined ? {} : { windKmh }),
    ...(pressure === undefined ? {} : { pressure }),
    ...(advisory.source ? { source: advisory.source } : {}),
    kind: 'observed',
  }
}

export const advisoryCurrentFix = (
  advisory: Advisory | null,
  locale: string,
): StormPoint | null => {
  if (!advisory) return null
  const current = advisory.current
  const time = typeof current?.time === 'string' ? current.time : null
  const latitude = finite(current?.latitude)
  const longitude = finite(current?.longitude)
  if (time && latitude !== undefined && longitude !== undefined) {
    const windKmh = finite(current?.windKmh)
    const pressure = finite(current?.pressureHpa)
    return {
      offsetHours: 0,
      time,
      validTime: time,
      longitude: wrapLongitude(longitude),
      latitude,
      ...(windKmh === undefined ? {} : { windKmh }),
      ...(pressure === undefined ? {} : { pressure }),
      ...(typeof current?.category === 'string' && current.category
        ? { category: current.category }
        : {}),
      ...(typeof current?.source === 'string' && current.source ? { source: current.source } : {}),
      kind: 'observed',
    }
  }
  return reportCurrentFix(advisory, locale)
}

const pointFromAuthority = (current: AuthorityObservation): StormPoint | null => {
  const latitude = finite(current.latitude)
  const longitude = finite(current.longitude)
  if (!current.time || latitude === undefined || longitude === undefined) return null
  return {
    offsetHours: 0,
    time: current.time,
    validTime: current.time,
    longitude: wrapLongitude(longitude),
    latitude,
    ...(current.windKmh === undefined ? {} : { windKmh: current.windKmh }),
    ...(current.pressureHpa === undefined ? {} : { pressure: current.pressureHpa }),
    ...(current.category === undefined ? {} : { category: current.category }),
    ...(current.source === undefined ? {} : { source: current.source }),
    kind: 'observed',
  }
}

const authorityFromPoint = (point: StormPoint): AuthorityObservation => ({
  time: point.time,
  latitude: point.latitude,
  longitude: point.longitude,
  ...(point.category === undefined ? {} : { category: point.category }),
  ...(point.windKmh === undefined ? {} : { windKmh: point.windKmh }),
  ...(point.pressure === undefined ? {} : { pressureHpa: point.pressure }),
  ...(point.source === undefined ? {} : { source: point.source }),
})

/**
 * The selected storm with its observed track extended to the advisory's latest fix.
 *
 * Existing observations are kept as they are. The authority's `observedCurrent` is added
 * when it has a position, and the advisory fix is added when it is newer; both are deduped
 * by time. The result is a new storm object, so the forecast points and every other field
 * are untouched.
 */
export const withAdvisoryObserved = (
  storm: TropicalStorm | null,
  advisory: Advisory | null,
  locale: string,
): TropicalStorm | null => {
  if (!storm || !advisory) return storm
  const currentFix = advisoryCurrentFix(advisory, locale)
  // No advisory current means there is nothing to reconcile: leave the agency's track
  // exactly as the sync published it.
  if (!currentFix) return storm
  const observed = [...(storm.observed ?? [])]
  const authorityPoint = storm.observedCurrent ? pointFromAuthority(storm.observedCurrent) : null
  const byTime = new Map(observed.map((point) => [point.time, point]))
  for (const point of [authorityPoint, currentFix]) {
    if (point && !byTime.has(point.time)) byTime.set(point.time, point)
  }
  const merged = [...byTime.values()].sort((left, right) => Date.parse(left.time) - Date.parse(right.time))
  const latest = currentFix ?? authorityPoint
  const observedCurrent =
    latest && (!storm.observedCurrent || Date.parse(latest.time) >= Date.parse(storm.observedCurrent.time))
      ? authorityFromPoint(latest)
      : storm.observedCurrent
  return {
    ...storm,
    observed: merged,
    ...(observedCurrent ? { observedCurrent } : {}),
  }
}

/**
 * Add the satellite worker's fix to the observed line when it is genuinely newer.
 *
 * The fix is supplementary: it never replaces the official `observedCurrent`, and it
 * is only drawn when the model has a forecast point after it, so the dotted line has
 * somewhere to go. The point is tagged `satellite` for the map's marker and popup.
 */
export const withSatelliteObserved = (
  storm: TropicalStorm | null,
  fix: SatelliteFix | null,
): TropicalStorm | null => {
  if (!storm || !fix) return storm
  const at = Date.parse(fix.time)
  if (!Number.isFinite(at)) return storm
  if (!Number.isFinite(fix.latitude) || !Number.isFinite(fix.longitude)) return storm
  const observed = [...(storm.observed ?? [])]
  const lastObserved = observed.reduce(
    (latest, point) => Math.max(latest, Date.parse(point.validTime ?? point.time)),
    Number.NEGATIVE_INFINITY,
  )
  if (Number.isFinite(lastObserved) && at <= lastObserved) return storm
  const firstForecastAfter = [...storm.points]
    .sort((left, right) => left.offsetHours - right.offsetHours)
    .find((point) => Date.parse(point.validTime ?? point.time) > at)
  if (!firstForecastAfter) return storm
  const point: StormPoint = {
    offsetHours: 0,
    time: fix.time,
    validTime: fix.time,
    longitude: wrapLongitude(fix.longitude),
    latitude: fix.latitude,
    kind: 'satellite',
    ...(fix.sourceLabel || fix.source ? { source: fix.sourceLabel ?? fix.source } : {}),
  }
  return {
    ...storm,
    observed: [...observed, point].sort(
      (left, right) => Date.parse(left.validTime ?? left.time) - Date.parse(right.validTime ?? right.time),
    ),
  }
}
