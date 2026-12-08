import type { RidgeDocument, SteeringDocument, TroughDocument } from '../lib/forecast'
import type { FlowDocument, FlowGrid } from '../lib/flowField'
import type { SteeringFields } from '../lib/steeringFlow'
import type { Advisory } from '../lib/advisory'
import type { EnsembleDocument } from '../lib/ensemble'
import type { ContourCollection, ContourDocument } from '../lib/contours'
import type { WindAlignment } from '../lib/windAlignment'
import type { EnvironmentDocument } from '../lib/environment'
import type { ModelTrackSource } from '../lib/guidance'

export type BackendMode = 'webgpu' | 'webgl2' | 'unavailable'

export type ParticleState = 'active' | 'retiring' | 'dormant'

export interface WindVector {
  u: number
  v: number
}

export interface ForecastFrame {
  offsetHours: number
  validTime: string
  label: string
}

/** One raw satellite image saved beside a historical or live advisory. */
export interface SatelliteEvidenceImage {
  url: string
  role?: string
  observedAt?: string
  source?: string
  bounds?: { west: number; south: number; east: number; north: number }
  width?: number
  height?: number
  temperatureRangeK?: [number, number]
}

/** The local historical-case context attached to a replayed forecast. */
export interface HistoricalReplay {
  slotId: string
  label: string
  storm?: string
  init: string
  hours: number
  openingOffsetHours: number
  asOf: string
  components?: Record<string, unknown>
}

/** One prepared slot in the local historical index. */
export interface HistoricalSlot extends HistoricalReplay {
  createdAt?: string
  builtAt?: string
  sizeBytes?: number
  profile?: string
}

