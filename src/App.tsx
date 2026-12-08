import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  History,
  Info,
  ScanSearch,
  Settings,
} from 'lucide-react'
import { useFieldPrefetch } from './lib/prefetch'
import { useSatelliteFrames } from './lib/useSatelliteFrames'
import { useRadarFrames } from './lib/useRadarFrames'
import { clearSatelliteCache } from './lib/satelliteCache'
import { TourGuide } from './components/tour/TourGuide'
import { buildTour, type BuildTourInput } from './lib/tour/buildTour'
import { resolveTourScene, type ResolvedTourScene } from './lib/tour/layers'
import { TOUR_OVERRIDES } from './lib/tour/overrides'
import {
  clampTourSlide,
  clearTourRequest,
  readTourRequest,
  writeTourRequest,
} from './lib/tour/url'
import type {
  MapTourApi,
  Tour,
  TourCamera,
  TourLayerId,
  TourPhase,
  TourSlide,
  TourSnapshot,
} from './lib/tour/types'
import { advisoryBaseOffsetHours } from './lib/advisoryTimeLinks'
import { advisoryReport } from './lib/advisory'
import { latestAdvisoryTimestamp } from './lib/advisoryMeta'
import {
  nearestSatelliteFrameOffset,
  satelliteFrameAtOffset,
  satelliteFrameIndexAtOffset,
  satelliteLayerKey,
  satelliteProduct,
  satelliteProductCoversBounds,
  satelliteProductIdOfLayerKey,
  satelliteProducts,
  nextSatelliteOffset,
  type SatelliteBounds,
} from './lib/satellite'
import {
  nextRadarOffset,
  radarFrameAtOffset,
  radarFrameIndexAtOffset,
  radarLayerKey,
  radarProductCoversBounds,
  radarProductIdOfLayerKey,
  radarProducts,
  RADAR_BEST_KEY,
  resolveRadarProduct,
} from './lib/radar'
import { withAdvisoryObserved, withSatelliteObserved } from './lib/advisoryTrack'
import { satelliteFixForObservation, satelliteObservationForStorm, satelliteProductForObservation } from './lib/satelliteObservations'
import { windAlignmentEnabled } from './lib/windAlignment'
import { MapCallout } from './components/MapCallout'
import { useSecretWord } from './lib/useSecretWord'
import { DEFAULT_FLOW_TUNING, sanitiseFlowTuning, type FlowTuning } from './lib/flowTuning'
import { InfoDialog } from './components/InfoDialog'
import { StormPicker } from './components/StormPicker'
import { TyphoonGlyph } from './components/TyphoonGlyph'
import { SatelliteSettingsControls } from './components/SatelliteSettings'
import { RadarSettingsControls } from './components/RadarSettings'
import { RadarLegend } from './components/RadarLegend'
import { SatelliteInset } from './components/SatelliteInset'

/**
 * The granularity the continuous slider moves in, in hours.
 *
 * A tenth of an hour is six minutes, which is finer than a reader can point at on a
 * track this size and coarser than a browser's default of one. Playback advances in the
 * same unit, so scrubbing and playing agree on where a position is.
 */
const CONTINUOUS_STEP_HOURS = 0.1

/** Playback speed. The speed control is gone; two times is still the default it had. */
const PLAYBACK_SPEED = 2

/**
 * HKO's wind categories, at the speeds the legend already draws. The numbers are the
 * same thresholds the colour scale is anchored to; the names are what the speeds mean.
 * Shown beside the matching tick only while the pointer is on the scale.
 */
const WIND_CATEGORY_TICKS = [
  { value: HKO_WIND_THRESHOLDS_KMH.no3, key: 'legend.wind.strong' },
  { value: HKO_WIND_THRESHOLDS_KMH.no8, key: 'legend.wind.gale' },
  { value: HKO_WIND_THRESHOLDS_KMH.storm, key: 'legend.wind.storm' },
  { value: HKO_WIND_THRESHOLDS_KMH.hurricane, key: 'legend.wind.hurricane' },
] as const

/** The two signed values that give the vertical-motion scale its meaning. */
const MOTION_CATEGORY_TICKS = [
  { value: -1, key: 'legend.motion.ascent' },
  { value: 1, key: 'legend.motion.sink' },
] as const

/** The two manifest fields the wind layer is assembled from. Module scope on purpose: the
 * prefetch hook keys its load effect on the identity of the field, so a constant rebuilt
 * each render would refetch every frame on every render. */
const WIND_FIELDS = ['10u', '10v'] as const
/** A stable empty list, so the prefetch overlay's identity does not change every render. */
const NO_FIELDS: readonly string[] = []
import {
  DISPLAY_TIME_ZONE,
  adjacentStepOffset,
  formatTick,
  offsetAtPercent,
  offsetAtPointer,
  openingPlayheadOffset,
  timelineTicks,
  validTimeAt,
} from './lib/timeline'
import { probeFigureForLayer } from './lib/probeFigure'
import { fieldDisplayName } from './lib/fieldGroups'
import {
  flowOffsetForTimeline,
  flowTimePair,
  sampleFlowDivergence,
  sampleFlowDivergenceBetween,
} from './lib/flowField'
import { flowLevelOfField } from './lib/flowLayers'
import {
  Gauge,
  Cpu,
  Pause,
  Play,
  RotateCcw,
  TriangleAlert,
  X,
} from 'lucide-react'
import { steeringBandOfField, WindMap } from './components/WindMap'
import {
  fieldColor,
  fieldGradientCss,
  fieldGradientHasTransparentMiddle,
  fieldGradientStartsTransparent,
  steeringPalette,
  withWindColorScale,
  WIND_COLOR_SCALES,
  layoutVerticalLegendTicks,
  fieldPalette,
  fieldPalettes,
  HKO_WIND_THRESHOLDS_KMH,
  GEOPOTENTIAL_MASK_BAND_GPM,
  MASK_WINDOW_BANDS,
  GEOPOTENTIAL_MASK_GPM,
  STRIKE_PROBABILITY_KEY,
} from './lib/windHeatmap'
import {
  displayedTrackPointAtOffset,
  loadForecast,
  manifestUrl,
  formatLatitudePrecise,
  formatLongitudePrecise,
  formatOffset,
  stormPointAtOffset,
  windAlignmentForOffset,
} from './lib/forecast'
import {
  exitHistoricalUrl,
  historicalEnabled,
  replaySlotId,
} from './lib/historical'
import { HistoricalPicker } from './components/HistoricalPicker'
import { SatelliteEvidenceDialog } from './components/SatelliteEvidenceDialog'
import type {
  ForecastData,
  ForecastLoadResult,
  MapProbeApi,
  ParticleStats,
  SatelliteEvidenceImage,
  TropicalStorm,
  WindProbePoint,
} from './types/weather'
import { advisoryForStorm, dedupeStormsByName, nearestStormOffset, selectFocusStorm, stormFocusPoint, stormsAtOffset, STORM_RECENTER_ZOOM, STORM_SELECT_ZOOM } from './lib/storms'
import { ensembleStorm } from './lib/ensemble'
import {
  modelSpreadsForTracks,
  modelTracksForStorm,
  primaryTrackSource,
  PRIMARY_TRACK_ID,
  stormWithModelTrack,
} from './lib/guidance'
import { ForecastTrackControls } from './components/ForecastTrackControls'
import { FieldModelSwitch } from './components/FieldModelSwitch'
import {
  fallbackFieldModels,
  fieldModelById,
  initialFieldModelId,
  isModelAgnosticLayer,
  loadFieldModels,
  modelSupportsLayer,
  modelsForLayer,
  rememberFieldModel,
  type FieldModel,
} from './lib/models'
import { ForecastTrackLegend } from './components/ForecastTrackLegend'
import { strikeProbabilityField } from './lib/trackProbability'
import { ABOUT_TOPIC, DATA_UPDATES_TOPIC, initialTopicId } from './lib/topics'
import CyclonePanel from './components/CyclonePanel'
import { LayerPicker } from './components/LayerPicker'
import type { FocusTarget, RadarOverlay, SatelliteOverlay } from './components/WindMap'
import { useI18n } from './lib/LanguageProvider'
import { LANGUAGE_LABELS, LANGUAGES } from './lib/i18n'
import { basemaps } from './lib/basemaps'
import {
  detectBasemap,
  detectColorScale,
  detectSatelliteOpacity,
  detectSatelliteProduct,
  detectSatelliteSpan,
  detectSatelliteStep,
  detectRadarOpacity,
  detectRadarProduct,
  detectRadarSpan,
  detectRadarStep,
  detectSeaVeil,
  detectFocusMap,
  saveSatelliteOpacity,
  saveSatelliteSpan,
  saveSatelliteStep,
  saveRadarOpacity,
  saveRadarSpan,
  saveRadarStep,
  SEA_VEIL_MAX,
  SEA_VEIL_MIN,
  saveBasemap,
  saveSeaVeil,
  saveColorScale,
} from './lib/appearance'
import { resolveBasemap } from './lib/basemaps'
import {
  MAX_TRAIL_FALLOFF,
  MAX_TRAIL_HEAD_GAIN,
  MAX_TRAIL_SAMPLE_SECONDS,
  MAX_TRAIL_TAIL_SHARE,
  MAX_TRAIL_WIDTH_PX,
  MIN_TRAIL_FALLOFF,
  MIN_TRAIL_HEAD_GAIN,
  MIN_TRAIL_SAMPLE_SECONDS,
  MIN_TRAIL_TAIL_SHARE,
  MIN_TRAIL_WIDTH_PX,
  TRAIL_SEGMENT_COUNT,
  trailCurveFromParams,
  trailWidthFromParams,
} from './lib/particleRenderer'
import './styles.css'
import './tailwind.css'
import './components/tour/tour.css'

const INITIAL_STATS: ParticleStats = {
  backend: 'unavailable',
  activeParticles: 0,
  targetParticles: 0,
  fps: 0,
}

/** The layer-picker key for the dedicated forecast-track view. */
const FORECAST_TRACKS_LAYER_KEY = 'forecast-tracks'

// The time on the timeline and its pointer, as a clock in the app's fixed zone. The date
// is carried by the day labels under the bar; repeating it here made the pill two lines
// of chrome for a five-character answer.
const formatClock = (instant: Date, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: DISPLAY_TIME_ZONE,
  }).format(instant)

