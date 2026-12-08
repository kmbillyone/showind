/**
 * Deterministic forecast tracks from other global models.
 *
 * These are comparison lines, not fields. The AIFS run remains the advisory source; the
 * guidance documents answer "what do IFS and GFS do with this same cyclone?" without
 * pretending their runs share a cycle with AIFS. A track is joined to the selected storm
 * by the canonical id the pipeline already resolved, never by proximity. The selected
 * field model may promote its own deterministic track to the primary display line.
 */

import type { StormPoint, TropicalStorm } from '../types/weather'
import {
  ensembleLongitudeShift,
  ensembleStorm,
  isEnsembleDocument,
  shiftEnsembleLongitude,
  type EnsembleDocument,
  type EnsembleStorm,
} from './ensemble'

export const DEFAULT_GUIDANCE_URL =
  'https://winddata.littleai.space/guidance/latest.json'

export const guidanceUrl = (): string =>
  import.meta.env.VITE_GUIDANCE_URL || DEFAULT_GUIDANCE_URL

export type GuidanceKind = 'deterministic' | 'authority'
/** A comparison source, or the AIFS run's own forecast track. */
export type TrackSourceKind = GuidanceKind | 'aifs'

export interface GuidanceModel {
  id: string
  label: string
  kind: GuidanceKind
  source: string
  runTime: string
  tracks: string
  /** Optional per-member tracks published beside the deterministic document. */
  ensembleTracks?: string
  stormIds: string[]
}

export interface GuidanceIndex {
  schemaVersion: 1
  generatedAt: string
  models: GuidanceModel[]
}

export interface GaleQuadrants {
  NE: number
  SE: number
  SW: number
  NW: number
}

export interface GaleRadii {
  thresholdKt: 34
  averaging: '10min'
  nativeAveraging: '1min' | '10min'
  method: string
  quadrantsNm: GaleQuadrants
}

export interface ModelTrackPoint {
  offsetHours: number
  validTime: string
  longitude: number
  latitude: number
  windKt?: number
  pressureHpa?: number
  gale?: GaleRadii
}

export interface ModelTrack {
  id: string
  name?: string
  canonicalId: string
  points: ModelTrackPoint[]
  /** Union of this storm's forecast gale polygons in the active cycle, in GeoJSON. */
  galeEnvelope?: GaleEnvelope | null
}

export interface ModelTrackDocument {
  schemaVersion: 1
  modelId: string
  modelName: string
  source: string
  runTime: string
  updatedAt: string
  tracks: ModelTrack[]
}

export interface GaleEnvelope {
  type: 'Polygon' | 'MultiPolygon'
  coordinates: number[][][] | number[][][][]
}

export interface ModelTrackSource {
  id: string
  label: string
  kind: TrackSourceKind
  source: string
  runTime: string
  /** When the guidance publisher last wrote this model's track document. */
  updatedAt?: string
  tracks: ModelTrack[]
  /** The optional member tracks that share this source's colour. */
  spread?: EnsembleDocument | null
}

export interface ActiveModelTrack {
  source: ModelTrackSource
  track: ModelTrack
  color: string
}

export interface ActiveModelSpread {
  source: ModelTrackSource
  storm: EnsembleStorm
  color: string
}

const MODEL_COLORS: Record<string, string> = {
  aifs: '#e2e8f0',
  'ifs-hres': '#f5d547',
  aigfs: '#22d3ee',
  hgefs: '#a3e635',
  gfs: '#ff8a3d',
  hko: '#38bdf8',
  jma: '#c084fc',
  jtwc: '#fb7185',
  cma: '#4ade80',
}
const FALLBACK_COLORS = [
  '#e2e8f0',
  '#f5d547',
  '#ff8a3d',
  '#38bdf8',
  '#c084fc',
  '#fb7185',
  '#4ade80',
]

export const PRIMARY_TRACK_ID = 'aifs'