export interface ForecastData {
  model: string
  sourceLabel: string
  updatedAt: string
  runTime?: string
  /** The resolved manifest URL for this run, used to resolve relative evidence images. */
  manifestUrl?: string
  /** Present only when the app is showing a local historical case slot. */
  replay?: HistoricalReplay
  /** The field source, when it is not the primary run. */
  fieldModelId?: string
  /** The field run's initialization time, used to invalidate sampled grids. */
  fieldRunTime?: string
  /** When the selected field model's manifest was published. */
  fieldUpdatedAt?: string
  frames: ForecastFrame[]
  sample: (
    longitude: number,
    latitude: number,
    offsetHours: number,
    alignment?: WindAlignment | null,
  ) => WindVector
  isDemo: boolean
  /** Fields beyond the wind, offered for selection and fetched on demand. */
  availableFields: string[]
  /**
   * Fetch one frame of one field, and report whether it is now resident.
   *
   * A field is fetched a position at a time rather than in one go: at 25 frames a field
   * is 50MB, and a reader who opens the map at one position has no use for the rest.
   */
  loadFieldAt: (name: string, offsetHours: number) => Promise<boolean>
  /** Fetch every position of a field, for the playback prefetcher. */
  loadField: (name: string, options?: { signal?: AbortSignal }) => Promise<boolean>
  /**
   * Abort a field's in-flight fetches. Called when the reader picks a different layer, so
   * that cycling through several fetches only the one that was finally chosen.
   */
  cancelField: (name: string) => void
  /** Whether one position of a field is resident, rather than whether all of it is. */
  hasFieldAt: (name: string, offsetHours: number) => boolean
  /**
   * Whether the last attempt to fetch one position failed.
   *
   * Separate from the absence `hasFieldAt` already reports, because absence has two
   * very different causes and the reader can only be told what to do about one of them.
   * A frame that has not been asked for yet is not a problem; a frame that was asked for
   * and came back 404 will never come back on its own, and the map needs to say so rather
   * than sitting on a blank field looking like it is still thinking.
   */
  fieldFailedAt: (name: string, offsetHours: number) => boolean
  /**
   * Whether a resident frame is entirely missing data.
   *
   * True for the six-hour rain windows at step zero, where no block has elapsed yet and
   * the honest value is missing rather than zero. A layer that draws nothing and says
   * nothing is indistinguishable from a broken one.
   */
  fieldIsEmptyAt: (name: string, offsetHours: number) => boolean
  /** Fetch one position again after it failed, clearing the failure first. */
  retryFieldAt: (name: string, offsetHours: number) => Promise<boolean>
  /** The offsets the run declares, for a prefetcher walking the field forward. */
  fieldOffsets: number[]
  sampleField: (name: string, longitude: number, latitude: number, offsetHours: number) => number
  ridges: RidgeDocument | null
  /**
   * Fetch the ridge axes when a height layer is first selected.
   *
   * The document is a large JSON payload used only by the height-field overlays, so it
   * is not part of the opening load. Repeated calls share one request.
   */
  loadRidges: () => Promise<RidgeDocument | null>
  /** Precomputed trough axes, or null when this run has none. */
  troughs: TroughDocument | null
  /** Fetch the trough axes on the same terms as `loadRidges`. */
  loadTroughs: () => Promise<TroughDocument | null>
  /**
   * Precomputed contour geometry for this run, or null when it has none.
   *
   * The index is optional. A run published before the product existed, and one whose
   * contour generation failed, deliberately publishes without it; the layer then draws
   * nothing. The per-frame files are fetched on demand by `loadContoursAt`.
   */
  contours: ContourDocument | null
  /**
   * Fetch one field's contour geometry for one lead time.
   *
   * Resolves null when the run has no geometry for that field/hour or the file could
   * not be read. The caller draws no contours in that case. Successful files are cached,
   * so scrubbing back to an hour costs no request.
   */
  loadContoursAt: (field: string, offsetHours: number) => Promise<ContourCollection | null>
  /** The contour geometry already fetched for a field and hour, or null. */
  contoursAt: (field: string, offsetHours: number) => ContourCollection | null
  /**
   * The steering field, or null when the run wrote none.
   *
   * Null means the steering layers have nothing to draw, not that anything failed: a run
   * only gets one when the model sent the level winds a band is made of.
   */
  steering: SteeringDocument | null
  /**
   * The per-member ensemble tracks, or null when the run has none.
   *
   * Null is the normal case for a run published before the ensemble existed, and for
   * one whose ensemble fetch failed: the strike-probability layer and the member
   * tracks then have nothing to draw, and every other layer is unaffected.
   */
  ensemble: EnsembleDocument | null
  /**
   * Fetch one lead time's steering bands.
   *
   * The bands are one int16 file per hour, fetched when a steering layer needs that hour
   * rather than with the document: the document alone is a few kilobytes, and the fields it
   * used to carry were 4.25MB that every open paid for a layer most readers never switch on.
   * Resolves false for a run whose fields ride inline in the document instead, and for one
   * that has no steering at all.
   */
  loadSteeringAt: (offsetHours: number) => Promise<boolean>
  /** The bands for a lead time, or null while they are still being fetched. */
  steeringFieldsAt: (offsetHours: number) => SteeringFields | null
  /**
   * The outflow/inflow flow index, or null when the run wrote none.
   *
   * One file per level and lead time; its absence means the four divergence
   * layers have nothing to draw, not that the run failed.
   */
  flow: FlowDocument | null
  /**
   * Fetch one level's flow at one lead time.
   *
   * The reader fetches only the hour on screen, so a timeline scrub costs about
   * 100 kB per step rather than the whole run.
   */
  loadFlowAt: (level: number, offsetHours: number) => Promise<boolean>
  /** The decoded flow grid for a level and hour, or null while it is being fetched. */
  flowFieldsAt: (level: number, offsetHours: number) => FlowGrid | null
  /**
   * The per-step advisory, present whenever the run has one. It is written by code
   * from the packet rather than by a model, so it is there whether or not a
   * model was ever asked.
   */
  advisory: Advisory | null
  /**
   * Every named storm's advisory, when the run covers more than the default one.
   *
   * Read alongside the singular form, which stays the primary for anything that only
   * knows about one. Old packets have no list, and the list is never required for the
   * primary to work -- it only lets a selected storm show its own advisory instead of
   * none when the packet was not built about it.
   */
  advisories: Advisory[]
  /**
   * The centre the model detected at the start of the run. The advisory is written
   * about this system, so it is what a track is compared against when the pipeline
   * could not carry an international number through to the tracks file.
   */
  detectedCentre: { longitude: number; latitude: number } | null
  /**
   * When the platform first read each agency fix, keyed by source and then by the
   * fix's valid time. HKO/JMA/JTWC publish a valid time, not a received time; this is
   * the moment the authority snapshot or packet refresh first saw that exact fix.
   */
  authorityFirstSeen?: Record<string, Record<string, string>>
  /**
   * Latest independent satellite observations, one per storm. These are written by
   * the satellite worker rather than the AIFS publication path, so they can be newer
   * than the advisory's official current section.
   *
   * Empty until ``loadSatelliteObservations`` is called: the document is not part of
   * the opening wind view and is fetched when the satellite layer, inset, tour or the
   * data-updates page needs it.
   */
  satelliteObservations: SatelliteObservation[]
  /** Fetch the satellite observation document on demand, once. */
  loadSatelliteObservations: () => Promise<SatelliteObservation[]>
  /**
   * When the satellite worker last wrote the observations document.
   *
   * This is later than the observation's own valid time: the image may be from 09:19
   * while the worker refreshed the document at 09:50.
   */
  satelliteUpdatedAt?: string
  /**
   * The structured AI environment advisory, when the run has one.
   *
   * The packet carries the rendered paragraph; this document carries the key steps,
   * factors and environmental causes the guided tour uses. It is optional.
   */
  environment: EnvironmentDocument | null
  /**
   * Deterministic tracks beside the primary run: the selected field model's own track
   * when it publishes one, plus comparison sources from guidance.
   *
   * Empty is the normal state for a run whose guidance publication has not happened yet,
   * and for a model with no track for the selected storm. It is never an error.
   */
  modelTracks: ModelTrackSource[]
}

