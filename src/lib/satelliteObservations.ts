import type { Advisory } from './advisory'
import type {
  SatelliteFix,
  SatelliteObservation,
} from '../types/weather'
import { satelliteProduct, type SatelliteProduct } from './satellite'

const finite = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined

const normalizeFix = (value: unknown): SatelliteFix | undefined => {
  if (!value || typeof value !== 'object') return undefined
  const fix = value as Record<string, unknown>
  const time = text(fix.time)
  const latitude = finite(fix.latitude)
  const longitude = finite(fix.longitude)
  if (!time || latitude === undefined || longitude === undefined) return undefined
  return {
    time,
    latitude,
    longitude,
    ...(text(fix.source) ? { source: text(fix.source) } : {}),
    ...(text(fix.sourceLabel) ? { sourceLabel: text(fix.sourceLabel) } : {}),
    ...(text(fix.method) ? { method: text(fix.method) } : {}),
    ...(text(fix.confidence) ? { confidence: text(fix.confidence) } : {}),
  }
}

const normalizeObservation = (
  stormId: string,
  value: unknown,
): SatelliteObservation | null => {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>
  const observedAt = text(entry.observedAt)
  const metrics = entry.metrics
  if (!observedAt || !metrics || typeof metrics !== 'object') return null
  if (Number.isNaN(Date.parse(observedAt))) return null
  const note = entry.note && typeof entry.note === 'object'
    ? (entry.note as Record<string, unknown>)
    : null
  const noteMetadata =
    note?.metadata && typeof note.metadata === 'object'
      ? (note.metadata as Record<string, unknown>)
      : undefined
  const timing =
    entry.timing && typeof entry.timing === 'object'
      ? (entry.timing as Record<string, unknown>)
      : undefined
  return {
    stormId: text(entry.stormId) ?? stormId,
    observedAt,
    ...(text(entry.source) ? { source: text(entry.source) } : {}),
    ...(text(entry.authorityTime) ? { authorityTime: text(entry.authorityTime) } : {}),
    ...(finite(entry.timeGapMinutes) === undefined
      ? {}
      : { timeGapMinutes: finite(entry.timeGapMinutes) }),
    metrics: metrics as SatelliteObservation['metrics'],
    ...(note
      ? {
          note: {
            ...(text(note.product) ? { product: text(note.product) } : {}),
            ...(text(note.layerKey) ? { layerKey: text(note.layerKey) } : {}),
            ...(Array.isArray(note.sources)
              ? { sources: note.sources.filter((source): source is string => typeof source === 'string') }
              : {}),
            ...(note.texts && typeof note.texts === 'object'
              ? { texts: note.texts as Record<string, string> }
              : {}),
            ...(noteMetadata ? { metadata: noteMetadata } : {}),
          },
        }
      : {}),
    ...(timing ? { timing } : {}),
    ...(normalizeFix(entry.fix) ? { fix: normalizeFix(entry.fix) } : {}),
  }
}

export const normalizeSatelliteObservations = (value: unknown): SatelliteObservation[] => {
  if (!value || typeof value !== 'object') return []
  const observations = (value as { observations?: unknown }).observations
  if (!observations || typeof observations !== 'object' || Array.isArray(observations)) return []
  return Object.entries(observations as Record<string, unknown>)
    .map(([stormId, entry]) => normalizeObservation(stormId, entry))
    .filter((entry): entry is SatelliteObservation => entry !== null)
    .sort((left, right) => Date.parse(left.observedAt) - Date.parse(right.observedAt))
}

const observationIds = (
  storm: { id?: string } | null,
  advisory: Advisory | null,
): Set<string> => {
  const ids = new Set<string>()
  if (storm?.id) ids.add(storm.id)
  if (advisory?.storm.id) ids.add(advisory.storm.id)
  return ids
}

export const satelliteObservationForStorm = (
  observations: readonly SatelliteObservation[],
  storm: { id?: string } | null,
  advisory: Advisory | null,
): SatelliteObservation | null => {
  const ids = observationIds(storm, advisory)
  let best: SatelliteObservation | null = null
  for (const observation of observations) {
    if (!ids.has(observation.stormId)) continue
    if (best === null || Date.parse(observation.observedAt) > Date.parse(best.observedAt)) {
      best = observation
    }
  }
  return best
}

/**
 * The fix carried by an observation, or a high-confidence eye fallback.
 *
 * The worker writes the fix explicitly. Older documents or a worker that only emitted
 * metrics still have a usable centre when the eye is clear and confident.
 */
export const satelliteFixForObservation = (
  observation: SatelliteObservation | null,
): SatelliteFix | null => {
  if (!observation) return null
  if (observation.fix) return observation.fix
  const eye = observation.metrics.eye
  if (!eye || (eye.state !== 'clear' && eye.state !== 'ragged')) return null
  if ((eye.confidence ?? 0) < 0.55) return null
  const latitude = finite(eye.latitude)
  const longitude = finite(eye.longitude)
  if (latitude === undefined || longitude === undefined) return null
  return {
    time: observation.observedAt,
    latitude,
    longitude,
    source: 'satellite-b13',
    sourceLabel: observation.source ?? 'Satellite analysis',
    confidence: (eye.confidence ?? 0) >= 0.8 ? 'high' : 'medium',
  }
}

/** The IR product that matches the analysis source, for the annotated inset. */
export const satelliteProductForObservation = (
  observation: SatelliteObservation | null,
): SatelliteProduct | null => {
  if (!observation) return null
  const source = (observation.source ?? observation.metrics.rawSource ?? '').toLowerCase()
  if (source.includes('goes-19') || source.includes('goes-east')) return satelliteProduct('goes-east-ir')
  if (source.includes('goes-18') || source.includes('goes-west')) return satelliteProduct('goes-west-ir')
  return satelliteProduct('himawari-ir')
}