export const modelTrackColor = (id: string, index = 0): string =>
  MODEL_COLORS[id] ?? FALLBACK_COLORS[index % FALLBACK_COLORS.length]

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isGaleRadii = (value: unknown): value is GaleRadii => {
  if (!value || typeof value !== 'object') return false
  const gale = value as Partial<GaleRadii>
  const quadrants = gale.quadrantsNm
  return (
    gale.thresholdKt === 34 &&
    gale.averaging === '10min' &&
    (gale.nativeAveraging === '1min' || gale.nativeAveraging === '10min') &&
    typeof gale.method === 'string' &&
    Boolean(quadrants) &&
    typeof quadrants === 'object' &&
    (['NE', 'SE', 'SW', 'NW'] as const).every((key) =>
      isFiniteNumber((quadrants as Partial<GaleQuadrants>)[key]),
    )
  )
}

const isRing = (value: unknown): value is number[][] =>
  Array.isArray(value) &&
  value.length >= 4 &&
  value.every(
    (point) =>
      Array.isArray(point) &&
      point.length >= 2 &&
      isFiniteNumber(point[0]) &&
      isFiniteNumber(point[1]),
  )

const isGaleEnvelope = (value: unknown): value is GaleEnvelope => {
  if (!value || typeof value !== 'object') return false
  const envelope = value as Partial<GaleEnvelope>
  if (!Array.isArray(envelope.coordinates)) return false
  if (envelope.type === 'Polygon') {
    return (envelope.coordinates as unknown[]).every(isRing)
  }
  if (envelope.type === 'MultiPolygon') {
    return (envelope.coordinates as unknown[]).every(
      (polygon) => Array.isArray(polygon) && polygon.every(isRing),
    )
  }
  return false
}

const isPoint = (value: unknown): value is ModelTrackPoint => {
  if (!value || typeof value !== 'object') return false
  const point = value as Partial<ModelTrackPoint>
  return (
    isFiniteNumber(point.offsetHours) &&
    typeof point.validTime === 'string' &&
    isFiniteNumber(point.longitude) &&
    isFiniteNumber(point.latitude) &&
    (point.gale === undefined || isGaleRadii(point.gale))
  )
}

const isTrack = (value: unknown): value is ModelTrack => {
  if (!value || typeof value !== 'object') return false
  const track = value as Partial<ModelTrack>
  return (
    typeof track.id === 'string' &&
    typeof track.canonicalId === 'string' &&
    track.canonicalId.length > 0 &&
    Array.isArray(track.points) &&
    track.points.length > 0 &&
    track.points.every(isPoint) &&
    (track.galeEnvelope === undefined ||
      track.galeEnvelope === null ||
      isGaleEnvelope(track.galeEnvelope))
  )
}

export const isGuidanceIndex = (value: unknown): value is GuidanceIndex => {
  if (!value || typeof value !== 'object') return false
  const index = value as Partial<GuidanceIndex>
  return (
    index.schemaVersion === 1 &&
    typeof index.generatedAt === 'string' &&
    Array.isArray(index.models) &&
    index.models.every(
      (model) =>
        model &&
        typeof model.id === 'string' &&
        typeof model.label === 'string' &&
        (model.kind === 'deterministic' || model.kind === 'authority') &&
        typeof model.source === 'string' &&
        typeof model.runTime === 'string' &&
        typeof model.tracks === 'string' &&
        (model.ensembleTracks === undefined ||
          typeof model.ensembleTracks === 'string') &&
        Array.isArray(model.stormIds) &&
        model.stormIds.every((id) => typeof id === 'string'),
    )
  )
}

export const isModelTrackDocument = (value: unknown): value is ModelTrackDocument => {
  if (!value || typeof value !== 'object') return false
  const document = value as Partial<ModelTrackDocument>
  return (
    document.schemaVersion === 1 &&
    typeof document.modelId === 'string' &&
    typeof document.modelName === 'string' &&
    typeof document.source === 'string' &&
    typeof document.runTime === 'string' &&
    typeof document.updatedAt === 'string' &&
    Array.isArray(document.tracks) &&
    document.tracks.every(isTrack)
  )
}