export interface ForecastLoadResult {
  forecast: ForecastData
  storms: TropicalStorm[]
  warning?: string
}

export interface WindProbePoint {
  longitude: number
  latitude: number
  pinned: boolean
  /**
   * Where the click landed on screen, in pixels from the map container's top left.
   *
   * Carried with the point rather than projected again by the reader, because the projection
   * is the map's: redoing it outside is a second implementation of the same transform, and
   * the callout's dot has to sit exactly on the pixel that was clicked. A dot a few pixels
   * off the place the reader pointed at is worse than no dot.
   */
  screenX: number
  screenY: number
  /**
   * The map container's size at the click.
   *
   * Along with the screen position rather than looked up separately, because the two are
   * measured at the same instant against the same box and a size read later can disagree
   * with the position it is being used to keep the callout on screen.
   */
  containerWidth: number
  containerHeight: number
}

/**
 * Placing the probe without a map click, for the flag's drag.
 *
 * The map owns both the container box and the projection, so one call returns a complete
 * point: client pixels in, everything a WindProbePoint carries out, measured against the
 * same box in the same instant. Null when the map is not up.
 */
export interface MapProbeApi {
  probeAt: (clientX: number, clientY: number) => Omit<WindProbePoint, 'pinned'> | null
  isPointVisible: (longitude: number, latitude: number) => boolean
}

export interface StormPoint {
  offsetHours: number
  time: string
  validTime?: string
  longitude: number
  latitude: number
  windKmh?: number
  pressure?: number
  category?: string
  source?: string
  kind: 'observed' | 'forecast' | 'analysis' | 'satellite'
}

/** A supplementary satellite centre fix, from the satellite worker. */
export interface SatelliteFix {
  time: string
  latitude: number
  longitude: number
  source?: string
  sourceLabel?: string
  method?: string
  confidence?: string
}

export interface SatelliteEyeMetrics {
  state?: string
  // The raw detector's state, retained beside the published claim so a review can
  // tell "no eye" from "the detector saw a warm spot but the confidence model
  // withheld the claim".
  rawState?: string
  diameterKm?: number | null
  score?: number | null
  confidence?: number | null
  claimConfidence?: number | null
  reasons?: string[]
  offsetKm?: number | null
  bearingDeg?: number | null
  latitude?: number | null
  longitude?: number | null
  innerBtC?: number | null
  outerBtC?: number | null
}

export interface SatelliteCdoMetrics {
  symmetry?: string
  coldestSideDeg?: number | null
  coldFraction?: number | null
  asymmetry?: number | null
}

export interface SatelliteShapeMetrics {
  eccentricity?: number | null
  majorAxisKm?: number | null
  minorAxisKm?: number | null
  orientationDeg?: number | null
}

export interface SatelliteRadialMetrics {
  startKm?: number
  endKm?: number
  meanTbC?: number | null
  p10TbC?: number | null
  coldFraction?: number
  validFraction?: number
}

export interface SatelliteAzimuthMetrics {
  sectorDeg?: number
  meanTbC?: number | null
  coldFraction?: number
  validFraction?: number
}

export interface SatelliteQuadrantMetrics {
  quadrant?: string
  bearingDeg?: number
  coldFraction?: number
  meanTbC?: number | null
  validFraction?: number
}

export interface SatelliteConvectionMetrics {
  thresholds?: Record<string, { areaKm2?: number; fraction?: number; meanTbC?: number | null }>
  centroid?: { offsetKm?: number | null; bearingDeg?: number | null }
  shape?: SatelliteShapeMetrics
  radial?: SatelliteRadialMetrics[]
  azimuth?: SatelliteAzimuthMetrics[]
  azimuthInner?: SatelliteAzimuthMetrics[]
  contours?: Record<string, { rings: number[][][] }[]>
  quadrants?: Record<string, SatelliteQuadrantMetrics>
  bias?: {
    quadrant?: string
    bearingDeg?: number
    coldFraction?: number
    oppositeQuadrant?: string
    oppositeColdFraction?: number
    contrast?: number
    confidence?: string
  } | null
  thermalBias?: {
    sectorDeg?: number
    bearingDeg?: number
    meanTbC?: number
    oppositeMeanTbC?: number
    contrastK?: number
    confidence?: string
  } | null
}

