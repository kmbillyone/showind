import type { WindProbePoint } from '../../types/weather'
import type { EnvironmentCause } from '../environment'

/**
 * The guided storm tour.
 *
 * A tour is plain data: a storm, the run it was built from, and an ordered set of
 * slides. The map never invents a slide at render time, so the whole sequence can be
 * tested, shared in a URL and, later, overridden for a particular storm without
 * changing the interface.
 */

export type TourText = {
  zh: string
  en?: string
}

export type SlideKind =
  | 'overview'
  | 'satellite'
  | 'current'
  | 'steering'
  | 'recurvature'
  | 'intensity-peak'
  | 'closest-approach'
  | 'landfall'
  | 'weakening'
  | 'uncertainty'
  | 'environment'
  | 'impact'

/**
 * A concept layer the slide asks for.
 *
 * These are not MapLibre layer ids. They are resolved against the app's real fields
 * and overlays in `layers.ts`, so a tour can name "rain" without knowing whether the
 * current run calls it `tp`, `tp6h` or something else.
 */
export type TourLayerId =
  | 'wind10m'
  | 'rain6h'
  | 'rainTotal'
  | 'steering500'
  | 'height500'
  | 'outflowHigh'
  | 'inflowLow'
  | 'shear'
  | 'sst'
  | 'pressure'
  | 'probability'
  | 'satelliteIR'
  | 'track'
  | 'memberTracks'
  | 'hkDistance'
  | 'humidity'

export type TourLayerRequest = {
  id: TourLayerId
  /** The app's field opacity for this slide, where the layer supports one. */
  opacity?: number
}

export type TourCamera = {
  center: [number, number]
  zoom: number
  /** Fit a whole track instead of centring on one point. */
  bounds?: [[number, number], [number, number]]
  bearing?: number
  pitch?: number
  /** When true, the camera centre is the storm's position at `validTime`. */
  followStorm?: boolean
  padding?: { top: number; right: number; bottom: number; left: number }
  duration?: number
}

export type CalloutAnchor =
  | { type: 'lngLat'; lngLat: [number, number] }
  | { type: 'stormCenter' }
  | { type: 'feature'; layerId: string; featureId: string | number }
  | { type: 'screen'; x: number; y: number }

export type Callout = {
  id: string
  anchor: CalloutAnchor
  label: TourText
  detail?: TourText
  emphasis: 'flash' | 'steady'
  placement?: 'auto' | 'top' | 'right' | 'bottom' | 'left'
  order?: number
}

export type TourSlide = {
  id: string
  kind: SlideKind
  title: TourText
  /** ISO 8601 UTC forecast valid time. */
  validTime: string
  /** Hours from the run's initialisation time. */
  leadHours: number
  body: TourText[]
  /** One line telling the reader what to look at. */
  lookFor?: TourText
  /** When set, the slide is an observed satellite frame rather than a forecast field. */
  satellite?: { productId: string; observedAt: string; source?: string }
  /** AI segment metadata; absent on the overview, satellite and uncertainty slides. */
  ai?: {
    role: string
    confidence: string | null
    trackFactors: string[]
    intensityFactors: string[]
    intensityEnvironment: string | null
    cause?: EnvironmentCause
  }
  /** One line below the title: source, imagery product or AIFS update. */
  meta?: TourText
  /** Track treatment for this slide. */
  track?: {
    hidden?: boolean
    observedOnly?: boolean
    /** Show the forecast path only through this lead time. */
    forecastUntilLeadHours?: number
  }
  /** Drives the time label in the panel. */
  timeKind?: 'forecast' | 'observed'
  camera: TourCamera
  layers: {
    show: TourLayerRequest[]
    hide?: TourLayerId[]
    timeBinding: 'validTime' | 'none'
  }
  callouts: Callout[]
  advisoryLink?: { label: TourText; section?: 'overview' | 'track' | 'strength' }
  uncertaintyNote?: TourText
}

export type Tour = {
  stormId: string
  issuedAt: string
  source: string
  slides: TourSlide[]
}

export type TourPhase = 'idle' | 'starting' | 'active' | 'ending'

export type TourCameraState = {
  center: [number, number]
  zoom: number
  bearing: number
  pitch: number
}

/**
 * Everything the tour changes, captured before it starts.
 *
 * The map camera is held separately because it belongs to MapLibre, while the rest
 * belongs to React state. Restoring one field at a time is deliberate: one layer that
 * fails to restore must not take the rest of the screen with it.
 */
export type TourSnapshot = {
  camera: TourCameraState
  offsetHours: number
  isPlaying: boolean
  selectedStormId: string | null
  panelOpen: boolean
  stormPickerOpen: boolean
  settingsOpen: boolean
  satelliteInsetOpen: boolean
  fieldKey: string | null
  satelliteProductId: string | null
  satelliteSpanHours: number
  satelliteStepMinutes: number
  satelliteOffsetHours: number
  satelliteOpacity: number
  opacity: number
  heatmapOpacity: number
  maskEnabled: boolean
  maskBelow: number
  maskBand: number
  probePoint: WindProbePoint | null
}

export type TourExitReason = 'close' | 'escape' | 'complete' | 'storm-changed' | 'forecast-changed'

export type TourAvailability =
  | { enabled: true; tour: Tour }
  | { enabled: false; reason: string }

export interface MapTourApi {
  camera(): TourCameraState
  flyTo(target: TourCamera, durationMs: number): Promise<void>
  easeTo(target: TourCamera, durationMs: number): Promise<void>
  jumpTo(target: TourCamera): void
  stop(): void
  project(position: [number, number]): { x: number; y: number }
  containerSize(): { width: number; height: number }
  containerRect(): { left: number; top: number; width: number; height: number }
  fitBounds(
    bounds: [[number, number], [number, number]],
    durationMs: number,
    padding?: { top: number; right: number; bottom: number; left: number },
  ): Promise<void>
  onFrame(listener: () => void): () => void
  onUserGesture(listener: () => void): () => void
  isVisible(position: [number, number]): boolean
}