const resolveUrl = (base: string, relative: string): string => {
  try {
    return new URL(relative, new URL(base, window.location.href)).toString()
  } catch {
    return relative
  }
}

let guidancePromise: Promise<ModelTrackSource[]> | null = null

/**
 * One optional ensemble document beside a model's deterministic tracks.
 *
 * A failed fetch, a malformed document or a document from a different cycle is
 * "this source has no spread", not a failed guidance load. The cycle check matters:
 * the index can still name yesterday's spread while today's deterministic run has
 * already arrived, and drawing the two together would put two different times on one
 * map.
 */
const loadSpread = async (
  indexUrl: string,
  relative: string,
  runTime: string,
  signal?: AbortSignal,
): Promise<EnsembleDocument | null> => {
  try {
    const response = await fetch(resolveUrl(indexUrl, relative), {
      signal,
      cache: 'no-store',
    })
    if (!response.ok) return null
    const value = await response.json()
    if (!isEnsembleDocument(value) || value.runTime !== runTime) return null
    return value
  } catch {
    return null
  }
}

/**
 * Load the index and every model document it names.
 *
 * Failure is quiet and per-model: a missing GFS document leaves the IFS line usable, and
 * a missing guidance host leaves the primary forecast untouched. The app treats an empty
 * list as "no comparison tracks", not as an error.
 */
export const loadGuidance = (signal?: AbortSignal): Promise<ModelTrackSource[]> => {
  if (guidancePromise) return guidancePromise
  const indexUrl = guidanceUrl()
  guidancePromise = (async () => {
    try {
      const response = await fetch(indexUrl, { signal, cache: 'no-store' })
      if (!response.ok) return []
      const index = await response.json()
      if (!isGuidanceIndex(index)) return []
      const sources = await Promise.all(
        index.models.map(async (model): Promise<ModelTrackSource | null> => {
          try {
            const spreadPromise = model.ensembleTracks
              ? loadSpread(indexUrl, model.ensembleTracks, model.runTime, signal)
              : Promise.resolve(null)
            const documentUrl = resolveUrl(indexUrl, model.tracks)
            const documentResponse = await fetch(documentUrl, {
              signal,
              cache: 'no-store',
            })
            if (!documentResponse.ok) return null
            const document = await documentResponse.json()
            if (!isModelTrackDocument(document)) return null
            const spread = await spreadPromise
            return {
              id: model.id,
              label: model.label,
              kind: model.kind,
              source: model.source,
              runTime: model.runTime,
              // The model document's own updatedAt is rewritten every guidance pass,
              // but an unchanged track can keep the same byte length and be skipped as
              // an immutable object. The index is the mutable pointer that always
              // advances, so use its generatedAt for the site-update time.
              updatedAt: index.generatedAt,
              tracks: document.tracks,
              ...(spread ? { spread } : {}),
            } satisfies ModelTrackSource
          } catch {
            return null
          }
        }),
      )
      return sources.filter((source): source is ModelTrackSource => source !== null)
    } catch {
      return []
    }
  })()
  // A failed or empty index is not cached for the session; a later refresh can retry.
  void guidancePromise.then((sources) => {
    if (sources.length === 0) guidancePromise = null
  })
  return guidancePromise
}

const identityDigits = (value: string | undefined): string =>
  (value ?? '').replace(/\D/g, '').replace(/^0+/, '')