function App() {
  const { t, language, locale, setLanguage } = useI18n()
  // Null until a run has loaded. This used to be seeded with the synthetic demo field
  // so that every reader below had something non-null to read while the manifest was
  // in flight, which meant a smooth, plausible, invented cyclone streamed across the
  // map for a moment before the real data replaced it. The map needs no forecast to
  // draw its basemap, so nothing is shown until something real exists.
  const [forecast, setForecast] = useState<ForecastData | null>(null)
  const [storms, setStorms] = useState<TropicalStorm[]>([])
  const [historicalOpen, setHistoricalOpen] = useState(false)
  const [satelliteEvidence, setSatelliteEvidence] = useState<SatelliteEvidenceImage | null>(null)
  const replay = forecast?.replay ?? null
  const replayRequested = replaySlotId() !== null
  const [offsetHours, setOffsetHours] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [selectedStorm, setSelectedStorm] = useState<TropicalStorm | null>(null)
  const [windScale, setWindScale] = useState(1.5)
  const [calmThresholdKmh, setCalmThresholdKmh] = useState(5)
  const [lifetimeSeconds, setLifetimeSeconds] = useState(1.6)
  const [trailSampleSeconds, setTrailSampleSeconds] = useState(0.05)
  const [trailWidthPx, setTrailWidthPx] = useState(
    () => trailWidthFromParams(new URLSearchParams(window.location.search)),
  )
  const [trailFalloff, setTrailFalloff] = useState(() => {
    const value = Number(new URLSearchParams(window.location.search).get('trailfalloff'))
    return Number.isFinite(value) && value > 0
      ? Math.min(MAX_TRAIL_FALLOFF, Math.max(MIN_TRAIL_FALLOFF, value))
      : 4
  })
  const [trailHeadGain, setTrailHeadGain] = useState(
    () => trailCurveFromParams(new URLSearchParams(window.location.search)).headGain,
  )
  const [trailTailShare, setTrailTailShare] = useState(
    () => trailCurveFromParams(new URLSearchParams(window.location.search)).tailShare,
  )
  // Null until the reader picks a layer. The screen opens on 10m wind regardless of the
  // selected storm, which is why the effective key is derived rather than assigned:
  // setting state from an effect would be a second render pass, and the default is
  // knowable without one.
  const [chosenFieldKey, setChosenFieldKey] = useState<string | null>(null)
  // The field model changes the scalar/wind source and the displayed forecast track.
  // The AIFS advisory and its observed fixes stay independent until the advisory itself
  // is made model-aware. The fallback list renders immediately; models.json replaces it
  // once loaded.
  const [fieldModels, setFieldModels] = useState<FieldModel[]>(fallbackFieldModels)
  const [fieldModelId, setFieldModelId] = useState<string>(initialFieldModelId)
  const [satelliteProductId, setSatelliteProductId] = useState<string | null>(() =>
    // A URL that names both an observation product and a radar product is ambiguous;
    // radar is the more specific request, so it wins and the satellite layer stays off.
    detectRadarProduct() ? null : detectSatelliteProduct(),
  )
  const [satelliteSpanHours, setSatelliteSpanHours] = useState(() =>
    detectSatelliteSpan(detectSatelliteProduct()),
  )
  const [satelliteStepMinutes, setSatelliteStepMinutes] = useState(() =>
    detectSatelliteStep(detectSatelliteProduct()),
  )
  const [satelliteOffsetHours, setSatelliteOffsetHours] = useState(Number.POSITIVE_INFINITY)
  // An observation time to select once the satellite frames load. The advisory's
  // satellite phrase describes the analysis image, not whatever the newest frame is.
  const [satelliteTarget, setSatelliteTarget] = useState<string | null>(null)
  const [satelliteOpacity, setSatelliteOpacity] = useState(detectSatelliteOpacity)
  const [satelliteRefreshRevision, setSatelliteRefreshRevision] = useState(0)
  const satelliteAutoKeyRef = useRef('')
  const [radarProductId, setRadarProductId] = useState<string | null>(() =>
    detectRadarProduct(),
  )
  const [radarSpanHours, setRadarSpanHours] = useState(() =>
    detectRadarSpan(detectRadarProduct()),
  )
  const [radarStepMinutes, setRadarStepMinutes] = useState(() =>
    detectRadarStep(detectRadarProduct()),
  )
  const [radarOffsetHours, setRadarOffsetHours] = useState(Number.POSITIVE_INFINITY)
  const [radarOpacity, setRadarOpacity] = useState(detectRadarOpacity)
  const [radarRefreshRevision, setRadarRefreshRevision] = useState(0)
  const radarAutoKeyRef = useRef('')
  // The forecast-track layer starts with every source switched on, including AIFS
  // itself and NOAA AIGFS. The controls in the map legend and Settings are there to
  // remove lines, not to make the reader assemble the default view first.
  const [activeForecastTrackIds, setActiveForecastTrackIds] = useState<Set<string>>(
    () =>
      new Set([
        PRIMARY_TRACK_ID,
        'aigfs',
        'ifs-hres',
        'gfs',
        'hko',
        'jma',
        'jtwc',
        'cma',
      ]),
  )
  // The member lines are separate from the deterministic source toggles: a reader can
  // keep the AIFS line while hiding the fifty-two thin lines behind it.
  const [showForecastSpread, setShowForecastSpread] = useState(true)
  // One gale source at a time; JTWC is the default when it publishes radii.
  const [galeSourceId, setGaleSourceId] = useState<string | null>('jtwc')
  // The chosen key as the load callbacks see it. A callback created before a selection
  // still closes over the old state value, so the stale-load guard has to read the ref
  // rather than the state it was rendered with.
  const chosenFieldKeyRef = useRef<string | null>(null)
  const [fieldRevision, setFieldRevision] = useState(0)
  const legendBarObserver = useRef<ResizeObserver | null>(null)
  const [legendBarHeight, setLegendBarHeight] = useState(0)
  const [maskEnabled, setMaskEnabled] = useState(true)
  const [maskBelow, setMaskBelow] = useState(GEOPOTENTIAL_MASK_GPM)
  const [maskBand, setMaskBand] = useState(GEOPOTENTIAL_MASK_BAND_GPM)
  const [opacity, setOpacity] = useState(1)
  const [heatmapOpacity, setHeatmapOpacity] = useState(1)
  const [stats, setStats] = useState<ParticleStats>(INITIAL_STATS)
  // The camera's zoom, for the engine card. Null until the map has reported one, so the
  // card shows a dash rather than a `0` the reader would take for a real scale.
  const [mapZoom, setMapZoom] = useState<number | null>(null)
  const [visibleBounds, setVisibleBounds] = useState<SatelliteBounds | null>(null)
  const [mapError, setMapError] = useState('')
  const [dataWarning, setDataWarning] = useState('')
  // A load that failed outright, as opposed to a warning attached to a successful one.
  const [loadError, setLoadError] = useState('')
  // Whether the reader has closed the dialog for a failure that is still true. Kept
  // apart from the message so dismissing the dialog does not also delete the only
  // record that the map is empty because a load failed rather than because there is
  // nothing to show. A banner remains until a load succeeds.
  const [errorDismissed, setErrorDismissed] = useState(false)
  const [probePoint, setProbePoint] = useState<WindProbePoint | null>(null)
  // The map's placement handle, for dragging the flag. Filled by WindMap when the map is
  // up; the flag reports client pixels and this turns them into a probe point, so the
  // value it shows is always read at the place its dot sits.
  const mapApiRef = useRef<MapProbeApi | null>(null)

  const handleProbeMove = useCallback((clientX: number, clientY: number) => {
    const placed = mapApiRef.current?.probeAt(clientX, clientY)
    if (!placed) return
    setProbePoint((current) => (current ? { ...current, ...placed } : current))
  }, [])

  const handleProbeClose = useCallback(() => {
    setProbePoint(null)
  }, [])

  const handleMapBounds = useCallback((bounds: SatelliteBounds) => {
    setVisibleBounds(bounds)
  }, [])

  // The flag follows the map: a pan, zoom, rotation or resize after placement would
  // otherwise leave the dot pointing at empty water while the reading describes the
  // place it used to be on. Only the screen position is rewritten here -- the geography
  // stays exactly where the reader put it, which is what keeps a drag and a pan from
  // fighting over the point.
  const handleProbeScreenMove = useCallback((screenX: number, screenY: number) => {
    setProbePoint((current) => (current ? { ...current, screenX, screenY } : current))
  }, [])
  // Whether the advisory panel is on screen. Closing it removes the whole panel rather
  // than folding it to a header, and the storm markers become the way back in; both the
  // map overlay and the panel's own close button need this, so it lives here.
  const [panelOpen, setPanelOpen] = useState(true)
  const [satelliteInsetOpen, setSatelliteInsetOpen] = useState(false)
  const windAlignmentOn = useMemo(() => windAlignmentEnabled(), [])
  // The top-right corner button and its dialog. Kept here rather than inside the panel
  // because the button exists only while the panel does not: once the panel is dismissed,
  // the corner is the way back to the picker, and the picker must outlive the panel's
  // unmount. Selecting a storm then opens the panel the ordinary way.
  const [stormPickerOpen, setStormPickerOpen] = useState(false)
  const stormPickerButtonRef = useRef<HTMLButtonElement>(null)
  const [probeCopied, setProbeCopied] = useState(false)
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null)
  // Whether the reader has moved the camera away from the last programmatic storm
  // focus. The recenter control is only useful once that is true.
  const [mapMoved, setMapMoved] = useState(false)
  // The tour's own lifecycle. Kept in the app rather than in a modal component because
  // it has to capture and restore state that belongs to the map, the timeline and the
  // panels, and because a shared URL can open it before any panel has been clicked.
  const tourApiRef = useRef<MapTourApi | null>(null)
  const tourSnapshotRef = useRef<TourSnapshot | null>(null)
  const tourTransitionRef = useRef(0)
  const tourFinishingRef = useRef(false)
  const tourSatelliteFallbackRef = useRef<string | null>(null)
  const tourPendingUrlRef = useRef<{ stormId: string; slide: number | null } | null>(null)
  const [mapReady, setMapReady] = useState(false)
  const [tourMapApi, setTourMapApi] = useState<MapTourApi | null>(null)
  const [tourPhase, setTourPhase] = useState<TourPhase>('idle')
  const [tourIndex, setTourIndex] = useState(0)
  const [tourSettled, setTourSettled] = useState(false)
  const [tourLoading, setTourLoading] = useState(false)
  const [tourLayerError, setTourLayerError] = useState(false)
  const [tourRefocusVisible, setTourRefocusVisible] = useState(false)
  const [tourExitPrompt, setTourExitPrompt] = useState(false)
  const [tourExitComplete, setTourExitComplete] = useState(false)
  const [tourUrlTick, setTourUrlTick] = useState(0)
  const [pendingTourStart, setPendingTourStart] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window === 'undefined'
      ? false
      : window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const lowPower = useMemo(
    () =>
      typeof navigator !== 'undefined' &&
      Number.isFinite(navigator.hardwareConcurrency) &&
      navigator.hardwareConcurrency <= 4,
    [],
  )
  const tourActive = tourPhase !== 'idle'
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  // A ref, not state: it only exists to make two flights to the same place distinct
  // objects, and putting it in state would re-render the map to change a number.
  const focusId = useRef(0)
  /**
   * Move the camera to a storm.
   *
   * The target carries no zoom unless the caller asks for one, so `WindMap` keeps
   * `map.getZoom()`. A step that also reframed the scale would punish the reader for moving
   * through time: six hours on, six hours off, and a different map underneath each time.
   * The opening flight is the same case for a different reason -- it starts on the fitted
   * basin, and zooming to a storm's scale there would throw away the view the reader just
   * arrived at rather than give them a closer one.
   *
   * A selection is the exception, and passes `STORM_SELECT_ZOOM`: choosing a storm from the
   * list is a request to go and look at that one, at the scale they will see every other
   * one at. The recenter control passes `STORM_RECENTER_ZOOM`, one step wider, because it
   * is for finding the storm again rather than choosing it.
   */
  const focusPointAt = useCallback(
    (point: { longitude: number; latitude: number } | null, zoom?: number) => {
      if (!point) return
      setMapMoved(false)
      setFocusTarget({
        id: (focusId.current += 1),
        longitude: point.longitude,
        latitude: point.latitude,
        ...(zoom === undefined ? {} : { zoom }),
      })
    },
    [],
  )

  const focusStormAt = useCallback(
    (storm: TropicalStorm | null, step: number, zoom?: number) => {
      focusPointAt(stormFocusPoint(storm, step), zoom)
    },
    [focusPointAt],
  )
  // Everything about the renderer is a reader's-tuning aid, not the product. It is
  // open by default on a developer's machine because otherwise nobody would look at
  // it, and closed for everyone else, which is the state it is stored in.
  const [debugOpen, setDebugOpen] = useState(false)
  /**
   * How the steering flow is drawn, and the numbers the debug drawer moves.
   *
   * State here rather than in a module so that moving a slider re-renders the map with it. Seeded
   * from the URL so a link that names the kind it wants still opens on it.
   */
  const [flowTuning, setFlowTuningState] = useState<FlowTuning>(() => sanitiseFlowTuning(DEFAULT_FLOW_TUNING))
  const setFlowTuning = (next: Partial<FlowTuning>): void =>
    setFlowTuningState((current) => sanitiseFlowTuning({ ...current, ...next }))
  // The controls are behind a typed word. See useSecretWord for why a convention
  // beats a secret here: the point is an interface that has not asked a question
  // it did not need to, not a thing nobody can find.
  useSecretWord(() => setDebugOpen((open) => !open))
  // The colour ramp is the one control in the layer panel that is a matter of taste
  // rather than of what is being shown, so it is hidden until asked for. Six ramps for
  // one field, and a reader who has not changed it is not looking at the picker.
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  // The opening field is a separate phase from the run's identity and advisory. The
  // panel and camera may be ready while the wind is still arriving; this keeps the map
  // from painting an empty field in the meantime without holding the panel back.
  const [fieldLoading, setFieldLoading] = useState(true)

  useEffect(() => {
    if (!settingsOpen) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSettingsOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [settingsOpen])

  // Discovery is independent of the forecast load. The fallback list already contains
  // AIFS (and the local AIGFS trial in development), so the selector is never empty while
  // this replacement request is in flight.
  useEffect(() => {
    if (replayRequested) return undefined
    let cancelled = false
    void loadFieldModels().then((models) => {
      if (cancelled) return
      setFieldModels(models)
    })
    return () => {
      cancelled = true
    }
  }, [replayRequested])

  const selectedFieldModel = replayRequested
    ? fieldModelById(fieldModels, 'aifs') ?? fieldModels[0]
    : fieldModelById(fieldModels, fieldModelId) ?? fieldModels[0]
  // Discovery replaces the fallback list with a fresh array even when the selected model is
  // the same. Depend on the two values the load actually reads rather than on the object, so
  // finishing discovery does not fetch the whole forecast a second time.
  const selectedFieldModelId = selectedFieldModel?.id
  const selectedFieldModelFieldsUrl = replayRequested
    ? undefined
    : selectedFieldModel?.fieldsLatest

  // The load, factored out so the error dialog's Retry button can run it again.
  // A generation counter rather than an `active` flag, because retry can fire after
  // the first attempt has settled and an unmount check alone cannot tell the two
  // apart: a late reply from the first attempt must not overwrite the second.
  const loadGeneration = useRef(0)
  // A field-model change keeps the playhead where the reader left it. This is captured
  // by the switch itself rather than read from a dependency in the load callback, which
  // would otherwise refetch the run on every timeline move.
  const preservedFieldOffset = useRef<number | null>(null)
  // The fetch itself, with no state written before the promise settles. On mount the
  // state is already what it needs to be, so writing it here would be a synchronous
  // setState inside an effect, which is a second render pass for nothing.
  const runLoad = useCallback(() => {
    const generation = (loadGeneration.current += 1)
    let bootstrapped = false
    const applyBootstrap = (result: ForecastLoadResult) => {
      if (generation !== loadGeneration.current) return
      bootstrapped = true
      const preserveViewport = preservedFieldOffset.current !== null
      const preserved = preservedFieldOffset.current
      const offsets = result.forecast.frames.map((frame) => frame.offsetHours)
      const nextOffset =
        preserved !== null && offsets.length > 0
          ? offsets.reduce((best, candidate) =>
              Math.abs(candidate - preserved) < Math.abs(best - preserved)
                ? candidate
                : best,
            )
          : result.forecast.replay && offsets.length > 0
            ? offsets.reduce((best, candidate) =>
                Math.abs(candidate - result.forecast.replay!.openingOffsetHours) <
                Math.abs(best - result.forecast.replay!.openingOffsetHours)
                  ? candidate
                  : best,
              )
            : openingPlayheadOffset(result.forecast.frames, new Date())
      // Open on a storm that exists at the hour the playhead lands on. A run can carry a
      // track that ended hours ago, and selecting it from the full list showed a panel
      // for a storm the map could not draw at that hour -- with an empty storm picker
      // beside it. No storm here means no panel; the reader can scrub to the hours the
      // track does cover and choose it from the corner picker.
      const openingStorms = stormsAtOffset(result.storms, nextOffset)
      const nextStorm = selectFocusStorm(
        openingStorms,
        result.forecast.advisory,
        result.forecast.detectedCentre,
        result.forecast.advisories ?? [],
      )
      preservedFieldOffset.current = null
      const advisoryIds = new Set(
        (result.forecast.advisories ?? [])
          .map((advisory) => advisory.storm.id)
          .filter((id): id is string => typeof id === 'string'),
      )
      setForecast(result.forecast)
      // Open on the clock rather than on a published step. The newest run is always hours
      // old, so snapping to a step put the reader either hours behind the clock or at a
      // forecast step ahead of it. The default layer is 10 m wind, which carries no
      // accumulation and so has no empty step zero; the wind blends the frames either side.
      setOffsetHours(nextOffset)
      setStorms(dedupeStormsByName(result.storms, advisoryIds))
      setSelectedStorm(nextStorm)
      // The opening view is the basin, and then the camera pans once to the storm the
      // panel opened on -- but only when that storm is not already on the chart. A
      // reader looking at the whole basin does not need the map dragged under the panel
      // for a system they can already see. The check itself lives in WindMap, after the
      // opening fit, because that is the view that decides the answer; here the style
      // may not even have loaded yet.
      // A field-model switch changes the data source, not the place the reader is
      // looking at. Only the initial load and an explicit storm selection may move
      // the camera; switching AIFS/AIGFS must leave the viewport alone.
      if (nextStorm && !preserveViewport) {
        focusStormAt(nextStorm, nextOffset)
      }
      setDataWarning(result.warning ?? '')
      setIsLoading(false)
    }
    void loadForecast({
      // AIFS is the primary manifest; passing its own URL as a field override would
      // fetch it twice and label the primary run as a field overlay of itself.
      fieldManifestUrl:
        selectedFieldModelId && selectedFieldModelId !== 'aifs'
          ? selectedFieldModelFieldsUrl
          : undefined,
      onBootstrap: applyBootstrap,
      onFieldReady: () => {
        if (generation !== loadGeneration.current) return
        // The frame is resident or failed; either way the map can stop waiting. A
        // failure is reported by the prefetcher's own status, not by a permanent bar.
        setFieldLoading(false)
        setFieldRevision((value) => value + 1)
      },
    })
      .then((result) => {
        if (generation !== loadGeneration.current) return
        if (!bootstrapped) applyBootstrap(result)
        // The supplemental documents landed after the bootstrap. Replacing the object
        // lets the App's memos read them; WindMap keys its field caches on the run time,
        // so this does not throw away the wind grid that was already sampled.
        setForecast((current) => (current ? { ...current, ...result.forecast } : result.forecast))
        setDataWarning(result.warning ?? '')
      })
      .catch((error: unknown) => {
        if (generation !== loadGeneration.current) return
        setFieldLoading(false)
        // A failure after the bootstrap is about a supplemental document. The run is
        // already on screen; clearing it would turn a missing optional layer into a
        // blank page.
        if (bootstrapped) return
        // No fallback to invented data. The map stays up and interactive, and the
        // reason it is empty is stated rather than filled in with something plausible.
        setLoadError(error instanceof Error ? error.message : t('error.reasonUnknown'))
        setDataWarning('')
        setForecast(null)
        setStorms([])
        setIsLoading(false)
      })
  }, [focusStormAt, selectedFieldModelId, selectedFieldModelFieldsUrl, t])

  // Retry, from a click. Clears the previous failure first so the dialog closes and
  // the banner goes with it, leaving just the loading state.
  const load = useCallback(() => {
    setIsLoading(true)
    setFieldLoading(true)
    setLoadError('')
    setErrorDismissed(false)
    runLoad()
  }, [runLoad])

  useEffect(() => {
    runLoad()
  }, [runLoad])

  // Basemap and wind colour scale, both restored from storage or the URL. Kept as
  // state because both are read by the map and by the legend, and the legend has to
  // redraw its gradient when the scale changes.
  const [basemap, setBasemap] = useState(detectBasemap)
  const [seaVeil, setSeaVeil] = useState(detectSeaVeil)
  // Which topic the info dialog is showing, or null when it is closed. The dialog mounts
  // only when this is set, so nothing about it is built for a reader who never opens it.
  const [infoTopic, setInfoTopic] = useState<string | null>(null)
  const [colorScale, setColorScale] = useState(detectColorScale)
  // The map on its own, with every panel hidden. See detectFocusMap for why it is
  // opt in rather than on by default on a phone.
  // Read, never written here. The gesture that used to set it is the enlarge button that
  // went, so the only thing left to do with this is honour a reader who had it on before it
  // was removed -- which is exactly what the stored preference is for.
  const [focusMap] = useState(detectFocusMap)

  // The advisory for the storm on screen, not the run's one. A run that covers every named
  // storm carries one advisory each; matching from the list first is what puts Koguma's own
  // text in front of a reader looking at Koguma, instead of none because the packet was
  // built about someone else. Falls back to the singular primary, so old packets behave
  // exactly as they always did.
  const advisory = advisoryForStorm(
    forecast?.advisories ?? [], forecast?.advisory ?? null,
    selectedStorm, forecast?.detectedCentre ?? null,
  )

  // The satellite worker's latest observation for this storm, and the supplementary
  // fix it carries. Both are independent of the AIFS publication and can be newer than
  // the advisory's official current section. The document is fetched lazily; this tick
  // makes the memo re-read it after the loader fills the array.
  const [, setSatelliteLoadTick] = useState(0)

  const satelliteObservation = useMemo(
    () =>
      satelliteObservationForStorm(
        forecast?.satelliteObservations ?? [],
        selectedStorm,
        advisory,
      ),
    [forecast?.satelliteObservations.length, selectedStorm, advisory],
  )
  const satelliteFix = useMemo(
    () => satelliteFixForObservation(satelliteObservation),
    [satelliteObservation],
  )

  // The panel's "issued" stamp follows the newest clock it is showing: the authority
  // analysis in the current paragraph, the satellite observation, or the model manifest.
  // The advisory document alone would keep the stamp behind a newer satellite frame.
  const panelPublishedAt = useMemo(
    () =>
      latestAdvisoryTimestamp(
        advisory,
        satelliteObservation?.observedAt ?? satelliteFix?.time,
        forecast?.updatedAt,
      ),
    [advisory, satelliteObservation, satelliteFix, forecast?.updatedAt],
  )

  /**
   * The satellite product the tour can show for the current observation.
   *
   * The observation's own source chooses the product; a product whose coverage does
   * not include the storm is not offered, because the alternative would be a tour
   * slide over empty ocean.
   */
  const tourSatelliteProduct = useMemo(() => {
    if (!satelliteObservation) return null
    const product = satelliteProductForObservation(satelliteObservation)
    if (!product) return null
    const centre = satelliteObservation.metrics.centre ?? satelliteObservation.fix
    if (
      typeof centre?.longitude !== 'number' ||
      typeof centre?.latitude !== 'number'
    ) {
      return null
    }
    return satelliteProductCoversBounds(product, {
      west: centre.longitude,
      south: centre.latitude,
      east: centre.longitude,
      north: centre.latitude,
    })
      ? product
      : null
  }, [satelliteObservation])

  const trackedStorm = useMemo(
    () =>
      withSatelliteObserved(
        withAdvisoryObserved(selectedStorm, advisory, language),
        satelliteFix,
      ),
    [selectedStorm, advisory, language, satelliteFix],
  )

  // The map's forecast line follows the selected field model. The advisory panel and
  // its agency observations intentionally stay on AIFS until the advisory itself is
  // made model-aware; this only swaps the model points used for display and wind
  // alignment.
  const selectedModelTrackSource = useMemo(() => {
    if (!selectedFieldModel || selectedFieldModel.id === 'aifs') return null
    return (
      forecast?.modelTracks?.find(
        (source) => source.id === selectedFieldModel.id,
      ) ?? null
    )
  }, [forecast?.modelTracks, selectedFieldModel])

  const displayStorm = useMemo(
    () => stormWithModelTrack(trackedStorm, selectedModelTrackSource),
    [trackedStorm, selectedModelTrackSource],
  )

  const handleMapGesture = useCallback(() => setMapMoved(true), [])
  const recenterStorm = useCallback(() => {
    const storm = displayStorm ?? selectedStorm
    const point = storm
      ? displayedTrackPointAtOffset(storm, offsetHours, forecast?.frames ?? [])
      : null
    // Never closer than the recenter scale. A reader already looking at a wider chart
    // keeps it; one who has zoomed into the centre gets the storm and its track back.
    // This is a recenter control, not a "return to selection zoom" shortcut.
    const zoom = Math.min(mapZoom ?? STORM_RECENTER_ZOOM, STORM_RECENTER_ZOOM)
    if (point) {
      focusPointAt(point, zoom)
      return
    }
    focusStormAt(storm, offsetHours, zoom)
  }, [
    displayStorm,
    focusPointAt,
    focusStormAt,
    forecast?.frames,
    mapZoom,
    offsetHours,
    selectedStorm,
  ])

  const displayStorms = useMemo(
    () =>
      displayStorm
        ? storms.map((storm) =>
            storm.id === displayStorm.id ? displayStorm : storm,
          )
        : storms,
    [storms, displayStorm],
  )

  const selectedModelTrack = useMemo(
    () =>
      selectedModelTrackSource && trackedStorm
        ? modelTracksForStorm([selectedModelTrackSource], trackedStorm)[0]?.track ?? null
        : null,
    [selectedModelTrackSource, trackedStorm],
  )

  // Probability follows the selected field model's ensemble. AIFS keeps its own
  // document; AIGFS uses the AIGEFS member document carried by its field-model source.
  const selectedEnsembleDocument = useMemo(
    () =>
      selectedFieldModel && selectedFieldModel.id !== 'aifs'
        ? selectedModelTrackSource?.spread ?? null
        : forecast?.ensemble ?? null,
    [forecast?.ensemble, selectedFieldModel, selectedModelTrackSource],
  )

  // The ensemble series for the selected storm, or null. Matched on the model's own
  // identifier, which is the one both documents use: an agency track the ensemble has
  // no message for simply has no members, and the layer stays off.
  const selectedEnsembleStorm = useMemo(
    () =>
      ensembleStorm(
        selectedEnsembleDocument,
        selectedModelTrack?.id ?? selectedStorm?.id ?? null,
        selectedModelTrack?.canonicalId ?? selectedStorm?.canonicalId ?? null,
      ),
    [
      selectedEnsembleDocument,
      selectedModelTrack?.id,
      selectedModelTrack?.canonicalId,
      selectedStorm?.id,
      selectedStorm?.canonicalId,
    ],
  )

  // The selected field model's forecast joins the comparison documents as the primary
  // source in the track layer. Its line is built here rather than by the storm-track
  // layers so it can use the same dashed style as every other source in that view.
  const primaryTrack = useMemo(
    () =>
      primaryTrackSource(
        displayStorm,
        forecast?.runTime ?? forecast?.updatedAt,
        forecast?.model,
        selectedFieldModel?.id === 'aifs' ? forecast?.ensemble : null,
        selectedFieldModel && selectedFieldModel.id !== 'aifs'
          ? { label: selectedFieldModel.name, kind: 'deterministic' }
          : undefined,
      ),
    [
      displayStorm,
      selectedFieldModel,
      forecast?.runTime,
      forecast?.updatedAt,
      forecast?.model,
      forecast?.ensemble,
    ],
  )

  const comparisonTracks = useMemo(() => {
    const tracks = forecast?.modelTracks ?? []
    if (!selectedFieldModel || selectedFieldModel.id === 'aifs') return tracks
    return tracks.filter((source) => source.id !== selectedFieldModel.id)
  }, [forecast?.modelTracks, selectedFieldModel])

  const forecastTrackSources = useMemo(
    () =>
      primaryTrack
        ? [primaryTrack, ...comparisonTracks]
        : comparisonTracks,
    [primaryTrack, comparisonTracks],
  )

  const availableForecastTracks = useMemo(
    () => modelTracksForStorm(forecastTrackSources, selectedStorm),
    [forecastTrackSources, selectedStorm],
  )

  // The gale layer reads the guidance documents directly rather than the promoted
  // track list: when the reader selects IFS or GFS as the field model, its guidance
  // track is replaced by the primary line above, and the promoted line has no radii.
  // Keeping this list separate means that model's gale area does not disappear with
  // its comparison line.
  const galeTrackSources = useMemo(() => {
    const primary = primaryTrack
      ? modelTracksForStorm([primaryTrack], selectedStorm)
      : []
    const guidance = modelTracksForStorm(
      forecast?.modelTracks ?? [],
      selectedStorm,
    )
    // Prefer the guidance track when both carry radii: it is the document with the
    // forecast envelope. The primary copy is the fallback for a model whose own
    // storm points gained an area but whose guidance document has none.
    return [...guidance, ...primary].filter(
      (entry, index, all) =>
        entry.track.points.some((point) => point.gale) &&
        all.findIndex(
          (candidate) => candidate.source.id === entry.source.id,
        ) === index,
    )
  }, [forecast?.modelTracks, primaryTrack, selectedStorm])

  const activeModelTracks = useMemo(
    () =>
      availableForecastTracks.filter((entry) =>
        activeForecastTrackIds.has(entry.source.id),
      ),
    [availableForecastTracks, activeForecastTrackIds],
  )

  const selectedGaleTrack = useMemo(
    () =>
      galeSourceId
        ? galeTrackSources.find(
            (entry) => entry.source.id === galeSourceId,
          ) ?? null
        : null,
    [galeSourceId, galeTrackSources],
  )

  // The spreads belonging to enabled sources. This stays non-empty while the global
  // spread toggle is off, so the toggle itself remains on screen to be turned back on.
  const availableModelSpreads = useMemo(
    () => modelSpreadsForTracks(activeModelTracks, selectedStorm),
    [activeModelTracks, selectedStorm],
  )

  // The spreads actually drawn. Switching a source off removes its members with it,
  // and the global toggle removes all of them without touching the source selection.
  const activeModelSpreads = useMemo(
    () => (showForecastSpread ? availableModelSpreads : []),
    [availableModelSpreads, showForecastSpread],
  )

  const toggleForecastTrack = useCallback((id: string) => {
    setActiveForecastTrackIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const tourAdvisoryBase = useMemo(() => {
    const rendered = advisory ? advisoryReport(advisory, language) : null
    return advisoryBaseOffsetHours(rendered?.issuedIso, forecast?.runTime)
  }, [advisory, language, forecast?.runTime])

  /**
   * The tour for the storm currently in the panel.
   *
   * Built eagerly, because the entry button has to know whether a tour exists before
   * the reader clicks it. The result is pure data and costs a walk over hourly points,
   * not a fetch.
   */
  const tourAvailability = useMemo<
    { enabled: true; tour: Tour } | { enabled: false; reason: string }
  >(() => {
    if (!forecast) return { enabled: false, reason: 'tour.startDisabled.loading' }
    if (!selectedStorm) return { enabled: false, reason: 'tour.startDisabled.noForecast' }
    try {
      const tour = buildTour({
        storm: selectedStorm,
        runTime: forecast.runTime ?? forecast.updatedAt,
        source: forecast.model || forecast.sourceLabel,
        hasSteering: Boolean(forecast.steering),
        ensembleSize: selectedEnsembleDocument?.ensembleSize,
        satelliteObservation,
        satelliteProductId: tourSatelliteProduct?.id ?? null,
        environment: forecast.environment,
        advisory,
        advisoryBaseOffsetHours: tourAdvisoryBase,
        overrides: TOUR_OVERRIDES,
      } satisfies BuildTourInput)
      return tour
        ? { enabled: true, tour }
        : { enabled: false, reason: 'tour.startDisabled.tooShort' }
    } catch {
      return { enabled: false, reason: 'tour.startDisabled.tooShort' }
    }
  }, [
    advisory,
    forecast,
    selectedStorm,
    selectedEnsembleDocument,
    satelliteObservation,
    tourAdvisoryBase,
    tourSatelliteProduct,
  ])

  const tour = tourAvailability.enabled ? tourAvailability.tour : null
  const tourSlide: TourSlide | null = tour?.slides[tourIndex] ?? null

  const availableTourConcepts = useMemo(() => {
    const concepts = new Set<TourLayerId>()
    if (forecast) concepts.add('wind10m')
    if (forecast?.availableFields.includes('tp6h')) concepts.add('rain6h')
    if (forecast?.availableFields.includes('tp')) concepts.add('rainTotal')
    if (forecast?.steering && forecast.availableFields.some((field) => field.startsWith('gh'))) {
      concepts.add('steering500')
    }
    if (forecast?.availableFields.includes('gh500')) concepts.add('height500')
    if (forecast?.flow?.levels?.includes(200)) concepts.add('outflowHigh')
    if (forecast?.flow?.levels?.includes(850)) concepts.add('inflowLow')
    if (forecast?.availableFields.includes('shear200to850')) concepts.add('shear')
    if (forecast?.availableFields.includes('sst')) concepts.add('sst')
    if (forecast?.availableFields.includes('msl')) concepts.add('pressure')
    if (selectedEnsembleStorm) {
      concepts.add('probability')
      concepts.add('memberTracks')
    }
    if (tourSatelliteProduct) concepts.add('satelliteIR')
    concepts.add('track')
    concepts.add('hkDistance')
    return concepts
  }, [forecast, selectedEnsembleStorm, tourSatelliteProduct])

  const tourScene = useMemo<ResolvedTourScene | null>(() => {
    if (!tourSlide) return null
    return resolveTourScene(
      tourSlide.layers.show,
      availableTourConcepts,
      forecast?.availableFields ?? [],
      selectedEnsembleStorm !== null,
      language,
      { satelliteProductId: tourSlide.satellite?.productId ?? null },
    )
  }, [
    availableTourConcepts,
    forecast?.availableFields,
    language,
    selectedEnsembleStorm,
    tourSlide,
  ])

  // The storms that exist at the hour on screen, in the same order the panel's picker
  // offers them. The corner button uses this rather than the run's full track list: a
  // button that opened a picker of cyclones the map cannot show would be a way back to an
  // advisory that is not there.
  const stormsHere = useMemo(
    () =>
      [...stormsAtOffset(storms, offsetHours)].sort((left, right) =>
        left.id.localeCompare(right.id),
      ),
    [storms, offsetHours],
  )

  // The panel is the selected storm's detail view, so it only exists while the selected
  // storm exists at the hour on screen. A track can start late or end early; when the
  // playhead is outside it, the panel has nothing current to describe and the map is
  // clean. `panelOpen` remains the reader's intent, so closing the panel stays closed.
  const selectedStormHere =
    selectedStorm !== null && stormPointAtOffset(selectedStorm, offsetHours) !== undefined
  const panelVisible = panelOpen && selectedStormHere

  // The forecast-track view has no scalar field under it. The field key stays on wind so
  // the palette and legend code have a valid value, but the field itself is made
  // transparent below and the track layer is the only content on the map.
  const forecastTracksMode = chosenFieldKey === FORECAST_TRACKS_LAYER_KEY

  // The probability layer is a property of the selected storm, so a storm with no
  // members cannot show it. The effective key falls back here rather than in an effect:
  // a probability with no storm is not a layer, and choosing one in a state update would
  // render the blank layer once before the fallback landed.
  const requestedFieldKey = forecastTracksMode
    ? 'wind'
    : chosenFieldKey === STRIKE_PROBABILITY_KEY && !selectedEnsembleStorm
      ? 'wind'
      : (chosenFieldKey ?? 'wind')
  // A field-model preview may publish fewer layers than the primary run. If the saved
  // layer is not in the new manifest — a height or shear layer when AIGFS surface is
  // selected — draw wind rather than a layer that can never load. The layer list still
  // shows the unavailable row with a reason.
  const requestedPalette = fieldPalette(requestedFieldKey)
  const requestedModel = fieldModelById(fieldModels, fieldModelId) ?? fieldModels[0]
  const requestedModelSupportsLayer =
    isModelAgnosticLayer(requestedFieldKey) ||
    (requestedModel ? modelSupportsLayer(requestedModel, requestedFieldKey) : true)
  const requestedFlowLevel = flowLevelOfField(requestedFieldKey)
  const requestedFlowAvailable =
    requestedFlowLevel === null ||
    Boolean(forecast?.flow?.levels?.includes(requestedFlowLevel))
  const fieldKey =
    (forecast &&
      requestedPalette.field &&
      !forecast.availableFields.includes(requestedPalette.field)) ||
    !requestedModelSupportsLayer ||
    !requestedFlowAvailable
      ? 'wind'
      : requestedFieldKey

  // Every layer stays in the picker. Availability is applied as a disabled hint below;
  // removing a row would say the layer does not exist, when the truth is that this model
  // or this run does not carry it.
  const allPalettes = fieldPalettes()

  const activeSatelliteProduct = replay ? null : satelliteProduct(satelliteProductId)
  const satelliteMode = activeSatelliteProduct !== null
  useEffect(() => {
    if (!forecast) return
    const needed =
      satelliteMode ||
      satelliteInsetOpen ||
      infoTopic === DATA_UPDATES_TOPIC ||
      tourPhase !== 'idle'
    if (!needed) return
    let cancelled = false
    void forecast.loadSatelliteObservations().then(() => {
      if (!cancelled) setSatelliteLoadTick((value) => value + 1)
    })
    return () => {
      cancelled = true
    }
  }, [forecast, satelliteMode, satelliteInsetOpen, infoTopic, tourPhase])
  const satelliteStep = activeSatelliteProduct?.daily
    ? 1440
    : satelliteStepMinutes >= 1440
      ? 30
      : satelliteStepMinutes
  const satelliteState = useSatelliteFrames(
    activeSatelliteProduct,
    satelliteSpanHours,
    satelliteStep,
  )
  const satellitePlaybackFrames = satelliteState.frames
  const satelliteTimelineFrames = satelliteState.timelineFrames
  const satelliteFrames = satelliteTimelineFrames
  const satelliteLabelFrames = useMemo(() => {
    // The scrubber keeps every observation; labels are sampled so a multi-month
    // archive does not run thousands of date formatters on each render.
    const frames = satelliteTimelineFrames
    if (frames.length <= 2_000) return frames
    const stride = Math.ceil(frames.length / 2_000)
    return frames.filter(
      (_, index) => index === 0 || index === frames.length - 1 || index % stride === 0,
    )
  }, [satelliteTimelineFrames])
  const satelliteReady = satelliteState.status === 'ready' && satelliteFrames.length > 0
  const satelliteMaxOffset = satelliteReady
    ? satelliteFrames[satelliteFrames.length - 1].offsetHours
    : 0
  const satelliteOffset = Math.min(satelliteOffsetHours, satelliteMaxOffset)
  const satelliteFrameIndex = satelliteFrameIndexAtOffset(satelliteFrames, satelliteOffset)
  const satelliteFrame = activeSatelliteProduct
    ? satelliteFrameAtOffset(satelliteFrames, satelliteOffset)
    : null
  const satellitePlaybackStart = satellitePlaybackFrames[0]?.offsetHours ?? 0
  const { retry: retrySatellite } = satelliteState
  const refreshSatellite = useCallback(() => {
    // A retry must also replace the raster source. Clearing the tile cache alone leaves
    // MapLibre holding the transparent tile it already accepted for this frame.
    void clearSatelliteCache().finally(() => {
      setSatelliteRefreshRevision((value) => value + 1)
      retrySatellite()
    })
  }, [retrySatellite])
  const satelliteValue = activeSatelliteProduct
    ? satelliteLayerKey(activeSatelliteProduct.id)
    : null
  const activeSatelliteCovered =
    !activeSatelliteProduct ||
    !visibleBounds ||
    satelliteProductCoversBounds(activeSatelliteProduct, visibleBounds)
  const satelliteLayerGroups = useMemo(
    () =>
      replay
        ? []
        : [
            {
              key: 'satellite',
              label: t('satellite.group'),
              items: satelliteProducts().map((product) => {
                const covered =
                  !visibleBounds || satelliteProductCoversBounds(product, visibleBounds)
                return {
                  key: satelliteLayerKey(product.id),
                  label: t(product.labelKey),
                  disabled: !covered,
                  hint: covered ? undefined : t('satellite.noCoverage'),
                }
              }),
            },
          ],
    [replay, t, visibleBounds],
  )

  const radarBestMode = radarProductId === RADAR_BEST_KEY
  const activeRadarProduct = replay ? null : resolveRadarProduct(radarProductId, visibleBounds)
  const radarMode = !replay && radarProductId !== null
  // Best radar changes product as the map moves. Derive the effective window and interval
  // from the current source instead of writing them back to state in an effect: a state
  // update would render the old product once more and is exactly the cascading render the
  // hook rules warn about.
  const effectiveRadarSpanHours = activeRadarProduct
    ? Math.min(radarSpanHours, activeRadarProduct.maxSpanHours)
    : radarSpanHours
  const effectiveRadarStepMinutes = activeRadarProduct
    ? Math.max(radarStepMinutes, activeRadarProduct.cadenceMinutes)
    : radarStepMinutes
  const radarState = useRadarFrames(
    activeRadarProduct,
    effectiveRadarSpanHours,
    effectiveRadarStepMinutes,
  )
  const radarPlaybackFrames = radarState.frames
  const radarTimelineFrames = radarState.timelineFrames
  const radarFrames = radarTimelineFrames
  const radarReady = radarState.status === 'ready' && radarFrames.length > 0
  const radarMaxOffset = radarReady ? radarFrames[radarFrames.length - 1].offsetHours : 0
  const radarOffset = Math.min(radarOffsetHours, radarMaxOffset)
  const radarFrameIndex = radarFrameIndexAtOffset(radarFrames, radarOffset)
  const radarFrame = activeRadarProduct
    ? radarFrameAtOffset(radarFrames, radarOffset)
    : null
  const radarPlaybackStart = radarPlaybackFrames[0]?.offsetHours ?? 0
  const { retry: retryRadar } = radarState
  const refreshRadar = useCallback(() => {
    setRadarRefreshRevision((value) => value + 1)
    retryRadar()
  }, [retryRadar])
  const radarValue = radarBestMode
    ? RADAR_BEST_KEY
    : activeRadarProduct
      ? radarLayerKey(activeRadarProduct.id)
      : null
  const activeRadarCovered =
    !activeRadarProduct ||
    !visibleBounds ||
    radarProductCoversBounds(activeRadarProduct, visibleBounds)
  const radarLayerGroups = useMemo(() => {
    if (replay) return []
    const best = resolveRadarProduct(RADAR_BEST_KEY, visibleBounds)
    return [
      {
        key: 'radar',
        label: t('radar.group'),
        items: [
          {
            key: RADAR_BEST_KEY,
            label: t('radar.best'),
            disabled: !best,
            hint: best ? undefined : t('radar.noCoverage'),
          },
          ...radarProducts().map((product) => {
            const covered =
              !visibleBounds || radarProductCoversBounds(product, visibleBounds)
            return {
              key: radarLayerKey(product.id),
              label: t(product.labelKey),
              disabled: !covered,
              hint: covered ? undefined : t('radar.noCoverage'),
            }
          }),
        ],
      },
    ]
  }, [replay, t, visibleBounds])

  const forecastTrackLayerGroups = useMemo(() => {
    const available = availableForecastTracks.length > 0
    return [
      {
        key: 'ensemble',
        label: t('group.ensemble'),
        items: [
          {
            key: FORECAST_TRACKS_LAYER_KEY,
            label: t('forecastTracks.layer'),
            disabled: !available,
            hint: available ? undefined : t('forecastTracks.unavailable'),
          },
        ],
      },
    ]
  }, [t, availableForecastTracks])

  const observationMode = satelliteMode || radarMode

  // Only models that publish the current field layer appear in the switch. Synthetic
  // layers with no field dependency (probability, forecast tracks) and observation
  // products have no meaningful model choice, so the switch is absent there.
  const eligibleFieldModels =
    replay || observationMode || forecastTracksMode || isModelAgnosticLayer(fieldKey)
      ? []
      : modelsForLayer(fieldModels, fieldKey)
  // The selected model is the one whose data is actually loaded, even when it cannot
  // draw the current layer. Falling back to the first eligible model here would label
  // an AIGFS-only layer as AIFS and hide the real reason it is unavailable.
  const activeFieldModel = replay
    ? fieldModelById(fieldModels, 'aifs') ?? fieldModels[0]
    : fieldModelById(fieldModels, fieldModelId) ??
      eligibleFieldModels[0] ??
      fieldModels[0]

  const layerUnavailable = useMemo(() => {
    const hints = new Map<string, string>()
    for (const palette of fieldPalettes()) {
      if (isModelAgnosticLayer(palette.key)) {
        if (palette.source === 'ensemble' && !selectedEnsembleStorm) {
          hints.set(palette.key, t('fieldModel.runUnavailable'))
        }
        continue
      }
      if (activeFieldModel && !modelSupportsLayer(activeFieldModel, palette.key)) {
        hints.set(
          palette.key,
          t('fieldModel.layerUnavailable', { model: activeFieldModel.name }),
        )
        continue
      }
      if (palette.source === 'flow') {
        const level = flowLevelOfField(palette.key)
        if (
          !forecast?.flow ||
          level === null ||
          !(forecast.flow.levels ?? []).includes(level)
        ) {
          hints.set(palette.key, t('fieldModel.runUnavailable'))
        }
        continue
      }
      if (palette.field && forecast && !forecast.availableFields.includes(palette.field)) {
        hints.set(palette.key, t('fieldModel.runUnavailable'))
      }
    }
    return hints
  }, [activeFieldModel, forecast, selectedEnsembleStorm, t])

  const observationState = satelliteMode ? satelliteState : radarState
  const observationPlaybackFrames = satelliteMode ? satellitePlaybackFrames : radarPlaybackFrames
  const observationLabelFrames = satelliteMode ? satelliteLabelFrames : radarTimelineFrames
  const observationReady = satelliteMode ? satelliteReady : radarReady
  const observationMaxOffset = satelliteMode ? satelliteMaxOffset : radarMaxOffset
  const observationOffset = satelliteMode ? satelliteOffset : radarOffset
  const observationStep = satelliteMode ? satelliteStep : effectiveRadarStepMinutes
  const observationPlaybackStart = satelliteMode ? satellitePlaybackStart : radarPlaybackStart

  const maxOffset = forecast?.frames[forecast.frames.length - 1]?.offsetHours ?? 72
  // The selected colour scale is applied here, not only in the map, so the legend
  // gradient is built from the same stops the layer is painted with. Resolving it in
  // one place and passing the result down is what keeps the two from disagreeing,
  // which is the failure that matters: a legend showing a different ramp from the map
  // is worse than no legend at all.
  // The same choice the map makes, from the same helper, or the legend ends up showing a ramp
  // the layer is not painted with -- which is the failure that matters: a legend that disagrees
  // with the map is worse than no legend. The mask is applied below, by `activePalette`, so this
  // is only deciding *which field* the layer is showing.
  const basePalette = withWindColorScale(
    steeringBandOfField(fieldKey) !== null
      ? steeringPalette(fieldKey)
      : fieldPalette(fieldKey),
    colorScale,
  )

  const maskActive = basePalette.maskBelow !== null
  // The threshold slider brackets the published threshold rather than being derived
  // from the top of the range. Measuring the window down from the maximum only works
  // for a field whose mask sits at its top end, which is true of a geopotential
  // ribbon and false of a thresholded field: on a narrow scale that window was
  // 4 m/s threshold was clamped to one end of it and the control was unusable.
  const maskSpan = basePalette.max - basePalette.min
  const publishedThreshold = basePalette.maskBelow ?? basePalette.max
  const publishedBand = basePalette.maskBand || maskSpan * 0.05
  const maskReach = MASK_WINDOW_BANDS * publishedBand
  const maskMin = Math.max(basePalette.min, publishedThreshold - maskReach)
  const maskMax = Math.min(basePalette.max, publishedThreshold + maskReach)
  const maskStep = Math.max(1, Math.round(maskSpan / 200))
  // The fade width is bracketed around the published band rather than by an absolute
  // range. The old 5-80 window was metres at 500 hPa and clamped a rain or cloud band of
  // 4 m/s up to 5, so the published gradient could not be shown at all.
  const bandMin = Math.max(maskStep, publishedBand / 2)
  const bandMax = Math.max(bandMin, Math.min(maskSpan / 2, publishedBand * 4))
  const activePalette = maskActive && maskEnabled
    ? { ...basePalette, maskBelow, maskBand }
    : basePalette
  const activeLayerValue = forecastTracksMode
    ? FORECAST_TRACKS_LAYER_KEY
    : satelliteMode && satelliteValue
      ? satelliteValue
      : radarMode && radarValue
        ? radarValue
        : fieldKey
  const activeLayerName = forecastTracksMode
    ? t('forecastTracks.layer')
    : satelliteMode && activeSatelliteProduct
      ? t('field.displayName', {
          group: t('satellite.group'),
          item: t(activeSatelliteProduct.labelKey),
        })
      : radarMode
        ? t('field.displayName', {
            group: t('radar.group'),
            item: t(radarBestMode ? 'radar.best' : activeRadarProduct?.labelKey ?? 'radar.group'),
          })
        : fieldDisplayName(activePalette.key, t)

  const satelliteOverlay = useMemo<SatelliteOverlay | null>(() => {
    if (!activeSatelliteProduct || !satelliteFrame) return null
    return {
      product: activeSatelliteProduct,
      frames: satelliteFrames,
      frame: satelliteFrame,
      frameIndex: satelliteFrameIndex,
      opacity: satelliteOpacity,
      playing: isPlaying,
      revision: satelliteRefreshRevision,
    }
  }, [
    activeSatelliteProduct,
    satelliteFrames,
    satelliteFrame,
    satelliteFrameIndex,
    satelliteOpacity,
    isPlaying,
    satelliteRefreshRevision,
  ])

  const radarOverlay = useMemo<RadarOverlay | null>(() => {
    if (!activeRadarProduct || !radarFrame) return null
    return {
      product: activeRadarProduct,
      frames: radarFrames,
      frame: radarFrame,
      frameIndex: radarFrameIndex,
      opacity: radarOpacity,
      playing: isPlaying,
      revision: radarRefreshRevision,
    }
  }, [
    activeRadarProduct,
    radarFrames,
    radarFrame,
    radarFrameIndex,
    radarOpacity,
    isPlaying,
    radarRefreshRevision,
  ])
  // The bar spans the ramp, so the colour scale starts at the threshold. The tick
  // values themselves are published per level and never move; one that falls
  // outside the current ramp is dropped rather than repositioned, so the numbers
  // stay true and the reader sees which of them the ramp still covers.
  // From the live threshold and band, not the published ones, so moving either
  // control rescales the bar and drops the fixed ticks it no longer covers. Using
  // the published pair left the bar showing a range the map was no longer drawing.
  const rampStart = activePalette.maskBelow ?? basePalette.min
  const rampEnd = rampStart + (activePalette.maskBand || basePalette.max - basePalette.min)
  const legendThreshold = maskActive && maskEnabled ? Math.round(rampStart) : null
  const legendValues = basePalette.ticks.filter(
    (tick) => tick >= rampStart - 1 && tick <= rampEnd + 1,
  )
  const legendTicks = layoutVerticalLegendTicks(
    legendThreshold === null ? legendValues : [...new Set([...legendValues, legendThreshold])].sort((a, b) => a - b),
    rampStart,
    rampEnd,
    legendBarHeight,
    legendThreshold,
  )
  // The unit header is the low end of the bar, so it uses the same colour the ramp starts
  // with. A white label on a dark low colour is legible without a plate; the CSS adds a
  // shadow for the lighter ramps. A masked single-hue ramp starts transparent, and the
  // header has to be transparent too or it would be the one opaque pixel in a block that
  // is otherwise the map. The legend draws a light edge in that case.
  const legendLowColor = fieldColor(activePalette, rampStart)
  const legendLowTransparent = fieldGradientStartsTransparent(activePalette)
  const legendTransparentMiddle = fieldGradientHasTransparentMiddle(activePalette)
  // The tick inside the transparent band is drawn dark on the legend's white backing;
  // every other tick keeps the white type it needs over the saturated colours.
  const legendNeutralCenter = legendTransparentMiddle
    ? (activePalette.alphaCenter ?? null)
    : null
  const legendLowColorCss = legendLowTransparent
    ? `rgba(${legendLowColor[0]}, ${legendLowColor[1]}, ${legendLowColor[2]}, 0)`
    : `rgb(${legendLowColor[0]}, ${legendLowColor[1]}, ${legendLowColor[2]})`
  // The high end of the bar. A transparent-low legend carries it into the foot of the
  // block: otherwise the colour stops at the last label and the padding below is the
  // map, which reads as the bar having been cut off short of its own edge.
  const legendHighColor = fieldColor(activePalette, rampEnd)
  const legendHighColorCss = `rgb(${legendHighColor[0]}, ${legendHighColor[1]}, ${legendHighColor[2]})`
  // The raster the probability layer samples, computed only when that layer is the one
  // on screen. The map samples the same cached field, so the figure in the probe is the
  // number the colour under the pointer was chosen from.
  const strikeField = useMemo(
    () =>
      fieldKey === STRIKE_PROBABILITY_KEY && selectedEnsembleStorm
        ? strikeProbabilityField(
            selectedEnsembleStorm,
            selectedEnsembleDocument?.ensembleSize ?? 0,
          )
        : null,
    [fieldKey, selectedEnsembleStorm, selectedEnsembleDocument],
  )
  // The layer's own figure at the clicked point. The rule lives in probeFigureForLayer
  // rather than inline here, so the mapping from layer to number is unit-tested instead
  // of only exercised through clicks.
  const probeScalar =
    probePoint && forecast
      ? probeFigureForLayer({
          longitude: probePoint.longitude,
          latitude: probePoint.latitude,
          offsetHours,
          layerKey: activePalette.key,
          field: activePalette.field,
          sampleWind: (longitude, latitude, hours) =>
            forecast.sample(
              longitude,
              latitude,
              hours,
              windAlignmentOn
                ? windAlignmentForOffset(displayStorm, hours, forecast.frames)
                : null,
            ),
          sampleField: (name, longitude, latitude, hours) =>
            forecast.sampleField(name, longitude, latitude, hours),
          sampleProbability: (longitude, latitude) =>
            strikeField
              ? strikeField.probabilityAtLonLat(longitude, latitude) * 100
              : Number.NaN,
          sampleFlow: (longitude, latitude, hours) => {
            const level = flowLevelOfField(activePalette.key)
            if (level === null || !forecast.flow) return Number.NaN
            const offsets = forecast.flow.leadTimes?.map((step) => step.offsetHours) ?? []
            // The probe reads the field the layer is actually drawing, which advances on
            // the flow clock rather than at the raw playhead position.
            const pair = flowTimePair(offsets, flowOffsetForTimeline(hours))
            if (!pair) return Number.NaN
            const lower = forecast.flowFieldsAt(level, pair.lower)
            const upper = pair.upper === pair.lower
              ? lower
              : forecast.flowFieldsAt(level, pair.upper)
            if (lower && upper) {
              return sampleFlowDivergenceBetween(
                lower,
                upper,
                pair.alpha,
                longitude,
                latitude,
              )
            }
            const grid = lower ?? upper
            return grid ? sampleFlowDivergence(grid, longitude, latitude) : Number.NaN
          },
        })
      : null
  const probeHasValue = probeScalar !== null && Number.isFinite(probeScalar)
  const probePinned = probePoint?.pinned === true

  const selectField = useCallback(
    (nextKey: string) => {
      if (satelliteProductId) setIsPlaying(false)
      if (satelliteProductId) setSatelliteInsetOpen(false)
      setSatelliteProductId(null)
      satelliteAutoKeyRef.current = ''
      if (radarProductId) setIsPlaying(false)
      setRadarProductId(null)
      radarAutoKeyRef.current = ''
      const previous = chosenFieldKey ? fieldPalette(chosenFieldKey).field : null
      chosenFieldKeyRef.current = nextKey
      setChosenFieldKey(nextKey)
      const spec = fieldPalette(nextKey)
      // Each level publishes its own mask default, derived from that level's
      // distribution. Carrying the previous level's threshold across would leave
      // it sitting at an arbitrary point in the new range.
      if (spec.maskBelow !== null) {
        setMaskBelow(spec.maskBelow)
        setMaskBand(spec.maskBand)
      }
      if (!spec.field || !forecast) {
        setFieldRevision((value) => value + 1)
        return
      }
      // Whatever the previous layer was fetching is now unwanted. Cycling through four
      // layers should cost one fetch, the last one, rather than four of them racing to
      // land in a field the reader has already moved on from.
      if (previous && previous !== spec.field) forecast.cancelField(previous)
      // One position, not the whole field: at 25 frames a field is 50MB and the reader
      // is looking at one of them.
      if (forecast.hasFieldAt(spec.field, offsetHours)) {
        setFieldRevision((value) => value + 1)
        return
      }
      void forecast.loadFieldAt(spec.field, offsetHours).then((loaded) => {
        if (chosenFieldKeyRef.current !== nextKey) return
        if (loaded) setFieldRevision((value) => value + 1)
      })
    },
    [forecast, chosenFieldKey, offsetHours, satelliteProductId, radarProductId],
  )

  const changeFieldModel = useCallback(
    (id: string) => {
      if (id === fieldModelId) return
      preservedFieldOffset.current = offsetHours
      setFieldModelId(id)
      rememberFieldModel(id)
      setIsPlaying(false)
      // Keep the current map and layer visible while the new field manifest loads.
      setFieldLoading(true)
    },
    [fieldModelId, offsetHours],
  )

  const activateSatellite = useCallback((id: string, observedAt?: string) => {
    const product = satelliteProduct(id)
    if (!product) return
    setIsPlaying(false)
    setSatelliteProductId(id)
    setSatelliteTarget(observedAt ?? null)
    setSatelliteOffsetHours(Number.POSITIVE_INFINITY)
    setRadarProductId(null)
    radarAutoKeyRef.current = ''
    setProbePoint(null)
    // A daily product has one frame per day; keeping a ten-minute interval would
    // promise an animation the source cannot supply. The reverse is also true when
    // the reader moves from a daily product back to a geostationary one.
    setSatelliteStepMinutes((current) =>
      product.daily ? 1440 : current === 1440 ? 30 : current,
    )
  }, [])

  const activateRadar = useCallback((id: string) => {
    const product = resolveRadarProduct(id, visibleBounds)
    if (!product) return
    setIsPlaying(false)
    setSatelliteProductId(null)
    satelliteAutoKeyRef.current = ''
    setSatelliteInsetOpen(false)
    setRadarProductId(id)
    setRadarOffsetHours(Number.POSITIVE_INFINITY)
    setRadarSpanHours((current) => Math.min(current, product.maxSpanHours))
    // Each source has its own native cadence. Carrying a 30-minute choice from a
    // ten-minute composite to a six-minute HKO loop would silently skip frames.
    setRadarStepMinutes(product.defaultStepMinutes)
    setProbePoint(null)
  }, [visibleBounds])

  const activateForecastTracks = useCallback(() => {
    setIsPlaying(false)
    setSatelliteProductId(null)
    satelliteAutoKeyRef.current = ''
    setSatelliteInsetOpen(false)
    setRadarProductId(null)
    radarAutoKeyRef.current = ''
    setProbePoint(null)
    chosenFieldKeyRef.current = FORECAST_TRACKS_LAYER_KEY
    setChosenFieldKey(FORECAST_TRACKS_LAYER_KEY)
  }, [])

  const selectMapLayer = useCallback(
    (key: string, observedAt?: string) => {
      if (key === FORECAST_TRACKS_LAYER_KEY) {
        activateForecastTracks()
        return
      }
      const satelliteId = satelliteProductIdOfLayerKey(key)
      if (satelliteId) {
        activateSatellite(satelliteId, observedAt)
        return
      }
      if (key === RADAR_BEST_KEY) {
        activateRadar(RADAR_BEST_KEY)
        return
      }
      const radarId = radarProductIdOfLayerKey(key)
      if (radarId) {
        activateRadar(radarId)
        return
      }
      selectField(key)
    },
    [activateForecastTracks, activateRadar, activateSatellite, selectField],
  )

  const changeSatelliteSpan = useCallback((hours: number) => {
    setIsPlaying(false)
    setSatelliteOffsetHours(Number.POSITIVE_INFINITY)
    setSatelliteSpanHours(hours)
    saveSatelliteSpan(hours)
    satelliteAutoKeyRef.current = ''
  }, [])

  const changeSatelliteStep = useCallback((minutes: number) => {
    setIsPlaying(false)
    setSatelliteOffsetHours(Number.POSITIVE_INFINITY)
    setSatelliteStepMinutes(minutes)
    saveSatelliteStep(minutes)
    satelliteAutoKeyRef.current = ''
  }, [])

  const changeSatelliteOpacity = useCallback((value: number) => {
    setSatelliteOpacity(value)
    saveSatelliteOpacity(value)
  }, [])

  const changeRadarSpan = useCallback((hours: number) => {
    setIsPlaying(false)
    setRadarOffsetHours(Number.POSITIVE_INFINITY)
    setRadarSpanHours(hours)
    saveRadarSpan(hours)
    radarAutoKeyRef.current = ''
  }, [])

  const changeRadarStep = useCallback((minutes: number) => {
    setIsPlaying(false)
    setRadarOffsetHours(Number.POSITIVE_INFINITY)
    setRadarStepMinutes(minutes)
    saveRadarStep(minutes)
    radarAutoKeyRef.current = ''
  }, [])

  const changeRadarOpacity = useCallback((value: number) => {
    setRadarOpacity(value)
    saveRadarOpacity(value)
  }, [])

  // Fetch the opening layer before the palette asks for it. Every state update is inside
  // the promise, because setting state synchronously in an effect body is a second render
  // pass for no benefit.
  useEffect(() => {
    if (chosenFieldKey !== null || !forecast) return
    const spec = fieldPalette('wind')
    if (!spec.field || forecast.hasFieldAt(spec.field, offsetHours)) return
    let cancelled = false
    void forecast.loadFieldAt(spec.field, offsetHours).then((loaded) => {
      if (cancelled || !loaded) return
      setFieldRevision((value) => value + 1)
    })
    return () => {
      cancelled = true
    }
  }, [chosenFieldKey, forecast, offsetHours])

  // Ridge and trough axes belong to the height-field overlays. Loading them on open
  // made every reader pay for a document the wind view never draws. They are fetched
  // the first time a height layer is selected, and the loader caches the request.
  useEffect(() => {
    if (!forecast || !/^gh\d+$/.test(fieldKey)) return
    let cancelled = false
    void Promise.all([forecast.loadRidges(), forecast.loadTroughs()]).then(
      ([ridges, troughs]) => {
        if (cancelled) return
        setForecast((current) => {
          if (!current || (current.ridges === ridges && current.troughs === troughs)) {
            return current
          }
          return { ...current, ridges, troughs }
        })
      },
    )
    return () => {
      cancelled = true
    }
  }, [fieldKey, forecast])

  /**
   * Measure the vertical ramp as a callback ref.
   *
   * The ramp is not mounted while a status card replaces it, so an effect keyed only on
   * the palette would miss the element when it came back. The ref runs on mount, unmount
   * and remount; the observer follows changes in the responsive bar height.
   */
  const measureLegendBar = useCallback((element: HTMLDivElement | null) => {
    legendBarObserver.current?.disconnect()
    if (!element) {
      legendBarObserver.current = null
      return
    }
    const measure = () => setLegendBarHeight(element.getBoundingClientRect().height)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    legendBarObserver.current = observer
  }, [])

  const unpinProbe = useCallback(() => {
    setProbePoint((current) => (current ? { ...current, pinned: false } : current))
    setProbeCopied(false)
  }, [])


  useEffect(() => {
    if (!probeCopied) return
    const timer = window.setTimeout(() => setProbeCopied(false), 1400)
    return () => window.clearTimeout(timer)
  }, [probeCopied])

  // What the track says, derived from the run's steps rather than from a fixed layout.
  // In observed mode the same timeline is driven by the selected observation product's
  // frame list instead.
  const activeOffset = observationMode ? observationOffset : offsetHours
  const activeMaxOffset = observationMode ? observationMaxOffset : maxOffset
  const activeFrames = useMemo<{ offsetHours: number; validTime: string }[]>(
    () =>
      observationMode
        ? observationLabelFrames.map((frame) => ({
            offsetHours: frame.offsetHours,
            validTime: frame.validTime,
          }))
        : forecast?.frames ?? [],
    [observationMode, observationLabelFrames, forecast],
  )
  const trackLabels = useMemo(
    () => timelineTicks(activeFrames, locale),
    [activeFrames, locale],
  )

  // Day labels plus the two ends, with a repeated day dropped. The last day of a run is
  // often only one or two steps long, so the step that opens it and the end of the run are
  // the same day, and labelling both puts the same day and weekday on the track twice.
  const labelledTicks = useMemo(() => {
    const candidates = trackLabels
      .filter((tick) => tick.startsDay || tick.edge)
      .filter((tick, index, kept) => index === 0 || kept[index - 1].dayLabel !== tick.dayLabel)
    // A full-year satellite range has hundreds of day labels. Keep the ends and sample
    // the interior so the labels remain readable instead of overlapping into a smear.
    const maxLabels = 12
    if (candidates.length <= maxLabels) return candidates
    const stride = Math.ceil(candidates.length / maxLabels)
    return candidates.filter(
      (_, index) => index === 0 || index === candidates.length - 1 || index % stride === 0,
    )
  }, [trackLabels])

  // The offsets the run actually publishes. The gap between them is drawn as the tick
  // row rather than imposed on the slider, which moves continuously: those steps are
  // where data exists, not the only places the reader is allowed to look from.
  const stepOffsets = useMemo(() => forecast?.fieldOffsets ?? [], [forecast])
  const activeStepOffsets = useMemo(
    () =>
      observationMode
        ? observationPlaybackFrames.map((frame) => frame.offsetHours)
        : stepOffsets,
    [observationMode, observationPlaybackFrames, stepOffsets],
  )

  /**
   * Put the playhead on the newest frame when a product or window first becomes ready.
   *
   * Keyed by the request, not by the frame array: a refetch that returns the same
   * window should not move a reader who is halfway through the loop back to the end.
   */
  useEffect(() => {
    if (!activeSatelliteProduct || !satelliteReady) return
    const key = `${activeSatelliteProduct.id}:${satelliteSpanHours}:${satelliteStep}`
    if (satelliteAutoKeyRef.current === key) return
    satelliteAutoKeyRef.current = key
    setSatelliteOffsetHours(satelliteMaxOffset)
  }, [
    activeSatelliteProduct,
    satelliteReady,
    satelliteSpanHours,
    satelliteStep,
    satelliteMaxOffset,
  ])

  // An advisory link names the analysis image, not the newest frame the loop opens on.
  // The frames arrive after the product is selected, so the requested time is held until
  // they are ready and then matched to the nearest observation. The effect above runs
  // first when a product is newly opened; this one overrides it only when a target asked.
  useEffect(() => {
    if (!satelliteMode || !satelliteReady || !satelliteTarget) return
    const target = nearestSatelliteFrameOffset(satelliteFrames, satelliteTarget)
    if (target === null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSatelliteTarget(null)
      return
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSatelliteOffsetHours(target)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSatelliteTarget(null)
  }, [satelliteMode, satelliteReady, satelliteFrames, satelliteTarget])

  useEffect(() => {
    if (!activeRadarProduct || !radarReady) return
    const key = `${activeRadarProduct.id}:${effectiveRadarSpanHours}:${effectiveRadarStepMinutes}`
    if (radarAutoKeyRef.current === key) return
    radarAutoKeyRef.current = key
    setRadarOffsetHours(radarMaxOffset)
  }, [
    activeRadarProduct,
    radarReady,
    effectiveRadarSpanHours,
    effectiveRadarStepMinutes,
    radarMaxOffset,
  ])

  /**
   * Move the playhead to a published step and ask for what that needs.
   *
   * Snapping is what makes one file per position exact. A fractional offset sits between
   * two frames and needs both of them blended, so fetching a position at a time would
   * mean fetching two and a blend that shows something the model never published.
   */
  const nearestOffset = useCallback(
    (requested: number) => stepOffsets.reduce(
      (best, offset) => (Math.abs(offset - requested) < Math.abs(best - requested) ? offset : best),
      stepOffsets[0] ?? requested,
    ),
    [stepOffsets],
  )

  /**
   * The offset the pointer is over on the timeline, or null when it is not on it.
   *
   * Kept apart from `offsetHours` deliberately: the playhead only moves when the reader
   * commits to a position, so the hover readout can say where they are pointing without
   * moving the map underneath them.
   */
  const [hoverOffsetHours, setHoverOffsetHours] = useState<number | null>(null)
  // Held beside the offset rather than recomputed in the render, so the pointer pill and
  // the value it describes are positioned from one number and cannot disagree.
  const [hoverPercent, setHoverPercent] = useState(0)
  const currentPercent = offsetAtPercent(activeOffset, activeMaxOffset)

  /** True between pointerdown and pointerup, so leaving the strip mid-drag is not a leave. */
  const dragRef = useRef(false)

  /**
   * Put the playhead under the pointer, and say what that is.
   *
   * Reads the strip's own rectangle, which is the same width as the input's box, so the
   * hour a click lands on and the hour the readout names come from one calculation.
   */
  const movePlayheadTo = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (activeMaxOffset <= 0) return
      const element = event.currentTarget
      const rect = element.getBoundingClientRect()
      // The track inset comes from CSS rather than from a number repeated here, so the
      // two cannot disagree: if they did, the readout would describe a different hour
      // from the one a click on the same pixel would land on.
      const inset = Number.parseFloat(
        getComputedStyle(element).getPropertyValue('--timeline-thumb-outer-width'),
      )
      const offset = offsetAtPointer(
        event.clientX, rect.left, rect.width, activeMaxOffset,
        Number.isFinite(inset) ? inset / 2 : 0,
      )
      setHoverOffsetHours(offset)
      setHoverPercent(offsetAtPercent(offset, activeMaxOffset))
      // Only while dragging. A press sets the position; a hover must not, or simply
      // reading the timeline would drag the playhead along with the pointer.
      if (dragRef.current) {
        setIsPlaying(false)
        if (satelliteMode) setSatelliteOffsetHours(offset)
        else if (radarMode) setRadarOffsetHours(offset)
        else setOffsetHours(offset)
      }
    },
    [activeMaxOffset, satelliteMode, radarMode],
  )

  const formatHoverTime = useCallback((hours: number): string => {
    if (observationMode) {
      const frame = satelliteMode
        ? satelliteFrameAtOffset(satelliteFrames, hours)
        : radarFrameAtOffset(radarFrames, hours)
      if (!frame) return '—'
      const instant = new Date(frame.validTime)
      if (observationState.spanHours > 24) {
        const date = new Intl.DateTimeFormat(locale, {
          timeZone: DISPLAY_TIME_ZONE,
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        }).format(instant)
        return `${date} ${formatClock(instant, locale)}`
      }
      return formatClock(instant, locale)
    }
    const instant = validTimeAt(forecast?.frames ?? [], hours)
    if (!instant) return t('map.status.noRun')
    return formatClock(instant, locale)
  }, [
    forecast,
    locale,
    observationMode,
    observationState.spanHours,
    radarFrames,
    satelliteFrames,
    satelliteMode,
    t,
  ])

  const seek = useCallback(
    (requested: number) => {
      const offsets = activeStepOffsets
      if (offsets.length === 0) {
        if (satelliteMode) setSatelliteOffsetHours(requested)
        else if (radarMode) setRadarOffsetHours(requested)
        else setOffsetHours(requested)
        return
      }
      const snapped = offsets.reduce(
        (best, offset) =>
          Math.abs(offset - requested) < Math.abs(best - requested) ? offset : best,
        offsets[0],
      )
      if (satelliteMode) setSatelliteOffsetHours(snapped)
      else if (radarMode) setRadarOffsetHours(snapped)
      else setOffsetHours(snapped)
    },
    [activeStepOffsets, satelliteMode, radarMode],
  )

  /**
   * Move the playhead to a time named in the advisory.
   *
   * Deliberately not `seek`: the six-hour buttons snap to a published step because they are
   * moving one step, but "約3小時後" names a moment between two steps. The timeline is
   * continuous and the field already blends the frames either side, so the reader gets the
   * time the advisory named rather than the nearest boundary. Playback stops so a running
   * loop does not immediately carry the playhead away from the chosen moment.
   */
  const jumpToAdvisoryTime = useCallback(
    (requested: number) => {
      if (!Number.isFinite(requested)) return
      setIsPlaying(false)
      if (satelliteMode) {
        setSatelliteProductId(null)
        satelliteAutoKeyRef.current = ''
      }
      if (radarMode) {
        setRadarProductId(null)
        radarAutoKeyRef.current = ''
      }
      setOffsetHours(Math.min(Math.max(requested, 0), maxOffset))
    },
    [maxOffset, satelliteMode, radarMode],
  )

  /**
   * The published step either side of the playhead, which is where the six-hour buttons go.
   *
   * Null at either end of the run, which is also what disables the buttons: there is no
   * further step to move to, and saying so beats a button that does nothing.
   */
  const previousStepOffset = useMemo(
    () => adjacentStepOffset(activeStepOffsets, activeOffset, -1),
    [activeOffset, activeStepOffsets],
  )
  const nextStepOffset = useMemo(
    () => adjacentStepOffset(activeStepOffsets, activeOffset, 1),
    [activeOffset, activeStepOffsets],
  )

  /**
   * Open a layer from the advisory, and move the clock when the clause names a time.
   *
   * The advisory describes the whole run, so "the ridge retreats by +36 h" is about a
   * different hour from the one the reader may be looking at. The link carries that hour;
   * selecting the layer without it would show the right field at the wrong moment.
   */
  const openAdvisoryLayer = useCallback(
    (key: string, at?: number, observedAt?: string) => {
      // Satellite clauses carry `sat:<product>` keys, which the field selector cannot
      // resolve. selectMapLayer dispatches both kinds to the same controls as the picker.
      // The observation time is passed only to observed layers; a forecast link moves
      // the playhead through the separate jump below.
      selectMapLayer(key, observedAt)
      // Use the advisory jump rather than seek: seek reads satelliteMode from the render
      // that preceded selectMapLayer, so a link clicked while the satellite layer is open
      // moved the satellite clock instead of the forecast playhead. jumpToAdvisoryTime
      // leaves observed mode itself and clamps to the run.
      if (typeof at === 'number' && Number.isFinite(at)) jumpToAdvisoryTime(at)
    },
    [jumpToAdvisoryTime, selectMapLayer],
  )

  // The playhead restarts at the first published step. Held in a ref rather than read
  // from an array in the closure, because depending on the array restarts this effect
  // whenever its identity changes, and a 50ms timer that is cleared and re-armed on
  // every render never fires at all. That is what made playback crawl.
  // The selected layer gets the same treatment, and reports how much of it is here.
  // The wind is two manifest fields rather than one, so it goes through the same hook as
  // an array of names. It used to have a prefetcher of its own beside this one, which
  // meant a second set of look-ahead states that nothing reported on.
  const windOnly = fieldKey === 'wind'
  // The wind particles are drawn on every forecast layer, not only on the wind layer. Their
  // fields therefore have to be prefetched with whichever field is painted; otherwise a
  // timeline move on a height, rain or outflow layer fetches that field but leaves the
  // particles sampling wind that was never loaded.
  const particleWindNeeded =
    !observationMode && !forecastTracksMode && steeringBandOfField(fieldKey) === null
  const prefetch = useFieldPrefetch({
    forecast,
    field: observationMode ? null : windOnly ? WIND_FIELDS : fieldPalette(fieldKey).field,
    overlay: particleWindNeeded ? WIND_FIELDS : NO_FIELDS,
    offsets: observationMode ? [] : stepOffsets,
    offsetHours: observationMode ? 0 : offsetHours,
    playing: !observationMode && isPlaying,
  })

  // The prefetched frames, as contiguous stretches of the timeline's usable track. A
  // frame covers the band between the midpoints to its neighbours, so a run of resident
  // frames reads as one solid piece rather than a row of dots. Observed mode has no
  // forecast field to report, so the strip stays empty.
  const loadedSpans = useMemo(() => {
    if (observationMode) return []
    const residentOffsets = prefetch.loadedOffsets
    if (residentOffsets.length === 0 || stepOffsets.length === 0 || maxOffset <= 0) return []
    const resident = new Set(residentOffsets)
    const spans: { key: string; left: number; width: number }[] = []
    const add = (first: number, last: number) => {
      const leftOffset =
        first === 0 ? 0 : (stepOffsets[first - 1] + stepOffsets[first]) / 2
      const rightOffset =
        last === stepOffsets.length - 1
          ? maxOffset
          : (stepOffsets[last] + stepOffsets[last + 1]) / 2
      spans.push({
        key: `${stepOffsets[first]}-${stepOffsets[last]}`,
        left: (leftOffset / maxOffset) * 100,
        width: ((rightOffset - leftOffset) / maxOffset) * 100,
      })
    }
    let start = -1
    for (let index = 0; index < stepOffsets.length; index += 1) {
      if (resident.has(stepOffsets[index])) {
        if (start === -1) start = index
      } else if (start !== -1) {
        add(start, index - 1)
        start = -1
      }
    }
    if (start !== -1) add(start, stepOffsets.length - 1)
    return spans
  }, [prefetch.loadedOffsets, stepOffsets, maxOffset, observationMode])

  /**
   * What the map is showing, as opposed to what the playhead is asking for.
   *
   * The three states are ordered by how badly they mislead. Pending means the map is
   * painting an earlier hour than the panel says. Failed means it is painting that same
   * earlier hour and is never going to catch up. Empty means it has caught up and the
   * frame genuinely has nothing in it, which is a different answer and needs a different
   * sentence.
   */
  // A failure counts as behind. The map is holding an earlier hour and is never going to
  // catch up on its own, which is the same lie as a wait with no end to it, only without
  // the promise that it will resolve.
  const frameStale = observationMode || forecastTracksMode
    ? false
    : prefetch.pending || prefetch.buffering || prefetch.failed
  // The ramp describes the frame on screen. While the frame is behind, failed or empty, the
  // status sentence replaces it; a scale over a different hour is worse than no scale.
  const legendUnavailable = forecastTracksMode
    ? false
    : observationMode
      ? observationState.status !== 'ready'
      : frameStale || prefetch.failed || prefetch.empty

  // The spinner beside the layer's name reports the same wait: the frame under the playhead
  // is not on screen yet, and it has been missing long enough to be worth saying. The
  // background prefetch of the rest of the run is deliberately not this -- a spinner that
  // stayed up until every frame had arrived would still be turning over a finished picture.
  const layerLoading = forecastTracksMode
    ? false
    : observationMode
      ? observationState.status === 'loading'
      : (prefetch.pending || prefetch.buffering) && !prefetch.failed && !prefetch.empty

  // Nothing is worth sampling until the frame for this step is on screen: the value would
  // come from a frame that is not the one the reader is looking at.
  const probeReady =
    !observationMode && !forecastTracksMode && !frameStale && !prefetch.failed && !prefetch.empty
  const probeCoordinates =
    probePoint
      ? `${formatLatitudePrecise(probePoint.latitude)} · ${formatLongitudePrecise(probePoint.longitude)}`
      : ''
  const shownIsBehind = prefetch.shownOffsetHours !== null && prefetch.shownOffsetHours !== nearestOffset(offsetHours)

  // Destructured so the playback interval can depend on the function itself. Depending on
  // the hook's return object would re-create the interval on every render, which is the
  // starvation the interval had before.
  const { isReady: prefetchReady } = prefetch
  const stepOffsetsRef = useRef<number[]>([])
  useEffect(() => {
    stepOffsetsRef.current = stepOffsets
  }, [stepOffsets])
  useEffect(() => {
    if (!isPlaying || isLoading || observationMode || forecastTracksMode) return
    const interval = window.setInterval(() => {
      setOffsetHours((current) => {
        const next = current + 0.1 * PLAYBACK_SPEED
        if (next > maxOffset) {
          // Stop at the last published step rather than wrapping round to the start.
          // Wrapping meant a reader who left playback running came back to a map
          // showing a different hour than the panel, with nothing to say it had
          // restarted on its own. Hitting the end is an ending, not a loop.
          setIsPlaying(false)
          return maxOffset
        }
        // Hold at a band boundary rather than cross it. Advancing into a band whose
        // frame has not arrived would carry the reader past a forecast step they never
        // saw, and at 6-hour resolution that is most of what there is to see. It moves
        // again the moment the frame lands, or gives up waiting if it does not.
        if (stepOffsetsRef.current.length > 0 && !prefetchReady()) return current
        return next
      })
    }, 50)
    return () => window.clearInterval(interval)
  }, [isPlaying, isLoading, maxOffset, prefetchReady, observationMode, forecastTracksMode])

  /**
   * Observed playback moves frame by frame, not on the forecast's continuous clock.
   *
   * The frames are observations at a known cadence, not a field that can be
   * interpolated. Stepping to the next real frame keeps the clock honest and gives
   * the prefetcher a whole interval to land the next tiles. The interval is slower
   * than the forecast's 2x sweep because a ten-minute or hourly image is read as a
   * picture, not as a moving field.
   */
  useEffect(() => {
    if (!isPlaying || !observationMode || observationPlaybackFrames.length === 0) {
      return undefined
    }
    const interval = window.setInterval(() => {
      const advance = (current: number) => {
        const next = satelliteMode
          ? nextSatelliteOffset(observationPlaybackFrames, current)
          : nextRadarOffset(observationPlaybackFrames, current)
        if (next === null) {
          setIsPlaying(false)
          return observationPlaybackFrames[observationPlaybackFrames.length - 1].offsetHours
        }
        return next
      }
      if (satelliteMode) setSatelliteOffsetHours(advance)
      else setRadarOffsetHours(advance)
    }, observationStep >= 60 ? 650 : satelliteMode ? 450 : 600)
    return () => window.clearInterval(interval)
  }, [
    isPlaying,
    observationMode,
    observationPlaybackFrames,
    observationStep,
    satelliteMode,
  ])

  const togglePlayback = () => {
    if (isPlaying) {
      setIsPlaying(false)
      return
    }
    if (observationMode) {
      // Pressing play at the newest frame should start the configured playback range,
      // not stop on the first tick because there is nothing after the end.
      if (activeOffset >= activeMaxOffset - 0.001) {
        if (satelliteMode) setSatelliteOffsetHours(observationPlaybackStart)
        else setRadarOffsetHours(observationPlaybackStart)
      }
    }
    setIsPlaying(true)
  }

  /**
   * The six-hour buttons move three things at once, because moving only one of them
   * would leave the panel describing a moment the map is not showing.
   *
   * The step is resolved to a published offset once, here, and the playhead and the camera
   * are both sent to that same number. Sending them to different ones is what this fixed:
   * the playhead was snapped to a published step while the camera flew to the raw
   * `offsetHours +/- 6`, so during the flight the panel and the map were about two
   * different hours, and anything the reader did next -- picking another storm, say -- was
   * resolved against the playhead and appeared to land a step behind.
   */
  const handleStepCyclone = (direction: 1 | -1) => {
    setIsPlaying(false)
    const step = direction > 0 ? nextStepOffset : previousStepOffset
    if (step === null) return
    seek(step)
    // In observed mode the step moves the observation loop. There is no forecast
    // position at that hour, so moving the camera to one would be a lie about
    // what the image shows.
    if (observationMode) return
    // The storm at the hour just selected, not where it was at the start of the run.
    // A missing point means no flight rather than a flight to the base step: centring
    // the first position while the panel describes a later one puts the camera where
    // the storm is not. And a storm already in view stays put: stepping is for following
    // it through time, not for re-centring every six hours, and on a phone each needless
    // flight drags the chart out from under the sheet and back.
    const point = selectedStorm ? stormFocusPoint(selectedStorm, step) : null
    if (!point) return
    if (mapApiRef.current?.isPointVisible(point.longitude, point.latitude) ?? false) return
    focusStormAt(selectedStorm, step)
  }

  /**
   * A click asks for the value at the point it landed on.
   *
   * It no longer switches the selected storm. Only the selected storm is drawn, so any
   * other cyclone has no marker to aim at; a click in what looks like open water must
   * not silently select an invisible system. The list and the picker are the ways in.
   */
  const handleMapClick = (point: WindProbePoint | null) => {
    // Null is the map clearing its probe rather than a click, and it is not this
    // function's business to clear it -- the map already did.
    if (!point) return
    const { longitude, latitude, screenX, screenY, containerWidth, containerHeight } = point
    setProbePoint({
      longitude,
      latitude,
      pinned: false,
      screenX,
      screenY,
      containerWidth,
      containerHeight,
    })
  }

  const handleSelectStorm = (storm: TropicalStorm) => {
    setSelectedStorm(storm)
    setPanelOpen(true)
    // The probability layer belongs to a storm. A different storm may have no members
    // at all (an agency track, or a system only the deterministic run found), and
    // dropping the choice here keeps the layer picker and the chosen layer in step.
    const modelTrack = selectedModelTrackSource
      ? modelTracksForStorm([selectedModelTrackSource], storm)[0]?.track
      : null
    const hasEnsemble =
      Boolean(ensembleStorm(selectedEnsembleDocument, storm.id, storm.canonicalId)) ||
      Boolean(
        modelTrack &&
          ensembleStorm(
            selectedEnsembleDocument,
            modelTrack.id,
            modelTrack.canonicalId,
          ),
      )
    if (chosenFieldKey === STRIKE_PROBABILITY_KEY && !hasEnsemble) {
      chosenFieldKeyRef.current = 'wind'
      setChosenFieldKey('wind')
    }
    // A storm with nothing at this hour moves the playhead to its nearest hour rather
    // than showing an empty panel at an hour it never existed -- which reads as the
    // selection doing nothing. Otherwise the hour stays where the reader put it.
    const pointHere = stormFocusPoint(storm, offsetHours) !== null
    const atOffset = pointHere ? offsetHours : (nearestStormOffset(storm, offsetHours) ?? offsetHours)
    if (!pointHere && atOffset !== offsetHours) seek(atOffset)
    // And the camera goes with the selection, above the sheet rather than underneath it.
    // Picking a storm from the dropdown is a request to look at that storm, and without
    // this the map stayed where it was -- on a phone, with the sheet up, that was very
    // often a storm the reader could not see at all. And at a fixed scale, so the same
    // storm is the same size whichever one you pick: comparing two cyclones is the reason
    // to move between them, and a scale that followed whatever the reader last had zoomed
    // to made that comparison impossible.
    focusStormAt(storm, atOffset, STORM_SELECT_ZOOM)
  }

  /* ---------------------------------------------------------------------- *
   * Guided storm tour
   * ---------------------------------------------------------------------- */

  const captureTourSnapshot = useCallback((): TourSnapshot | null => {
    const camera = tourApiRef.current?.camera()
    if (!camera) return null
    return {
      camera,
      offsetHours,
      isPlaying,
      selectedStormId: selectedStorm?.id ?? null,
      panelOpen,
      stormPickerOpen,
      settingsOpen,
      satelliteInsetOpen,
      fieldKey: chosenFieldKey,
      satelliteProductId,
      satelliteSpanHours,
      satelliteStepMinutes,
      satelliteOffsetHours,
      satelliteOpacity,
      opacity,
      heatmapOpacity,
      maskEnabled,
      maskBelow,
      maskBand,
      probePoint,
    }
  }, [
    chosenFieldKey,
    heatmapOpacity,
    isPlaying,
    maskBand,
    maskBelow,
    maskEnabled,
    offsetHours,
    opacity,
    panelOpen,
    probePoint,
    satelliteInsetOpen,
    satelliteOffsetHours,
    satelliteOpacity,
    satelliteProductId,
    satelliteSpanHours,
    satelliteStepMinutes,
    selectedStorm?.id,
    settingsOpen,
    stormPickerOpen,
  ])

  const restoreTourSnapshot = useCallback(
    async (snapshot: TourSnapshot, keepCurrent: boolean) => {
      const api = tourApiRef.current
      api?.stop()
      setIsPlaying(false)
      if (!keepCurrent) {
        const restoredStorm =
          storms.find((storm) => storm.id === snapshot.selectedStormId) ?? null
        setSelectedStorm(restoredStorm)
        chosenFieldKeyRef.current = snapshot.fieldKey
        setChosenFieldKey(snapshot.fieldKey)
        setSatelliteProductId(snapshot.satelliteProductId)
        satelliteAutoKeyRef.current = ''
        setSatelliteSpanHours(snapshot.satelliteSpanHours)
        setSatelliteStepMinutes(snapshot.satelliteStepMinutes)
        setSatelliteOffsetHours(snapshot.satelliteOffsetHours)
        setSatelliteOpacity(snapshot.satelliteOpacity)
        setOffsetHours(snapshot.offsetHours)
        setOpacity(snapshot.opacity)
        setHeatmapOpacity(snapshot.heatmapOpacity)
        setMaskEnabled(snapshot.maskEnabled)
        setMaskBelow(snapshot.maskBelow)
        setMaskBand(snapshot.maskBand)
        setProbePoint(snapshot.probePoint)
        setFocusTarget(null)
      }
      setPanelOpen(snapshot.panelOpen)
      setStormPickerOpen(snapshot.stormPickerOpen)
      setSettingsOpen(snapshot.settingsOpen)
      setSatelliteInsetOpen(snapshot.satelliteInsetOpen)
      if (api && !keepCurrent) {
        if (reducedMotion) {
          api.jumpTo(snapshot.camera)
        } else {
          await api.easeTo(snapshot.camera, 600)
        }
      }
      setIsPlaying(snapshot.isPlaying && !keepCurrent)
    },
    [reducedMotion, storms],
  )

  const loadTourScene = useCallback(
    async (scene: ResolvedTourScene, leadHours: number): Promise<boolean> => {
      if (!forecast) return false
      if (scene.primaryField) {
        const spec = fieldPalette(scene.primaryField)
        const names =
          scene.primaryField === 'wind'
            ? [...WIND_FIELDS]
            : spec.field
              ? [spec.field]
              : []
        if (names.length > 0) {
          const loaded = await Promise.all(
            names.map((name) => forecast.loadFieldAt(name, leadHours)),
          )
          if (loaded.some((value) => !value)) return false
        }
      }
      return true
    },
    [forecast],
  )

  const commitTourScene = useCallback(
    (scene: ResolvedTourScene) => {
      if (scene.satelliteProductId) {
        if (satelliteProductId !== scene.satelliteProductId) {
          activateSatellite(scene.satelliteProductId)
        }
        return
      }
      if (!scene.primaryField) return
      const spec = fieldPalette(scene.primaryField)
      chosenFieldKeyRef.current = scene.primaryField
      setChosenFieldKey(scene.primaryField)
      setSatelliteProductId(null)
      satelliteAutoKeyRef.current = ''
      setSatelliteInsetOpen(false)
      if (spec.maskBelow !== null) {
        setMaskBelow(spec.maskBelow)
        setMaskBand(spec.maskBand)
      }
      setFieldRevision((value) => value + 1)
    },
    [activateSatellite, satelliteProductId],
  )

  const applyTourCamera = useCallback(
    async (slide: TourSlide) => {
      const api = tourApiRef.current
      if (!api) return
      const point = selectedStorm ? stormPointAtOffset(selectedStorm, slide.leadHours) : null
      const center: [number, number] =
        slide.camera.followStorm && point
          ? [point.longitude, point.latitude]
          : slide.camera.center
      const size = api.containerSize()
      const mobile = window.matchMedia('(max-width: 760px)').matches
      const padding =
        slide.camera.padding ??
        (mobile
          ? { top: 0, right: 0, bottom: Math.round(size.height * 0.4), left: 0 }
          : { top: 0, right: 0, bottom: 96, left: 380 })
      const target: TourCamera = {
        center,
        zoom: slide.camera.zoom,
        ...(slide.camera.bearing === undefined ? {} : { bearing: slide.camera.bearing }),
        ...(slide.camera.pitch === undefined ? {} : { pitch: slide.camera.pitch }),
        padding,
      }
      const duration = reducedMotion ? 0 : (slide.camera.duration ?? 1000)
      api.stop()
      if (slide.camera.bounds) {
        await api.fitBounds(slide.camera.bounds, duration, padding)
        return
      }
      if (duration <= 0) {
        api.jumpTo(target)
        return
      }
      await api.flyTo(target, duration)
    },
    [reducedMotion, selectedStorm],
  )

  const applyTourSlide = useCallback(
    async (
      nextIndex: number,
      manualShow: TourLayerId[],
      manualHide: TourLayerId[],
    ) => {
      if (!tour) return
      const nextSlide = tour.slides[nextIndex]
      if (!nextSlide) return
      const transitionId = (tourTransitionRef.current += 1)
      tourSatelliteFallbackRef.current = null
      setTourIndex(nextIndex)
      setTourSettled(false)
      setTourLoading(true)
      setTourLayerError(false)
      setTourRefocusVisible(false)
      setIsPlaying(false)
      const scene = resolveTourScene(
        nextSlide.layers.show,
        availableTourConcepts,
        forecast?.availableFields ?? [],
        selectedEnsembleStorm !== null,
        language,
        {
          hide: manualHide,
          showExtra: manualShow,
          satelliteProductId: nextSlide.satellite?.productId ?? null,
        },
      )
      const cameraPromise = applyTourCamera(nextSlide)
      const loadedPromise = loadTourScene(scene, nextSlide.leadHours)
      const [loaded] = await Promise.all([loadedPromise, cameraPromise])
      if (transitionId !== tourTransitionRef.current) return
      const satelliteScene = Boolean(nextSlide.satellite && scene.satelliteProductId)
      if (loaded) {
        if (satelliteScene) {
          // The satellite index loads after the product is selected. Keep the slide in
          // its loading state until the frame list and the target observation are ready;
          // the effect below owns that handoff.
          commitTourScene(scene)
        } else {
          setOffsetHours(nextSlide.leadHours)
          commitTourScene(scene)
          setTourSettled(true)
          setTourLoading(false)
        }
      } else {
        setTourLayerError(true)
        setTourSettled(true)
        setTourLoading(false)
      }
    },
    [
      applyTourCamera,
      availableTourConcepts,
      commitTourScene,
      forecast?.availableFields,
      language,
      loadTourScene,
      selectedEnsembleStorm,
      tour,
    ],
  )

  const fallbackSatelliteToWind = useCallback(
    async (slide: TourSlide) => {
      if (!forecast) {
        setTourLayerError(true)
        setTourSettled(true)
        setTourLoading(false)
        return
      }
      const lead = Math.max(0, Math.round(slide.leadHours))
      const loaded = await Promise.all(
        WIND_FIELDS.map((name) => forecast.loadFieldAt(name, lead)),
      )
      setSatelliteProductId(null)
      satelliteAutoKeyRef.current = ''
      if (loaded.every(Boolean)) {
        chosenFieldKeyRef.current = 'wind'
        setChosenFieldKey('wind')
        setOffsetHours(lead)
        setFieldRevision((value) => value + 1)
      }
      setTourLayerError(true)
      setTourSettled(true)
      setTourLoading(false)
    },
    [forecast],
  )

  // Satellite slides are observed frames, so they have a different readiness path from
  // the forecast fields: select the product, wait for the GIBS time index, then seek the
  // frame nearest the observation the slide was built from. A failed/empty product falls
  // back to the wind field instead of leaving the map blank.
  useEffect(() => {
    if (!tourActive || tourPhase === 'ending' || !tourSlide?.satellite) return
    const observation = tourSlide.satellite
    if (tourLayerError) return
    if (satelliteProductId !== observation.productId) return
    const fallbackKey = `${tourSlide.id}:${observation.observedAt}`
    if (tourSatelliteFallbackRef.current === fallbackKey) return
    if (satelliteState.status === 'loading') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTourLoading(true)
      return
    }
    if (satelliteState.status !== 'ready' || satelliteFrames.length === 0) {
      if (satelliteState.status === 'error') {
        tourSatelliteFallbackRef.current = fallbackKey
        void fallbackSatelliteToWind(tourSlide)
      }
      return
    }
    const target = nearestSatelliteFrameOffset(satelliteFrames, observation.observedAt)
    if (target === null) {
      tourSatelliteFallbackRef.current = fallbackKey
      void fallbackSatelliteToWind(tourSlide)
      return
    }
    if (satelliteOffsetHours !== target) {
      setSatelliteOffsetHours(target)
      return
    }
    setTourSettled(true)
    setTourLoading(false)
  }, [
    fallbackSatelliteToWind,
    satelliteFrames,
    satelliteOffsetHours,
    satelliteProductId,
    satelliteState.status,
    tourActive,
    tourLayerError,
    tourPhase,
    tourSlide,
  ])

  const syncTourUrl = useCallback((stormId: string | null, slide: number) => {
    const search = stormId
      ? writeTourRequest(window.location.search, stormId, slide + 1)
      : clearTourRequest(window.location.search)
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${search}${window.location.hash}`,
    )
  }, [])

  const startTourAt = useCallback(
    (requestedIndex: number) => {
      if (!tour || !selectedStorm || !tourApiRef.current || tourPhase !== 'idle') return
      const snapshot = captureTourSnapshot()
      if (!snapshot) return
      const index = Math.min(Math.max(0, requestedIndex), tour.slides.length - 1)
      tourSnapshotRef.current = snapshot
      tourTransitionRef.current += 1
      tourFinishingRef.current = false
      setTourIndex(index)
      setTourSettled(false)
      setTourLoading(false)
      setTourLayerError(false)
      setTourRefocusVisible(false)
      setTourExitPrompt(false)
      setTourExitComplete(false)
      setTourPhase('starting')
      setIsPlaying(false)
      setPanelOpen(false)
      setProbePoint(null)
      setStormPickerOpen(false)
      setSettingsOpen(false)
      setSatelliteInsetOpen(false)
      setInfoTopic(null)
      setFocusTarget(null)
      tourApiRef.current.stop()
      syncTourUrl(tour.stormId, index)
      void applyTourSlide(index, [], []).then(() => {
        setTourPhase('active')
      })
    },
    [applyTourSlide, captureTourSnapshot, selectedStorm, syncTourUrl, tour, tourPhase],
  )

  // Starting the tour needs the satellite document because the tour may contain a
  // satellite-structure slide. Load it first, let the state update rebuild
  // tourAvailability, then start from the render that includes that slide.
  const requestTourStart = useCallback(() => {
    if (!forecast) return
    void (async () => {
      await forecast.loadSatelliteObservations()
      setSatelliteLoadTick((value) => value + 1)
      setPendingTourStart(true)
    })()
  }, [forecast])

  useEffect(() => {
    if (!pendingTourStart) return
    const handle = window.setTimeout(() => {
      setPendingTourStart(false)
      startTourAt(0)
    }, 0)
    return () => window.clearTimeout(handle)
  }, [pendingTourStart, startTourAt])

  const goToTourSlide = useCallback(
    (requestedIndex: number) => {
      if (!tour || tourPhase !== 'active') return
      const index = Math.min(Math.max(0, requestedIndex), tour.slides.length - 1)
      setTourRefocusVisible(false)
      syncTourUrl(tour.stormId, index)
      void applyTourSlide(index, [], [])
    },
    [applyTourSlide, syncTourUrl, tour, tourPhase],
  )

  const finishTour = useCallback(
    (keepCurrent: boolean, openAdvisory = false) => {
      if (tourPhase === 'idle' || tourFinishingRef.current) return
      tourFinishingRef.current = true
      const snapshot = tourSnapshotRef.current
      tourSnapshotRef.current = null
      tourTransitionRef.current += 1
      setTourExitPrompt(false)
      setTourPhase('ending')
      setTourSettled(false)
      setTourLoading(false)
      setTourRefocusVisible(false)
      const clearing = clearTourRequest(window.location.search)
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${clearing}${window.location.hash}`,
      )
      void (async () => {
        if (snapshot) await restoreTourSnapshot(snapshot, keepCurrent)
        if (openAdvisory) setPanelOpen(true)
        setTourPhase('idle')
        setTourIndex(0)
        setTourExitComplete(false)
        window.setTimeout(() => {
          const start = document.getElementById('cyclone-tour-start')
          if (start instanceof HTMLElement) start.focus()
          else document.querySelector<HTMLElement>('.map-brand')?.focus()
        }, 45)
      })()
    },
    [restoreTourSnapshot, tourPhase],
  )

  const completeTour = useCallback(() => {
    setTourExitComplete(true)
    setTourExitPrompt(true)
    setTourPhase('ending')
    setTourSettled(false)
    setTourRefocusVisible(false)
  }, [])


  const openTourLayer = useCallback(
    (layer: string) => {
      if (!tourActive) return
      selectMapLayer(layer)
    },
    [selectMapLayer, tourActive],
  )

  const refocusTour = useCallback(() => {
    if (!tourSlide) return
    setTourRefocusVisible(false)
    void applyTourCamera(tourSlide)
  }, [applyTourCamera, tourSlide])

  // Warm the fields on either side of the current slide. This is deliberately not a
  // display path: it may resolve before or after the reader arrives, and failure is
  // ignored because the slide itself still reports a missing layer.
  useEffect(() => {
    if (!tour || tourPhase !== 'active' || !forecast) return
    for (const index of [tourIndex - 1, tourIndex + 1]) {
      const slide = tour.slides[index]
      if (!slide) continue
      const scene = resolveTourScene(
        slide.layers.show,
        availableTourConcepts,
        forecast.availableFields,
        selectedEnsembleStorm !== null,
        language,
      )
      void loadTourScene(scene, slide.leadHours)
    }
  }, [
    availableTourConcepts,
    forecast,
    language,
    loadTourScene,
    selectedEnsembleStorm,
    tour,
    tourIndex,
    tourPhase,
  ])

  useEffect(() => {
    if (!tourActive || !mapReady) return undefined
    const api = tourApiRef.current
    if (!api) return undefined
    return api.onUserGesture(() => {
      setTourRefocusVisible(true)
    })
  }, [mapReady, tourActive])

  useEffect(() => {
    if (!tourActive) return
    const snapshot = tourSnapshotRef.current
    if (snapshot && selectedStorm?.id !== snapshot.selectedStormId) {
      finishTour(false)
    }
  }, [finishTour, selectedStorm?.id, tourActive])

  // A deep link may arrive before the forecast, the storm or the map is ready. Hold the
  // request, select its storm, and start once the app has enough to build the tour.
  useEffect(() => {
    if (!mapReady || !forecast || tourPhase !== 'idle') return
    const pending = tourPendingUrlRef.current
    if (!pending) {
      const request = readTourRequest(window.location.search)
      if (!request) return
      const storm = storms.find((candidate) => candidate.id === request.stormId)
      if (!storm) {
        const clearing = clearTourRequest(window.location.search)
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${clearing}${window.location.hash}`,
        )
        return
      }
      tourPendingUrlRef.current = request
      if (selectedStorm?.id !== storm.id) {
        window.setTimeout(() => setSelectedStorm(storm), 0)
      }
      // The request is held in a ref so the effect can be re-entered without creating a
      // second pending start. A timer bump gives React the render that then starts it.
      window.setTimeout(() => setTourUrlTick((value) => value + 1), 0)
      return
    }
    if (selectedStorm?.id !== pending.stormId) return
    if (!tourAvailability.enabled || tourAvailability.tour.stormId !== pending.stormId) {
      tourPendingUrlRef.current = null
      const clearing = clearTourRequest(window.location.search)
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${clearing}${window.location.hash}`,
      )
      return
    }
    tourPendingUrlRef.current = null
    startTourAt(clampTourSlide(pending.slide, tourAvailability.tour.slides.length) - 1)
  }, [
    forecast,
    mapReady,
    selectedStorm?.id,
    startTourAt,
    storms,
    tourAvailability,
    tourPhase,
    tourUrlTick,
  ])

  return (
    // data-focus rather than a class, so the styles below can be written as one
    // block at the end of the sheet and read as a mode rather than as scattered
    // overrides of the rules above.
    <div className="app-shell" data-focus={focusMap ? 'on' : 'off'} data-tour-active={tourActive ? 'true' : undefined}>
      <main className={`workspace${isLoading ? ' is-loading' : ''}`}>
        <section className="map-panel">
          <WindMap
            forecast={forecast}
            offsetHours={offsetHours}
            satellite={satelliteOverlay}
            radar={radarOverlay}
            observationMode={observationMode}
            advisoryOpen={panelVisible && !tourActive}
            onBounds={handleMapBounds}
            onMapGesture={handleMapGesture}
            focusTarget={focusTarget}
            ridges={observationMode || forecastTracksMode ? null : forecast?.ridges ?? null}
            troughs={observationMode || forecastTracksMode ? null : forecast?.troughs ?? null}
              steering={observationMode || forecastTracksMode ? null : forecast?.steering ?? null}
              flow={observationMode || forecastTracksMode ? null : forecast?.flow ?? null}
              selectedStorm={displayStorm}
              storms={displayStorms}
              showStormMarkers={!observationMode && !panelVisible && !tourActive}
              showStormTrack={
                tourActive
                  ? !tourSlide?.track?.hidden
                  : forecastTracksMode
                    ? true
                    : observationMode || panelVisible
              }
              observedTrackOnly={
                tourActive
                  ? Boolean(tourSlide?.track?.observedOnly)
                  : observationMode || forecastTracksMode
              }
              forecastTrackUntil={
                tourActive && tourSlide?.track?.forecastUntilLeadHours !== undefined
                  ? (validTimeAt(forecast?.frames ?? [], tourSlide.track.forecastUntilLeadHours)?.toISOString() ?? null)
                  : null
              }
              onSelectStorm={(storm) =>
                handleSelectStorm(
                  storms.find((candidate) => candidate.id === storm.id) ?? storm,
                )
              }
              ensembleStorm={selectedEnsembleStorm}
              ensembleSize={selectedEnsembleDocument?.ensembleSize ?? 0}
              showMemberTracks={
                tourActive
                  ? Boolean(tourScene?.showMemberTracks)
                  : !observationMode && fieldKey === STRIKE_PROBABILITY_KEY
              }
              modelTracks={activeModelTracks}
              showModelTracks={forecastTracksMode && !observationMode && !tourActive}
              galeTrack={
                forecastTracksMode && !observationMode && !tourActive
                  ? selectedGaleTrack
                  : null
              }
              modelSpreads={activeModelSpreads}
              showModelSpreads={forecastTracksMode && !observationMode && !tourActive}
              showTimelineScrim={!forecastTracksMode}
            windScale={windScale}
            calmThresholdKmh={calmThresholdKmh}
            lifetimeSeconds={lifetimeSeconds}
            trailSampleSeconds={trailSampleSeconds}
            trailWidthPx={trailWidthPx}
            trailFalloff={trailFalloff}
            trailHeadGain={trailHeadGain}
            trailTailShare={trailTailShare}
            ready={forecast !== null && !isLoading && !fieldLoading}
            opacity={observationMode || forecastTracksMode ? 0 : opacity}
            heatmapOpacity={observationMode || forecastTracksMode ? 0 : heatmapOpacity}
            fieldKey={fieldKey}
            fieldRevision={fieldRevision}
            residentFieldOffsets={
              observationMode || forecastTracksMode ? [] : prefetch.loadedOffsets
            }
            flowTuning={flowTuning}
            fieldMaskBelow={maskEnabled && maskActive ? maskBelow : null}
            fieldMaskBand={maskBand}
            basemap={basemap}
            seaVeil={seaVeil}
            colorScale={colorScale}
            language={language}
            onProbe={handleMapClick}
            mapApiRef={mapApiRef}
            tourApiRef={tourApiRef}
            tourActive={tourActive}
            onMapReady={() => {
              setMapReady(true)
              setTourMapApi(tourApiRef.current)
            }}
            probeLocation={
              probePoint ? { longitude: probePoint.longitude, latitude: probePoint.latitude } : null
            }
            onProbeScreenMove={handleProbeScreenMove}
            probePinned={probePinned}
            onUnpinProbe={unpinProbe}
            onStats={setStats}
            onZoom={setMapZoom}
            onMapError={setMapError}
            stale={frameStale}
            probeEnabled={
              !tourActive &&
              !observationMode &&
              !forecastTracksMode &&
              !frameStale &&
              !prefetch.failed
            }
          />
          {tour && tourSlide && tourPhase !== 'idle' ? (
            <TourGuide
              tour={tour}
              storm={selectedStorm}
              satelliteObservation={satelliteObservation}
              index={tourIndex}
              phase={tourPhase}
              scene={tourScene}
              loading={tourLoading}
              layerError={tourLayerError}
              settled={tourSettled}
              refocusVisible={tourRefocusVisible}
              exitPrompt={tourExitPrompt}
              complete={tourExitComplete}
              mapApi={tourMapApi}
              reducedMotion={reducedMotion}
              lowPower={lowPower}
              onClose={() => finishTour(false)}
              onPrevious={() => goToTourSlide(tourIndex - 1)}
              onNext={() => goToTourSlide(tourIndex + 1)}
              onFinish={completeTour}
              onGoTo={goToTourSlide}
              onRefocus={refocusTour}
              onOpenLayer={openTourLayer}
              onReplay={() => goToTourSlide(0)}
              onReturnAdvisory={() => finishTour(false, true)}
              onRestore={() => finishTour(false)}
              onKeep={() => finishTour(true)}
            />
          ) : null}
          <div className="map-bottom-strip">
            {/*
              The scrubber and the scale, stacked and anchored to the bottom edge.

              One container rather than two boxes each positioned against the bottom by a
              fixed offset. The scale's height is not a constant: it grows when a frame
              fails and says so, and shrinks back when it recovers. A timeline pinned a
              fixed distance above the bottom edge therefore sits on top of it exactly when
              there is something to read, which is the one time it must not. Stacked, the
              two cannot.
            */}
            {forecastTracksMode ? (
              <ForecastTrackControls
                sources={forecastTrackSources}
                storm={selectedStorm}
                activeIds={activeForecastTrackIds}
                onToggle={toggleForecastTrack}
                spreadAvailable={availableModelSpreads.length > 0}
                showSpread={showForecastSpread}
                onToggleSpread={() => setShowForecastSpread((current) => !current)}
                galeTracks={galeTrackSources}
                galeSourceId={galeSourceId}
                onGaleSourceChange={setGaleSourceId}
                t={t}
                variant="panel"
              />
            ) : null}
            {(forecast || observationMode) && !forecastTracksMode && (
            <footer className="timeline-bar">
              <div className="timeline-left">
                {/* The ring is the prefetcher's progress, not a spinner. A spinner would say
                    "something is happening" and give no idea how much is left, and it would
                    have to be a separate control from play, because pause has to keep working
                    while frames are still arriving. */}
                <button
                  className="play-button"
                  onClick={togglePlayback}
                  disabled={observationMode && !observationReady}
                  aria-label={
                    isPlaying
                      ? observationMode
                        ? satelliteMode
                          ? t('satellite.pauseTitle')
                          : t('radar.pauseTitle')
                        : t('app.pause')
                      : observationMode
                        ? satelliteMode
                          ? t('satellite.playTitle')
                          : t('radar.playTitle')
                        : t('app.play')
                  }
                  title={!observationMode && prefetch.fraction < 1
                    ? t('control.prefetching', { percent: Math.round(prefetch.fraction * 100) })
                    : undefined}
                >
                  {isPlaying ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
                </button>
              </div>
              <div className="timeline-track-wrap">
                {/* The bar, and the strip the pointer actually talks to. A thin line with no
                    track fill; the dot is the range's own thumb. */}
                <div className="timeline-line">
                  <div className="timeline-loaded" aria-hidden="true">
                    {loadedSpans.map((span) => (
                      <span
                        key={span.key}
                        style={{ left: `${span.left}%`, width: `${span.width}%` }}
                      />
                    ))}
                  </div>
                  <div
                    className="timeline-hit"
                    onPointerDown={(event) => {
                      event.currentTarget.setPointerCapture(event.pointerId)
                      dragRef.current = true
                      movePlayheadTo(event)
                    }}
                    onPointerMove={movePlayheadTo}
                    onPointerUp={(event) => {
                      dragRef.current = false
                      event.currentTarget.releasePointerCapture(event.pointerId)
                    }}
                    onPointerLeave={() => {
                      if (!dragRef.current) setHoverOffsetHours(null)
                    }}
                  />
                  <input
                    className="timeline-range"
                    type="range"
                    min="0"
                    max={activeMaxOffset}
                    step={observationMode ? 'any' : CONTINUOUS_STEP_HOURS}
                    value={activeOffset}
                    onChange={(event) => {
                      setIsPlaying(false)
                      if (satelliteMode) setSatelliteOffsetHours(Number(event.target.value))
                      else if (radarMode) setRadarOffsetHours(Number(event.target.value))
                      else setOffsetHours(Number(event.target.value))
                    }}
                    onBlur={() => setHoverOffsetHours(null)}
                    aria-label={t('timeline.track')}
                  />
                  <div className="timeline-usable">
                    {/* The playhead's clock, on the dot. The date is under the bar; the
                        clock is the part that changes while the reader scrubs. */}
                    <div
                      className={`timeline-current${
                        currentPercent <= 8 ? ' is-near-start'
                          : currentPercent >= 92 ? ' is-near-end' : ''
                      }`}
                      style={{ left: `${currentPercent}%` }}
                    >
                      <span className="timeline-time-pill">{formatHoverTime(activeOffset)}</span>
                    </div>
                    {hoverOffsetHours !== null && (
                      <div
                        className={`timeline-hover-readout timeline-time-pill${
                          hoverPercent <= 8 ? ' is-near-start'
                            : hoverPercent >= 92 ? ' is-near-end' : ''
                        }`}
                        role="tooltip"
                        style={{ left: `${hoverPercent}%` }}
                      >
                        {formatHoverTime(hoverOffsetHours)}
                      </div>
                    )}
                  </div>
                </div>
                {/* The day labels sit under the bar, with a quiet rule between each pair.
                    Day numbers and narrow weekdays are enough here; the clock lives on the
                    playhead and the pointer. */}
                <div className="timeline-labels">
                  {labelledTicks.map((tick, index) => {
                    const previous = labelledTicks[index - 1]
                    return (
                      <Fragment key={tick.validTime}>
                        {previous && tick.dayBoundaryLeft !== undefined ? (
                          <span
                            className="timeline-label-separator"
                            style={{ left: `${tick.dayBoundaryLeft}%` }}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span
                          className={tick.edge ? 'timeline-label is-edge' : 'timeline-label'}
                          style={{ left: `${tick.left}%` }}
                        >
                          {tick.dayLabel}
                        </span>
                      </Fragment>
                    )
                  })}
                </div>
              </div>
            </footer>
            )}

          {forecastTracksMode ? (
            <ForecastTrackLegend
              tracks={activeModelTracks}
              showSpread={showForecastSpread && activeModelSpreads.length > 0}
              t={t}
            />
          ) : null}

          {!observationMode && !forecastTracksMode && (
          <div className={legendUnavailable ? 'map-legend glass-card' : 'map-legend map-legend--ramp'}>
            {/* One row for all three states the frame can be in, in place of the ramp
                and its ticks. A ramp next to a map showing a different hour describes
                the map; a sentence saying which hour it is describing does not. */}
            {legendUnavailable && (
              <div className={`layer-status is-${prefetch.failed ? 'failed' : prefetch.empty ? 'empty' : 'pending'}`} role="status">
                <span className="layer-status-text">
                  {prefetch.failed
                    ? t('layer.failed')
                    : prefetch.empty
                      ? t('layer.empty')
                      : shownIsBehind && prefetch.shownOffsetHours !== null
                        ? t('layer.behind', { hour: formatOffset(prefetch.shownOffsetHours, t) })
                        : t('layer.loading')}
                </span>
                {prefetch.failed && (
                  <button type="button" className="layer-retry" onClick={prefetch.retry}>
                    {t('layer.retry')}
                  </button>
                )}
                {prefetch.empty && !frameStale && (
                  <span className="layer-status-hint">{t('layer.emptyHint')}</span>
                )}
              </div>
            )}
            {/*
              A vertical ramp, low at the top and high at the bottom. A coloured head
              carries the low end above the unit, and a coloured foot carries the high
              end below the gradient, for every layer. The numbers sit on the colours
              themselves, white with a shadow so a light band does not swallow them. No
              card, no ticks outside the bar: the scale is the only thing in this corner.
            */}
            {!legendUnavailable && (
              <div
                className={
                  legendLowTransparent
                    ? 'legend-vertical is-transparent-low'
                    : legendTransparentMiddle
                      ? 'legend-vertical is-transparent-middle'
                      : 'legend-vertical'
                }
              >
                <div
                  className="legend-head"
                  style={{ backgroundColor: legendLowColorCss }}
                  aria-hidden="true"
                />
                <div
                  className={
                    legendTransparentMiddle ? 'legend-unit is-anomaly' : 'legend-unit'
                  }
                  style={{ backgroundColor: legendLowColorCss }}
                >
                  {activePalette.legendUnits ?? activePalette.units}
                </div>
                <div
                  className="legend-gradient"
                  ref={measureLegendBar}
                  style={{
                    backgroundImage: fieldGradientCss(activePalette, rampStart, rampEnd),
                  }}
                >
                  <div className="legend-labels">
                    {legendTicks.map((tick) => (
                      <span
                        key={tick.value}
                        // The threshold is underlined only when it sits inside the
                        // scale. At the lowest label it is simply where the bar starts,
                        // and an underline there marks the start of the ramp rather than
                        // anything the reader can act on.
                        className={
                          [
                            tick.isThreshold && tick.value !== legendTicks[0]?.value
                              ? 'is-threshold'
                              : '',
                            legendNeutralCenter !== null &&
                            Math.abs(tick.value - legendNeutralCenter) <=
                              Math.max(0, activePalette.alphaInner ?? 0)
                              ? 'is-neutral'
                              : '',
                          ].filter(Boolean).join(' ') || undefined
                        }
                        style={{ top: `${tick.position}%` }}
                      >
                        {formatTick(tick.value * (activePalette.displayScale ?? 1))}
                      </span>
                    ))}
                  </div>
                  {(activePalette.key === 'wind' || /^w\d+$/.test(activePalette.key)) && (
                    <div className="legend-categories" aria-hidden="true">
                      {(activePalette.key === 'wind' ? WIND_CATEGORY_TICKS : MOTION_CATEGORY_TICKS).map(({ value, key }) => {
                        const tick = legendTicks.find(
                          (candidate) => Math.abs(candidate.value - value) < 0.5,
                        )
                        if (!tick) return null
                        return (
                          <span
                            key={key}
                            className="legend-category"
                            style={{ top: `${tick.position}%` }}
                          >
                            {activePalette.key === 'wind'
                              ? `${t(key)} (${value})`
                              : `${value}: ${t(key)}`}
                          </span>
                        )
                      })}
                    </div>
                  )}
                  {activePalette.legendLowKey ? (
                    <span
                      className="legend-sign is-low"
                      // Same centre line as the first number label, so "convergence"
                      // sits beside -120 rather than above it.
                      style={{ top: `${legendTicks[0]?.position ?? 0}%` }}
                    >
                      {t(activePalette.legendLowKey)}
                    </span>
                  ) : null}
                  {activePalette.legendHighKey ? (
                    <span
                      className="legend-sign is-high"
                      style={{
                        top: `${legendTicks[legendTicks.length - 1]?.position ?? 100}%`,
                      }}
                    >
                      {t(activePalette.legendHighKey)}
                    </span>
                  ) : null}
                </div>
                <div
                  className="legend-foot"
                  style={{ backgroundColor: legendHighColorCss }}
                  aria-hidden="true"
                />
              </div>
            )}
          </div>
          )}
          {radarMode && activeRadarProduct ? (
            <RadarLegend product={activeRadarProduct} frame={radarFrame} t={t} />
          ) : null}
          </div>

          {probePoint && probeReady && (
            <MapCallout
              screenX={probePoint.screenX}
              screenY={probePoint.screenY}
              layerName={fieldDisplayName(activePalette.key, t)}
              value={
                probeHasValue
                  ? formatTick((probeScalar as number) * (activePalette.displayScale ?? 1))
                  : null
              }
              unit={activePalette.units}
              coordinates={probeCoordinates}
              closeLabel={t('map.callout.close')}
              containerWidth={probePoint.containerWidth}
              containerHeight={probePoint.containerHeight}
              onClose={handleProbeClose}
              onMove={handleProbeMove}
            />
          )}
          {replay && (
            <div className="replay-banner glass-card" role="status">
              <History size={14} aria-hidden="true" />
              <span>
                {t('replay.banner', {
                  label: replay.label,
                })}
              </span>
              <a className="replay-banner-exit" href={exitHistoricalUrl()}>
                {t('replay.exit')}
              </a>
            </div>
          )}
          {dataWarning && (
            <div className="map-error glass-card"><X size={14} />{dataWarning}</div>
          )}
          {/* Survives the dialog being closed. A failure the reader can make go away
              with one click and never see again is how a map ends up quietly empty. */}
          {loadError && errorDismissed && (
            <div className="map-error glass-card">
              <X size={14} />
              <span>{t('error.banner')}</span>
              <button className="error-banner-retry" onClick={load} disabled={isLoading}>
                {t('error.retry')}
              </button>
            </div>
          )}
          {mapError && (
            <div className="map-error glass-card"><X size={14} />{mapError}</div>
          )}
          {satelliteMode && satelliteState.status === 'error' && (
            <div className="map-error glass-card" role="status">
              <X size={14} />
              <span>{t('satellite.failed')}</span>
              <button
                type="button"
                className="error-banner-retry"
                onClick={refreshSatellite}
              >
                {t('satellite.retry')}
              </button>
            </div>
          )}
          {radarMode && radarState.status === 'error' && (
            <div className="map-error glass-card" role="status">
              <X size={14} />
              <span>{t('radar.failed')}</span>
              <button
                type="button"
                className="error-banner-retry"
                onClick={refreshRadar}
              >
                {t('radar.retry')}
              </button>
            </div>
          )}

          <header className="map-title-panel">
              {/*
                Text only. The card behind it is gone: a frosted panel holding four words
                says "there is an interface here" whether or not the reader needs one, and
                this is the corner of the map a field is read from.

                The drop shadow is there for the opposite reason. Black text on a map has no
                contrast of its own -- the map decides what is behind it -- and a shadow is
                the one treatment that works over any basemap without putting a box around
                it.
              */}
              {/*
                The title is the shortest route to the site's own explanation. It opens
                the information centre on About ShoWIND 風報, not on the layer: the reader
                pressing the name of the site is asking what the site is, and the layer
                article is already one click away beside it.
              */}
              <button
                type="button"
                className="map-brand"
                aria-label={t('info.topic.about')}
                aria-haspopup="dialog"
                onClick={() => setInfoTopic(ABOUT_TOPIC)}
              >
                <span className="brand-sho">Sho</span>
                <span className="brand-wind">WIND</span>
                <span className="brand-cn">風報</span>
              </button>

              <span className="map-title-separator" aria-hidden="true" />

              {/*
                The current layer as text, with the list on demand. The layer is what the
                reader is looking at and the single most important control on the screen, and
                putting it next to the name means the sentence "ShoWIND 風報 — Sea surface
                temperature" says what this is at a glance.
              */}
              <LayerPicker
                value={activeLayerValue}
                name={activeLayerName}
                palettes={allPalettes}
                extraGroups={[
                  ...forecastTrackLayerGroups,
                  ...satelliteLayerGroups,
                  ...radarLayerGroups,
                ]}
                loading={layerLoading}
                onSelect={selectMapLayer}
                language={language}
                t={t}
                unavailable={layerUnavailable}
              />

              {!replay && (
                <FieldModelSwitch
                  models={eligibleFieldModels}
                  value={activeFieldModel?.id ?? fieldModelId}
                  onChange={changeFieldModel}
                  t={t}
                />
              )}

              {historicalEnabled() && (
                <button
                  type="button"
                  className="map-layer-info map-layer-info-history"
                  aria-label={replay ? t('replay.change') : t('replay.open')}
                  aria-haspopup="dialog"
                  onClick={() => setHistoricalOpen(true)}
                >
                  <History aria-hidden="true" size={16} />
                </button>
              )}

              {activeFieldModel &&
              activeFieldModel.id !== 'aifs' &&
              activeFieldModel.id !== 'aigfs' ? (
                <span
                  className="field-model-preview"
                  title={`${activeFieldModel.name} · ${activeFieldModel.provider}`}
                >
                  {t('fieldModel.badge', { model: activeFieldModel.shortLabel })}
                </span>
              ) : null}

              {satelliteMode && satelliteObservation ? (
                <button
                  type="button"
                  className="map-layer-info map-layer-info-analysis"
                  aria-label={t('satellite.inset.open')}
                  title={t('satellite.inset.open')}
                  onClick={() => setSatelliteInsetOpen(true)}
                >
                  <ScanSearch aria-hidden="true" size={16} />
                </button>
              ) : null}

              {/*
                The site's own menu, in the same dialog the explanations use. It opens on
                the layer on screen so the button still means what it always did, and the
                rest of the articles and the system's own two facts are one click away.
              */}
              <button
                type="button"
                className="map-layer-info map-layer-info-help"
                aria-label={t('info.title')}
                aria-haspopup="dialog"
                onClick={() => setInfoTopic(initialTopicId(activeLayerValue, language))}
              >
                <Info aria-hidden="true" size={16} />
              </button>
              <button
                type="button"
                className="map-layer-info map-layer-info-settings"
                aria-label={t('preferences.open')}
                aria-haspopup="dialog"
                onClick={() => setSettingsOpen(true)}
              >
                <Settings aria-hidden="true" size={16} />
              </button>
            </header>

          {/*
            The way back into the storm picker once the advisory is dismissed.

            The markers on the map reopen one storm directly. This is the other half: a
            way to choose a different storm without first finding its marker, and the
            corner the panel vacated, so the two states share the same place. It is not
            shown while the panel is open -- the panel's own selector is there -- or when
            no storm exists at the hour on screen, because a picker with nothing in it is
            not a way back to anything.
          */}
          {!panelVisible && !observationMode && stormsHere.length > 0 && (
            <button
              ref={stormPickerButtonRef}
              type="button"
              className="storm-picker-button"
              aria-label={language === 'zh-Hant' ? '選擇熱帶氣旋' : 'Choose a tropical cyclone'}
              title={language === 'zh-Hant' ? '選擇熱帶氣旋' : 'Choose a tropical cyclone'}
              aria-haspopup="listbox"
              aria-expanded={stormPickerOpen}
              onClick={() => setStormPickerOpen((open) => !open)}
            >
              <TyphoonGlyph className="storm-picker-button-glyph" size={20} />
            </button>
          )}

        </section>

            {infoTopic ? (
              <InfoDialog
                topicId={infoTopic}
                onSelect={setInfoTopic}
                onClose={() => setInfoTopic(null)}
                language={language}
                forecast={forecast}
                storms={storms}
                radarLatestTime={radarState.latestTime}
                fieldModels={fieldModels}
                replay={Boolean(replay)}
              />
            ) : null}

            {historicalEnabled() && (
              <HistoricalPicker
                open={historicalOpen}
                onClose={() => setHistoricalOpen(false)}
                currentSlotId={replay?.slotId}
              />
            )}

            <SatelliteEvidenceDialog
              image={satelliteEvidence}
              baseUrl={forecast?.manifestUrl}
              onClose={() => setSatelliteEvidence(null)}
            />

            <SatelliteInset
              open={satelliteInsetOpen && satelliteMode && satelliteObservation !== null}
              onClose={() => setSatelliteInsetOpen(false)}
              storm={selectedStorm}
              observation={satelliteObservation}
            />

          {/* Closing removes the panel outright; the storm markers on the map are the
              way back to any storm's advisory. Until the run has a storm to describe,
              the panel is not mounted at all: a loading sentence in the place the
              advisory will occupy is more conspicuous than the wait. The CSS fade on
              .map-cyclone makes the arrival a transition rather than a pop. A retry
              against an already-loaded storm keeps that storm's panel on screen. */}
          {panelVisible && (
          <div className="map-cyclone">
          <CyclonePanel
            storms={storms}
            selected={trackedStorm}
            loading={isLoading}
            advisory={advisory ?? null}
            detectedCentre={forecast?.detectedCentre ?? null}
            offsetHours={offsetHours}
            previousOffsetHours={observationMode ? null : previousStepOffset}
            nextOffsetHours={observationMode ? null : nextStepOffset}
            onSelect={handleSelectStorm}
            onStep={handleStepCyclone}
            onRecenter={recenterStorm}
            showRecenter={mapMoved}
            language={language}
            activeLayer={observationMode ? activeLayerValue : activePalette.key}
            onSelectLayer={openAdvisoryLayer}
            onJumpToTime={jumpToAdvisoryTime}
            onOpenSatelliteImage={(image) => setSatelliteEvidence(image ?? null)}
            runTime={forecast?.runTime ?? null}
            audioBaseUrl={forecast?.manifestUrl}
            publishedAt={panelPublishedAt}
            onClose={() => setPanelOpen(false)}
            onStartTour={requestTourStart}
            tourStatus={{
              enabled: tourAvailability.enabled && mapReady,
              reason: tourAvailability.enabled
                ? mapReady
                  ? undefined
                  : t('tour.startDisabled.map')
                : t(tourAvailability.reason),
            }}
            />
          </div>
          )}

          {!panelVisible && !observationMode && stormsHere.length > 0 && stormPickerOpen && (
            <StormPicker
              storms={stormsHere}
              selected={selectedStorm}
              language={language}
              anchorRef={stormPickerButtonRef}
              onSelect={handleSelectStorm}
              onClose={() => setStormPickerOpen(false)}
            />
          )}

        {debugOpen && (
        <div className="debug-drawer" role="region" aria-label={t('debug.title')}>
          {/* First in the drawer, not third. It carries the title and the only way out of the
              panel, and having it sit under the first two controls meant the close button was
              below the fold on a short window. */}
          <div className="debug-drawer-head">
            <span className="eyebrow">{t('debug.title')}</span>
            <button type="button" className="icon-button" onClick={() => setDebugOpen(false)} aria-label={t('debug.close')}>
              <X size={15} />
            </button>
          </div>
          <div className="debug-group">
          {(activePalette.key === 'wind' || activePalette.source === 'steering') && (
                <div className="field-switch">
                  <label className="field-switch-label" htmlFor="scale-select">
                    {t('scale.label')}
                  </label>
                  <select
                    id="scale-select"
                    className="field-select"
                    value={colorScale}
                    onChange={(event) => {
                      setColorScale(event.target.value)
                      saveColorScale(event.target.value)
                    }}
                  >
                    {WIND_COLOR_SCALES.map((scale) => (
                      <option key={scale.id} value={scale.id}>
                        {t(scale.labelKey)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
          </div>

          {/* How the flow is drawn. Shown for steering and for the outflow/inflow
              layers, which use the same streamline tracer; on the wind and height
              layers there is nothing here to change and a row of sliders that do
              nothing is worse than no row at all. */}
          {(fieldKey.startsWith('steer_') || flowLevelOfField(fieldKey) !== null) && (
            <div className="debug-group debug-flow">
              <span className="eyebrow">{t('debug.flow')}</span>
                  <div className="range-control">
                    <div className="range-label">
                      <span>{t('debug.flowDensity')}</span>
                      <strong>{flowTuning.spacingScale.toFixed(2)}&times;</strong>
                    </div>
                    <input
                      type="range"
                      min="0.35"
                      max="2.5"
                      step="0.05"
                      value={flowTuning.spacingScale}
                      onChange={(event) => setFlowTuning({ spacingScale: Number(event.target.value) })}
                    />
                  </div>
                  <div className="range-control">
                    <div className="range-label">
                      <span>{t('debug.flowMinLength')}</span>
                      <strong>{Math.round(flowTuning.minLengthKm)} km</strong>
                    </div>
                    <input
                      id="flow-min-length"
                      type="range"
                      min="0"
                      max="650"
                      step="10"
                      value={flowTuning.minLengthKm}
                      onChange={(event) => setFlowTuning({ minLengthKm: Number(event.target.value) })}
                    />
                  </div>
                  <div className="range-control">
                    <div className="range-label">
                      <span>{t('debug.flowCalmFloor')}</span>
                      <strong>{flowTuning.calmFloorMs.toFixed(1)} m/s</strong>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="12"
                      step="0.1"
                      value={flowTuning.calmFloorMs}
                      onChange={(event) => setFlowTuning({ calmFloorMs: Number(event.target.value) })}
                    />
                  </div>
                  <div className="range-control">
                    <div className="range-label">
                      <span>{t('debug.flowVoid')}</span>
                      <strong>{flowTuning.vortexAvoidScale.toFixed(1)}&times;</strong>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="8"
                      step="0.5"
                      value={flowTuning.vortexAvoidScale}
onChange={(event) => setFlowTuning({
                          vortexAvoidScale: Number(event.target.value),
                        })}
                      />
                    </div>
              <div className="range-control">
                <div className="range-label">
                  <span>{t('debug.flowDash')}</span>
                  <strong>{Math.round(flowTuning.dashPeriodPx)} px</strong>
                </div>
                <input
                  type="range"
                  min="4"
                  max="220"
                  step="1"
                  value={flowTuning.dashPeriodPx}
                  onChange={(event) => setFlowTuning({ dashPeriodPx: Number(event.target.value) })}
                />
              </div>
              <div className="range-control">
                <div className="range-label">
                  <span>{t('debug.flowDuty')}</span>
                  <strong>{Math.round(flowTuning.dashDuty * 100)}%</strong>
                </div>
                <input
                  type="range"
                  min="0.05"
                  max="0.95"
                  step="0.01"
                  value={flowTuning.dashDuty}
                  onChange={(event) => setFlowTuning({ dashDuty: Number(event.target.value) })}
                />
              </div>
              <div className="field-switch">
                <label className="field-switch-label" htmlFor="flow-hairline">
                  {t('debug.flowHairline')}
                </label>
                <input
                  id="flow-hairline"
                  type="checkbox"
                  checked={flowTuning.hairline}
                  onChange={(event) => setFlowTuning({ hairline: event.target.checked })}
                />
              </div>
            </div>
          )}

          <div className="basemap-switch debug-basemap">
            <label className="basemap-switch-label" htmlFor="basemap-select">
              {t('basemap.label')}
            </label>
            <select
              id="basemap-select"
              className="field-select"
              value={basemap}
              onChange={(event) => {
                setBasemap(event.target.value)
                saveBasemap(event.target.value)
              }}
            >
              {basemaps().map((option) => (
                <option key={option.id} value={option.id}>
                  {t(option.labelKey)}
                </option>
              ))}
            </select>
          </div>


          <div className="debug-renderer">
            <div className="map-engine glass-card">
              <div className="engine-icon"><Cpu size={15} /></div>
              <div>
                <strong>
                  {stats.backend === 'webgpu'
                    ? t('map.status.renderer')
                    : stats.backend === 'webgl2'
                      ? t('map.status.rendererFallback')
                      : t('map.status.rendererStarting')}
                </strong>
                <span>
                  {stats.activeParticles
                    ? `${stats.activeParticles.toLocaleString(locale)} / ${stats.targetParticles.toLocaleString(locale)} ${t('app.particles')} · ${stats.fps || '—'} ${t('app.fps')}`
                    : t('app.preparingField')}
                  {/* The camera alongside the frame rate: both are answers to "why does this
                      feel wrong", and a selection flies to a fixed scale of 6, so knowing
                      where the map actually is settles most of those questions at once. */}
                  {mapZoom === null ? '' : ` · ${mapZoom.toFixed(1)} ${t('app.zoom')}`}
                </span>
              </div>
            </div>
          </div>
        <aside className="side-panel">
          <section className="panel controls-panel">
            <div className="section-heading">
              <div><span className="eyebrow">{t('panel.fieldControls')}</span><h2>{t('panel.rendering')}</h2></div>
              <Gauge size={17} className="heading-icon" />
            </div>
            {/* Only for a basemap that has a veil. A slider that does nothing on the
                other five is worse than no slider, so it is not shown at all there. */}
            {resolveBasemap(basemap).seaVeil && (
              <div className="range-control">
                <div className="range-label">
                  <span>{t('control.seaVeil')}</span>
                  <strong>{Math.round(seaVeil * 100)}%</strong>
                </div>
                <input
                  type="range"
                  min={SEA_VEIL_MIN}
                  max={SEA_VEIL_MAX}
                  step="0.01"
                  value={seaVeil}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    setSeaVeil(next)
                    saveSeaVeil(next)
                  }}
                />
              </div>
            )}
            <div className="range-control">
              <div className="range-label"><span>{t('control.windScale')}</span><strong>{windScale.toFixed(1)}×</strong></div>
              <input type="range" min="0.2" max="2.5" step="0.1" value={windScale} onChange={(event) => setWindScale(Number(event.target.value))} />
            </div>
            <div className="range-control">
              <div className="range-label"><span>{t('control.calmThreshold')}</span><strong>{t('control.kmhValue', { value: Math.round(calmThresholdKmh) })}</strong></div>
              <input type="range" min="0" max="40" step="1" value={calmThresholdKmh} onChange={(event) => setCalmThresholdKmh(Number(event.target.value))} />
            </div>
            <div className="range-control">
              <div className="range-label"><span>{t('control.lifetime')}</span><strong>{t('control.secondsValue', { value: lifetimeSeconds.toFixed(1) })}</strong></div>
              <input type="range" min="1" max="30" step="0.1" value={lifetimeSeconds} onChange={(event) => setLifetimeSeconds(Number(event.target.value))} />
            </div>
            {maskActive && (
              <>
                <div className="range-control mask-control">
                  <div className="range-label">
                    <span>{t('control.ridgeMask')}</span>
                    <button
                      type="button"
                      className={maskEnabled ? 'mask-toggle is-on' : 'mask-toggle'}
                      onClick={() => setMaskEnabled((value) => !value)}
                      aria-pressed={maskEnabled}
                    >
                      {maskEnabled ? t('control.ridgeMaskOn') : t('control.ridgeMaskOff')}
                    </button>
                  </div>
                </div>
                {maskEnabled && (
                  <>
                    <div className="range-control">
                      <div className="range-label">
                        <span>{t('control.ridgeThreshold')}</span>
                        <strong>{Math.round(maskBelow)} {activePalette.units}</strong>
                      </div>
                      <input
                        type="range"
                        min={maskMin}
                        max={maskMax}
                        step={maskStep}
                        value={maskBelow}
                        onChange={(event) => setMaskBelow(Number(event.target.value))}
                      />
                    </div>
                    <div className="range-control">
                      <div className="range-label">
                        <span>{t('control.ridgeFade')}</span>
                        <strong>{Math.round(maskBelow + maskBand)} {activePalette.units}</strong>
                      </div>
                      <input
                        type="range"
                        min={bandMin}
                        max={bandMax}
                        /* Continuous, because the published band is a percentile and
                           need not land on a coarse grid. On a fixed step the thumb
                           sat at 57.1 while the value it controlled was 58.2, so the
                           control disagreed with the readout about the same number. */
                        step="any"
                        value={maskBand}
                        onChange={(event) => setMaskBand(Number(event.target.value))}
                      />
                    </div>
                  </>
                )}
              </>
            )}
            <div className="range-control">
              <div className="range-label"><span>{t('control.trailWidth')}</span><strong>{Math.round(trailWidthPx)} px</strong></div>
              <input type="range" min={MIN_TRAIL_WIDTH_PX} max={MAX_TRAIL_WIDTH_PX} step="0.5" value={trailWidthPx} onChange={(event) => setTrailWidthPx(Number(event.target.value))} />
            </div>
            <div className="range-control">
              <div className="range-label"><span>{t('control.trailLength')}</span><strong>{t('control.secondsValue', { value: (trailSampleSeconds * TRAIL_SEGMENT_COUNT).toFixed(2) })}</strong></div>
              <input type="range" min={MIN_TRAIL_SAMPLE_SECONDS} max={MAX_TRAIL_SAMPLE_SECONDS} step="0.01" value={trailSampleSeconds} onChange={(event) => setTrailSampleSeconds(Number(event.target.value))} />
            </div>
            <div className="range-control">
              <div className="range-label"><span>{t('control.trailFalloff')}</span><strong>{trailFalloff.toFixed(1)}</strong></div>
              <input type="range" min={MIN_TRAIL_FALLOFF} max={MAX_TRAIL_FALLOFF} step="0.1" value={trailFalloff} onChange={(event) => setTrailFalloff(Number(event.target.value))} />
            </div>
            <div className="range-control">
              <div className="range-label"><span>{t('control.trailHead')}</span><strong>{trailHeadGain.toFixed(1)}</strong></div>
              <input type="range" min={MIN_TRAIL_HEAD_GAIN} max={MAX_TRAIL_HEAD_GAIN} step="0.1" value={trailHeadGain} onChange={(event) => setTrailHeadGain(Number(event.target.value))} />
            </div>
            <div className="range-control">
              <div className="range-label"><span>{t('control.trailTail')}</span><strong>{Math.round(trailTailShare * 100)}%</strong></div>
              <input type="range" min={MIN_TRAIL_TAIL_SHARE} max={MAX_TRAIL_TAIL_SHARE} step="0.01" value={trailTailShare} onChange={(event) => setTrailTailShare(Number(event.target.value))} />
            </div>
            <div className="range-control">
              <div className="range-label"><span>{t('control.opacity')}</span><strong>{Math.round(opacity * 100)}%</strong></div>
              <input type="range" min="0.15" max="1" step="0.01" value={opacity} onChange={(event) => setOpacity(Number(event.target.value))} />
            </div>
            <div className="range-control">
              <div className="range-label"><span>{t('control.heatmapOpacity')}</span><strong>{Math.round(heatmapOpacity * 100)}%</strong></div>
              <input type="range" min="0" max="1" step="0.01" value={heatmapOpacity} onChange={(event) => setHeatmapOpacity(Number(event.target.value))} />
            </div>
          </section>
        </aside>
        </div>
        )}
        {(isLoading || fieldLoading) && <div className="map-loading-bar" role="status" aria-label={t('map.loading')} />}
      </main>

      {loadError && !errorDismissed && (
        <div className="modal-backdrop" onClick={() => setErrorDismissed(true)}>
          <div className="about-modal error-modal" onClick={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setErrorDismissed(true)} aria-label={t('error.dismiss')}><X size={16} /></button>
            <div className="modal-icon error-modal-icon"><TriangleAlert size={21} /></div>
            <span className="eyebrow">{t('error.title')}</span>
            <h2>{t('error.title')}</h2>
            <p>{t('error.body')}</p>
            <dl className="error-detail">
              <dt>{t('error.source')}</dt>
              <dd className="error-url">{manifestUrl()}</dd>
              <dt>{t('map.status.layer')}</dt>
              <dd>{loadError}</dd>
            </dl>
            <div className="error-actions">
              <button className="analyze-button" onClick={load} disabled={isLoading}>
                {isLoading ? t('app.loading') : t('error.retry')} <RotateCcw size={13} />
              </button>
              <button className="analyze-button is-quiet" onClick={() => setErrorDismissed(true)}>
                {t('error.dismiss')}
              </button>
            </div>
          </div>
        </div>
      )}

      {settingsOpen && (
        <div className="article-backdrop" role="presentation" onClick={() => setSettingsOpen(false)}>
          <div
            className="article-dialog settings-dialog glass-card"
            role="dialog"
            aria-modal="true"
            aria-label={t('preferences.title')}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="article-header">
              <h2 className="article-title">{t('preferences.title')}</h2>
              <button
                type="button"
                className="article-close"
                onClick={() => setSettingsOpen(false)}
                aria-label={t('preferences.close')}
              >
                <X aria-hidden="true" size={16} />
              </button>
            </header>
            <div className="settings-options">
              <label className="locale-field" htmlFor="settings-language">
                <span>{t('app.language')}</span>
                <select
                  id="settings-language"
                  value={language}
                  onChange={(event) => setLanguage(event.target.value as 'en' | 'zh-Hant')}
                >
                  {LANGUAGES.map((code) => (
                    <option key={code} value={code}>{LANGUAGE_LABELS[code]}</option>
                  ))}
                </select>
              </label>
            </div>

            <ForecastTrackControls
              sources={forecastTrackSources}
              storm={selectedStorm}
              activeIds={activeForecastTrackIds}
              onToggle={toggleForecastTrack}
              spreadAvailable={availableModelSpreads.length > 0}
              showSpread={showForecastSpread}
              onToggleSpread={() => setShowForecastSpread((current) => !current)}
              galeTracks={galeTrackSources}
              galeSourceId={galeSourceId}
              onGaleSourceChange={setGaleSourceId}
              t={t}
              variant="settings"
            />

            {activeRadarProduct && (
              <RadarSettingsControls
                product={activeRadarProduct}
                bestMode={radarBestMode}
                spanHours={effectiveRadarSpanHours}
                stepMinutes={effectiveRadarStepMinutes}
                opacity={radarOpacity}
                hasCoverage={activeRadarCovered}
                onChangeSpan={changeRadarSpan}
                onChangeStep={changeRadarStep}
                onChangeOpacity={changeRadarOpacity}
                onRefresh={refreshRadar}
                t={t}
              />
            )}

            {activeSatelliteProduct && (
              <SatelliteSettingsControls
                product={activeSatelliteProduct}
                spanHours={satelliteSpanHours}
                stepMinutes={satelliteStep}
                opacity={satelliteOpacity}
                hasCoverage={activeSatelliteCovered}
                onChangeSpan={changeSatelliteSpan}
                onChangeStep={changeSatelliteStep}
                onChangeOpacity={changeSatelliteOpacity}
                onRefresh={refreshSatellite}
                onOpenInset={satelliteObservation ? () => {
                  setSettingsOpen(false)
                  setSatelliteInsetOpen(true)
                } : undefined}
                t={t}
              />
            )}
          </div>
        </div>
      )}

    </div>
  )
}

export default App