export interface SatelliteMetrics {
  observedAt?: string
  centre?: { latitude?: number; longitude?: number }
  eye?: SatelliteEyeMetrics
  cdo?: SatelliteCdoMetrics
  convection?: SatelliteConvectionMetrics
  cloudTopC?: number | null
  cloudTopHeightKm?: number | null
  overshootingTop?: boolean
  rawSource?: string | null
  validFraction?: number
  limited?: boolean
  quality?: Record<string, unknown>
}

export interface SatelliteNotePayload {
  product?: string
  layerKey?: string
  sources?: string[]
  texts?: Record<string, string>
  metadata?: Record<string, unknown>
}

export interface SatelliteObservation {
  stormId: string
  observedAt: string
  source?: string
  authorityTime?: string
  timeGapMinutes?: number
  metrics: SatelliteMetrics
  note?: SatelliteNotePayload
  fix?: SatelliteFix
  timing?: Record<string, unknown>
}

/**
 * The authority's present measurement for a storm.
 *
 * Separate from `StormPoint`, which is a position on the forecast timeline. This is
 * what an agency says the storm is now: its category and, where the agency publishes
 * them, maximum sustained wind and central pressure. A field the agency did not
 * publish is absent rather than copied from the model.
 */
export interface AuthorityObservation {
  time: string
  latitude?: number
  longitude?: number
  category?: string
  windKmh?: number
  pressureHpa?: number
  source?: string
  fieldSources?: {
    category?: string
    wind?: string
    pressure?: string
  }
}

export interface TropicalStorm {
  id: string
  /**
   * The agency's name for this system, or the id when none is known. A decoded track
   * carries only an identifier, and the pipeline can only name a basin while an agency
   * is still tracking it, so an unnamed system is a normal state and not a defect.
   */
  name: string
  nameZh?: string
  /** The WMO international number, used to join an advisory to this track. */
  internationalNumber?: string
  /** The persistent cross-agency identity assigned by the pipeline registry. */
  canonicalId?: string
  /** HKO's own tracking id, when the registry has resolved it. */
  hkoTrackId?: string
  /** JMA's live track id, such as TC2638, before a typhoon number exists. */
  jmaTrackId?: string
  /** JTWC's ATCF id, such as wp312026. Stable across its displayed number. */
  jtwcTrackId?: string
  /**
   * JTWC's own number for this storm, bare, as in "29" for 29W.
   *
   * The model's identifier for a western North Pacific storm is not JTWC's -- the BUFR
   * calls Choi-wan 33W where every bulletin calls it 26W -- so this is the code that can
   * be cross-checked against an advisory. It is set whenever JTWC is tracking the storm,
   * whether or not anything has named it.
   */
  jtwcNumber?: string
  basin: string
  status: string
  source: string
  points: StormPoint[]
  /**
   * Where the storm has actually been, from the agency that is tracking it.
   *
   * Separate from `points`, which is the model's forecast for the whole run. The two are
   * different claims about the same storm and the map draws them differently: this is where
   * it went, that is where it is predicted to go, and a reader comparing them is making the
   * comparison the product exists to support.
   *
   * Absent when no agency supplied one, which is the ordinary case for a basin only the model
   * is tracking.
   */
  observed?: StormPoint[]
  /**
   * What the responsible agency currently measures this storm to be.
   *
   * Absent when no agency covers it, or when the agency feed carries no measurement.
   * The panel then says so rather than reading the model's forecast as an observation.
   */
  observedCurrent?: AuthorityObservation
  /**
   * Whether the centre at the base step is an agency's position or the model's own detection.
   *
   * Both are drawn identically -- they are the same cyclone -- but they are not the same
   * claim, and on a historical run there is no agency behind any of them. Always set, because
   * an absent one would be ambiguous and the panel resolves it by assuming the model.
   */
  centreSource: 'agency' | 'model'
}

export interface MapViewport {
  west: number
  south: number
  east: number
  north: number
  width: number
  height: number
  zoom: number
}

export interface AnalysisResult {
  headline: string
  summary: string
  risks: string[]
  caveat: string
  generatedAt: string
  source: string
}

export interface ParticleStats {
  backend: BackendMode
  activeParticles: number
  targetParticles: number
  fps: number
}