const identityName = (value: string | undefined): string =>
  (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

const trackMatchesStorm = (track: ModelTrack, storm: TropicalStorm): boolean => {
  if (storm.canonicalId && track.canonicalId === storm.canonicalId) return true
  // Older AIFS runs predate the canonical registry. The model's own id is still a
  // reliable join for IFS (the tracker id is shared); the ATCF number is reliable for
  // GFS/JTWC; the international number joins JMA/CMA; and the name joins HKO.
  if (track.id === storm.id) return true
  // The registry's internal aliases are the most direct joins for authority tracks:
  // JMA's live id is TC2638 before a typhoon number exists, and JTWC's ATCF id is
  // wp312026 even when its displayed number changes.
  const stormJma = identityName(storm.jmaTrackId)
  if (stormJma && stormJma === identityName(track.id)) return true
  const stormJtwcTrack = identityName(storm.jtwcTrackId)
  if (stormJtwcTrack && stormJtwcTrack === identityName(track.id)) return true
  const stormJtwc = identityDigits(storm.jtwcNumber)
  const trackJtwc = /^(\d+)[A-Z]+$/i.exec(track.id)?.[1]
  if (stormJtwc && trackJtwc && stormJtwc === identityDigits(trackJtwc)) return true
  const stormInternational = identityDigits(storm.internationalNumber)
  const trackInternational = /^(?:TC)?(\d+)$/i.exec(track.id)?.[1]
  if (
    stormInternational &&
    trackInternational &&
    stormInternational === identityDigits(trackInternational)
  ) {
    return true
  }
  const stormHko = identityDigits(storm.hkoTrackId)
  if (stormHko && stormHko === identityDigits(track.id)) return true
  const stormName = identityName(storm.name)
  return Boolean(stormName && stormName === identityName(track.name))
}

/** The active comparison tracks for one storm, joined by identity. */
export const modelTracksForStorm = (
  sources: readonly ModelTrackSource[],
  storm: TropicalStorm | null,
): ActiveModelTrack[] => {
  if (!storm) return []
  return sources.flatMap((source, sourceIndex) =>
    source.tracks
      .filter((track) => trackMatchesStorm(track, storm))
      .map((track) => ({
        source,
        track,
        color: modelTrackColor(source.id, sourceIndex),
      })),
  )
}

/**
 * The member tracks belonging to the active comparison sources.
 *
 * The spread is the source's own document, so a model can be on screen without one:
 * a failed GEFS fetch leaves the orange deterministic line and no orange spaghetti.
 * The colour comes from the active track list rather than being recomputed, which is
 * what keeps a member line and its deterministic line the same colour.
 */
export const modelSpreadsForTracks = (
  tracks: readonly ActiveModelTrack[],
  storm: TropicalStorm | null,
): ActiveModelSpread[] => {
  if (!storm) return []
  return tracks.flatMap(({ source, track, color }) => {
    // The track's own canonical id is the one the guidance publisher resolved.
    // Preferring it keeps the spread joined on legacy runs whose storm record has no
    // canonical id yet.
    const spread = ensembleStorm(
      source.spread,
      storm.id,
      track.canonicalId || storm.canonicalId,
    )
    return spread ? [{ source, storm: spread, color }] : []
  })
}

/**
 * The selected model's forecast as the primary track source.
 *
 * The tracks layer treats every source the same way, including the primary forecast.
 * Building this from the displayed storm's model points, rather than reusing the normal
 * storm-track layers, is what lets the primary line take the comparison layer's dashed
 * style without changing how it is drawn everywhere else.
 */
export const primaryTrackSource = (
  storm: TropicalStorm | null,
  runTime?: string,
  sourceLabel?: string,
  spread?: EnsembleDocument | null,
  options: { label?: string; kind?: TrackSourceKind } = {},
): ModelTrackSource | null => {
  if (!storm) return null
  const points = storm.points.flatMap((point) => {
    const validTime = point.validTime ?? point.time
    if (
      !Number.isFinite(point.offsetHours) ||
      !Number.isFinite(point.longitude) ||
      !Number.isFinite(point.latitude) ||
      typeof validTime !== 'string' ||
      point.kind === 'observed'
    ) {
      return []
    }
    return [{
      offsetHours: point.offsetHours,
      validTime,
      longitude: point.longitude,
      latitude: point.latitude,
      ...(point.windKmh === undefined ? {} : { windKt: point.windKmh / 1.852 }),
      ...(point.pressure === undefined ? {} : { pressureHpa: point.pressure }),
    }]
  })
  if (points.length < 2) return null
  return {
    id: PRIMARY_TRACK_ID,
    label: options.label ?? 'ECMWF AIFS',
    kind: options.kind ?? 'aifs',
    source: sourceLabel || 'AIFS',
    runTime: runTime || '',
    tracks: [{
      id: storm.id,
      name: storm.name,
      canonicalId: storm.canonicalId || storm.id,
      points,
    }],
    ...(spread ? { spread } : {}),
  }
}

/**
 * The selected storm's forecast points replaced by one model's deterministic track.
 *
 * Used by the map when a field model is not AIFS. The advisory and agency observations
 * stay on the AIFS storm; only the model forecast line and the position it implies move
 * with the selected field source.
 */
export const stormWithModelTrack = (
  storm: TropicalStorm | null,
  source: ModelTrackSource | null,
): TropicalStorm | null => {
  if (!storm || !source) return storm
  const active = modelTracksForStorm([source], storm)[0]
  if (!active || active.track.points.length < 2) return storm
  const points: StormPoint[] = active.track.points.map((point) => ({
    offsetHours: point.offsetHours,
    time: point.validTime,
    validTime: point.validTime,
    longitude: point.longitude,
    latitude: point.latitude,
    ...(point.windKt === undefined ? {} : { windKmh: point.windKt * 1.852 }),
    ...(point.pressureHpa === undefined ? {} : { pressure: point.pressureHpa }),
    kind: 'forecast',
  }))
  return { ...storm, points }
}

/**
 * Every member of every active comparison source as one line feature.
 *
 * Each storm is shifted as a whole, exactly as the AIFS ensemble member layer does:
 * a member crossing the antimeridian is a sequence, not two independent places, and
 * folding it point by point would draw a line across the whole world.
 */
export const modelSpreadGeoJson = (spreads: readonly ActiveModelSpread[]) => ({
  type: 'FeatureCollection' as const,
  features: spreads.flatMap(({ source, storm, color }) => {
    const shift = ensembleLongitudeShift(storm)
    return storm.members
      .filter((member) => member.points.length >= 2)
      .map((member) => ({
        type: 'Feature' as const,
        properties: {
          model: source.id,
          label: source.label,
          color,
          member: member.number,
          ensembleType: member.type,
        },
        geometry: {
          type: 'LineString' as const,
          coordinates: member.points.map(([, longitude, latitude]) => [
            shiftEnsembleLongitude(longitude, shift),
            latitude,
          ]),
        },
      }))
  }),
})

/** The comparison tracks as one GeoJSON collection, ready for a MapLibre line layer. */
export const modelTrackGeoJson = (tracks: readonly ActiveModelTrack[]) => ({
  type: 'FeatureCollection' as const,
  features: tracks
    .filter(({ track }) => track.points.length >= 2)
    .map(({ source, track, color }) => ({
      type: 'Feature' as const,
      properties: {
        model: source.id,
        label: source.label,
        kind: source.kind,
        color,
        runTime: source.runTime,
      },
      geometry: {
        type: 'LineString' as const,
        coordinates: track.points.reduce<[number, number][]>((coordinates, point) => {
          let longitude = point.longitude
          const previous = coordinates[coordinates.length - 1]?.[0]
          if (previous !== undefined) {
            while (longitude - previous > 180) longitude -= 360
            while (longitude - previous < -180) longitude += 360
          }
          coordinates.push([longitude, point.latitude])
          return coordinates
        }, []),
      },
    })),
})
