import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { ErrorEvent, GeoJSONSource, ImageSource, Map as MapLibreMap, MapLayerMouseEvent, MapMouseEvent, RasterTileSource } from 'maplibre-gl'
import type { Feature, FeatureCollection } from 'geojson'
import { WindParticleRenderer } from '../lib/particleRenderer'
import type { FieldPalette } from '../lib/windHeatmap'
import {
  blendFlowGrids,
  flowGridToFloat,
  flowOffsetForTimeline,
  flowTimePair,
  sampleFlowDivergence,
  type FlowDocument,
  type FlowGrid,
} from '../lib/flowField'
import { flowLevelOfField } from '../lib/flowLayers'
import { layerPresentationFor } from '../lib/layerPresentation'
import { contourStats, type ContourCollection } from '../lib/contours'
import { heightGridFrom, smoothHeightGrid } from '../lib/heightGrid'
import { pressureCentresFromGrid, type PressureCentre } from '../lib/pressureCentres'
import {
  blendFieldGrids,
  createFieldGrid,
  fieldAlpha,
  fieldColor,
  fieldPaletteWithMask,
  steeringPalette,
  HEATMAP_HEIGHT,
  HEATMAP_LATITUDE_LIMIT,
  HEATMAP_WIDTH,
  cssColor,
  latitudeToWorldY,
  lutKey,
  RIDGE_AXIS_TINT,
  withWindColorScale,
  worldYToLatitude,
} from '../lib/windHeatmap'
import {
  forecastLinePoints,
  forecastPointsAfterObserved,
  forecastPointsForDisplay,
  ridgeSegmentsAtOffset,
  troughSegmentsAtOffset,
  type SteeringDocument,
  stormPointAtOffset,
  windAlignmentForOffset,
  WIND_U_FIELD,
  WIND_V_FIELD,
} from '../lib/forecast'
import {
  steeringGridAt,
  exclusionCentreAt,
  sampleGrid,
  subtractVortices,
  steeringLevelsFor,
  type SteeringFields,
  type SteeringGrid,
} from '../lib/steeringFlow'
import {
  defaultStreamlineOptions,
  STORM_CORE_RADIUS_KM,
  STORM_FOCUS_RADIUS_KM,
  stormCoreSeedCount,
  stormFocusSeedCount,
  streamlineBands,
} from '../lib/streamlines'
import type { FlowTuning } from '../lib/flowTuning'
import type { ContourBand } from '../lib/steeringLines'
import { resolveBasemap } from '../lib/basemaps'
import { ensembleMemberGeoJson, type EnsembleStorm } from '../lib/ensemble'
import {
  modelSpreadGeoJson,
  modelTrackGeoJson,
  type ActiveModelSpread,
  type ActiveModelTrack,
} from '../lib/guidance'
import { strikeProbabilityField } from '../lib/trackProbability'
import { CityLabels } from './CityLabels'
import { GaleAreaOverlay } from './GaleAreaOverlay'
import { StormTrackOverlay } from './StormTrackOverlay'
import { MapEdgeRuler } from './MapEdgeRuler'
import { TrackPointLabels } from './TrackPointLabels'
import { StormMarkers } from './StormMarkers'
import { translate, type Language } from '../lib/i18n'
import {
  forecastIntensityTrends,
  isIntensityTrend,
  trackPointDetails,
  type IntensityTrend,
  type TrackPointPhase,
} from '../lib/trackPoint'
import { windAlignmentEnabled } from '../lib/windAlignment'
import {
  INITIAL_CENTRE,
  initialBoundsFor,
  latitudeToWorld,
  longitudeToWorld,
} from '../lib/viewport'
import {
  prefetchSatelliteFrames,
  registerSatelliteProtocol,
  satelliteTileTemplate,
} from '../lib/satelliteCache'
import { prefetchRadarFrames } from '../lib/radarCache'
import type { SatelliteBounds, SatelliteFrame, SatelliteProduct } from '../lib/satellite'
import {
  radarCoverageMaskGeoJson,
  radarImageCoordinates,
  type RadarFrame,
  type RadarProduct,
} from '../lib/radar'
import type { MapTourApi, TourCamera } from '../lib/tour/types'
import type {
  ForecastData,
  ForecastFrame,
  MapViewport,
  ParticleStats,
  StormPoint,
  TropicalStorm,
  MapProbeApi,
  WindProbePoint,
} from '../types/weather'

const HEATMAP_SOURCE_ID = 'wind-speed'
const HEATMAP_LAYER_ID = 'wind-speed-layer'
/**
 * The flow layers' shading is drawn into the viewport rather than into a world
 * texture.
 *
 * A world image at 1440x721 has about ten screen pixels per texel at the zoom a
 * reader uses, so a smooth divergence feature acquired a staircase edge. The
 * field is also much coarser than the wind, and re-rendering it at the screen's
 * own resolution costs a fraction of a world-sized 4096 texture. This source is
 * therefore regenerated for the current camera; the world layer is kept for
 * every other field.
 */
const FLOW_HEATMAP_SOURCE_ID = 'flow-divergence'
const FLOW_HEATMAP_LAYER_ID = 'flow-divergence-layer'
/** A cap for very large windows; above this the image is sampled a little coarser. */
const FLOW_VIEWPORT_MAX_PIXELS = 1_200_000
const HEIGHT_CONTOUR_SOURCE_ID = 'height-contours'
const EMPTY_CONTOUR_COLLECTION: ContourCollection = { type: 'FeatureCollection', features: [] }
const HEIGHT_CONTOUR_LAYER_ID = 'height-contours-line'
const HEIGHT_CONTOUR_LABEL_LAYER_ID = 'height-contours-labels'
/**
 * One opacity for a contour and its label.
 *
 * The labels ride just above their line with no halo, so a fully opaque label would be
 * the darkest thing in the layer and would no longer read as part of the contour. Ridge
 * features keep a little more weight, but both line and text stay well under half opaque.
 */
const CONTOUR_OPACITY = ['case', ['get', 'ridge'], 0.35, 0.25] as never
/**
 * Labels carry more weight than their lines, and a translucent white halo separates the
 * black number from the teal/red field without turning it into a solid plate.
 */
const CONTOUR_LABEL_OPACITY = ['case', ['get', 'ridge'], 0.60, 0.50] as never
const PRESSURE_CENTRE_SOURCE_ID = 'pressure-centres'
const PRESSURE_CENTRE_LAYER_ID = 'pressure-centres-labels'
const RIDGE_SOURCE_ID = 'subtropical-ridges'
const RIDGE_LAYER_ID = 'ridge-axis'
const TROUGH_SOURCE_ID = 'trough-axes'
const TROUGH_HALO_LAYER_ID = 'trough-axes-halo'
const TROUGH_LAYER_ID = 'trough-axes-line'
// The trough is only published where a westerly trough actually steers a cyclone.
const TROUGH_AXIS_LEVELS = new Set([500, 300, 250])
const TROUGH_DASH: [number, number] = [2.2, 1.6]
const COASTLINE_LAYER_ID = 'coastline-overlay'
const COASTLINE_SHADOW_LAYER_ID = 'coastline-shadow'
const SEA_VEIL_LAYER_ID = 'sea-veil'
const SATELLITE_SOURCE_ID = 'satellite-imagery'
const SATELLITE_LAYER_ID = 'satellite-imagery-layer'
const RADAR_SOURCE_ID = 'radar-imagery'
const RADAR_LAYER_ID = 'radar-imagery-layer'
const RADAR_COVERAGE_SOURCE_ID = 'radar-coverage'
const RADAR_COVERAGE_LAYER_ID = 'radar-coverage-layer'
const STORM_SOURCE_ID = 'storm-tracks'
// The track layers are hidden while the advisory panel is closed: the markers are the
// way back in, and a full forecast line under them would describe a storm the panel is
// no longer showing. Kept in one list so the style rebuild and the visibility effect
// cannot drift apart.
const OBSERVED_STORM_LAYER_IDS = [
  'storm-observed-glow',
  'storm-observed-line',
  'storm-observed-points',
  'storm-satellite-points',
] as const
const FORECAST_STORM_LAYER_IDS = [
  'storm-track-glow',
  'storm-track-line',
  'storm-forecast-points',
] as const
// The member lines sit above the field and below the deterministic track: they are the
// evidence behind the probability, and the track is the line the probability is about.
const MEMBER_TRACKS_SOURCE_ID = 'storm-member-tracks'
const MEMBER_TRACKS_LAYER_ID = 'storm-member-tracks-layer'
const MODEL_SPREAD_SOURCE_ID = 'model-spread-tracks'
const MODEL_SPREAD_LAYER_ID = 'model-spread-tracks-layer'
const MODEL_TRACKS_SOURCE_ID = 'model-tracks'
const MODEL_TRACKS_LAYER_ID = 'model-tracks-layer'
// The basemap's own vector source. Its `water` layer is a set of sea and lake
// polygons, and the boundary of those polygons is the coastline, so the outline is
// available without shipping a coastline dataset of our own. It also cannot disagree
// with the sea fill underneath the field, which is drawn from the same geometry.
// Which source and layer hold that geometry is a property of the chosen style, so it
// is looked up per basemap rather than assumed. See BasemapOption.coastline.
const COASTLINE_COLOR = 'rgba(255, 255, 255, 0.80)'
const COASTLINE_SHADOW_COLOR = 'rgba(11, 13, 16, 0.50)'

export interface SatelliteOverlay {
  product: SatelliteProduct
  frames: SatelliteFrame[]
  frame: SatelliteFrame
  frameIndex: number
  opacity: number
  playing: boolean
  /** Bumped when the reader asks to clear the cache and re-request the frame. */
  revision: number
}

export interface RadarOverlay {
  product: RadarProduct
  frames: RadarFrame[]
  frame: RadarFrame
  frameIndex: number
  opacity: number
  playing: boolean
  /** Bumped when the reader asks to reload the current product. */
  revision: number
}

const removeSatelliteLayer = (map: MapLibreMap): void => {
  if (map.getLayer(SATELLITE_LAYER_ID)) map.removeLayer(SATELLITE_LAYER_ID)
  if (map.getSource(SATELLITE_SOURCE_ID)) map.removeSource(SATELLITE_SOURCE_ID)
}

/**
 * Put the satellite raster above the basemap and sea veil.
 *
 * The field, contours and tracks are added later in `installOverlays`, so they stay
 * above this layer without an explicit beforeId. In observed mode the field and its
 * annotations are hidden, leaving the image, the coastline and the observed track
 * as the only things over the basemap.
 */
const addSatelliteLayer = (map: MapLibreMap, overlay: SatelliteOverlay): void => {
  removeSatelliteLayer(map)
  map.addSource(SATELLITE_SOURCE_ID, {
    type: 'raster',
    tiles: [satelliteTileTemplate(overlay.product, overlay.frame)],
    tileSize: 256,
    maxzoom: overlay.product.maxZoom,
    attribution: overlay.product.attribution,
  })
  // The first install calls this before the field annotations and tracks exist, so
  // there is no beforeId and the image simply sits on top of the basemap. A later
  // install -- returning from a forecast field without a style rebuild -- has to be
  // told where the image belongs, or it would cover the coastline and observed track.
  const beforeId = [
    HEIGHT_CONTOUR_LAYER_ID,
    COASTLINE_SHADOW_LAYER_ID,
    MEMBER_TRACKS_LAYER_ID,
    'storm-observed-glow',
  ].find((id) => map.getLayer(id))
  map.addLayer({
    id: SATELLITE_LAYER_ID,
    type: 'raster',
    source: SATELLITE_SOURCE_ID,
    paint: {
      'raster-opacity': overlay.opacity,
      'raster-fade-duration': 120,
      'raster-resampling': 'linear',
    },
  }, beforeId)
}

const removeRadarLayer = (map: MapLibreMap): void => {
  if (map.getLayer(RADAR_LAYER_ID)) map.removeLayer(RADAR_LAYER_ID)
  if (map.getSource(RADAR_SOURCE_ID)) map.removeSource(RADAR_SOURCE_ID)
  if (map.getLayer(RADAR_COVERAGE_LAYER_ID)) map.removeLayer(RADAR_COVERAGE_LAYER_ID)
  if (map.getSource(RADAR_COVERAGE_SOURCE_ID)) map.removeSource(RADAR_COVERAGE_SOURCE_ID)
}

/**
 * Put a radar frame above the basemap and sea veil.
 *
 * RainViewer and JMA are tile pyramids; HKO publishes one georeferenced image per
 * frame. MapLibre has a source type for each, and the layer is the same in both cases.
 * The image source is used where the source image is a single rectangle rather than a
 * pyramid, which is exactly how HKO's KML describes its overlays.
 */
const addRadarLayer = (map: MapLibreMap, overlay: RadarOverlay): void => {
  removeRadarLayer(map)
  const bounds = overlay.frame.bounds ?? overlay.product.coverage
  if (overlay.product.delivery === 'tiles' && overlay.frame.tileTemplate) {
    map.addSource(RADAR_SOURCE_ID, {
      type: 'raster',
      tiles: [overlay.frame.tileTemplate],
      tileSize: overlay.product.tileSize,
      maxzoom: overlay.product.maxZoom,
      attribution: overlay.product.attribution,
    })
  } else if (overlay.frame.imageUrl) {
    map.addSource(RADAR_SOURCE_ID, {
      type: 'image',
      url: overlay.frame.imageUrl,
      coordinates: radarImageCoordinates(bounds),
    })
  } else {
    return
  }
  const beforeId = [
    HEIGHT_CONTOUR_LAYER_ID,
    COASTLINE_SHADOW_LAYER_ID,
    MEMBER_TRACKS_LAYER_ID,
    'storm-observed-glow',
  ].find((id) => map.getLayer(id))
  // The coverage mask is drawn under the radar. Its opaque cells are places where the
  // composite has no radar, so they read as a neutral wash rather than as an absence of
  // rain. Transparent cells let the radar and the basemap through.
  if (overlay.frame.coverageTileTemplate) {
    map.addSource(RADAR_COVERAGE_SOURCE_ID, {
      type: 'raster',
      tiles: [overlay.frame.coverageTileTemplate],
      tileSize: overlay.product.tileSize,
      maxzoom: overlay.product.maxZoom,
      attribution: overlay.product.attribution,
    })
    map.addLayer({
      id: RADAR_COVERAGE_LAYER_ID,
      type: 'raster',
      source: RADAR_COVERAGE_SOURCE_ID,
      paint: {
        'raster-opacity': 0.12,
        'raster-fade-duration': 0,
        'raster-resampling': 'linear',
      },
    }, beforeId)
  } else {
    const mask = radarCoverageMaskGeoJson(overlay.product)
    if (mask) {
      map.addSource(RADAR_COVERAGE_SOURCE_ID, { type: 'geojson', data: mask })
      map.addLayer({
        id: RADAR_COVERAGE_LAYER_ID,
        type: 'fill',
        source: RADAR_COVERAGE_SOURCE_ID,
        paint: {
          'fill-color': '#0b0d10',
          'fill-opacity': 0.12,
        },
      }, beforeId)
    }
  }
  map.addLayer({
    id: RADAR_LAYER_ID,
    type: 'raster',
    source: RADAR_SOURCE_ID,
    paint: {
      'raster-opacity': overlay.opacity,
      'raster-fade-duration': 120,
      'raster-resampling': 'linear',
    },
  }, beforeId)
}

// AIFS publishes its TC track as a single `type=tf` BUFR bulletin, and for the
// 2026-09-27T00Z cycle that track moves ~5 km/h while the model's own 10 m wind
// field moves ~15 km/h, diverging past 280 km by +24 h. The two AIFS products
// disagree; the forecast line is still drawn because it is the model's stated
// track, and it is styled separately from the authority's past track. Only the
// selected storm is drawn: an unselected cyclone has no marker, so a click cannot
// select something the reader cannot see.

// Native resolution costs 4 MB per texture upload against 512 KB for the old
// 512x256 raster, and the per-offset speed cache grows from 6.8 MB to 54 MB.
// That is cheap while paused (the heatmap only redraws when the timeline moves)
// but it is a real cost during playback on slower GPUs, and it cannot be measured
// from a software rasteriser. ?heatres=<width>x<height> lets it be A/B'd in the
// browser, e.g. ?heatres=512x256 to fall back to the coarse raster.
/**
 * The published step an offset falls in, which is the frame that can actually be drawn.
 *
 * The run publishes discrete 6-hour steps, so an offset between two of them names no
 * file. Reducing it to the nearest step is what lets the playhead move continuously while
 * the raster shows a real frame.
 */
const nearestFrameOffset = (offset: number, frames: { offsetHours: number }[] = []): number => {
  if (frames.length === 0) return offset
  let nearest = frames[0].offsetHours
  for (const frame of frames) {
    if (Math.abs(frame.offsetHours - offset) < Math.abs(nearest - offset)) nearest = frame.offsetHours
  }
  return nearest
}

const parseHeatmapSize = () => {
  const fallback = { width: HEATMAP_WIDTH, height: HEATMAP_HEIGHT }
  const raw = new URLSearchParams(window.location.search).get('heatres')
  const match = raw ? /^(\d{2,5})\s*[xX]\s*(\d{2,5})$/.exec(raw.trim()) : null
  if (!match) return fallback
  const width = Number(match[1])
  const height = Number(match[2])
  if (!Number.isFinite(width) || !Number.isFinite(height)) return fallback
  return { width: Math.min(4096, Math.max(64, width)), height: Math.min(4096, Math.max(64, height)) }
}

/**
 * Sample one divergence field over the visible camera, at image resolution.
 *
 * The image is stretched between four lon/lat corners by MapLibre, which is
 * linear in Mercator y rather than in latitude. Sampling worldY first is what
 * keeps the shading registered to the coastlines at every row.
 */
/**
 * A light screen-space blur over a sampled viewport field.
 *
 * The source wind is only known at half a degree, and even a smoothed derivative
 * keeps a little cell-scale texture. At the map's own resolution that texture is
 * a few pixels thick, which is exactly where the eye reads a soft staircase.
 * Two 1-2-1 passes are enough to take the edge off without moving the shape of a
 * storm-scale outflow channel; they are applied to the finished viewport, so the
 * blur is a screen radius rather than a physical one and does not grow when the
 * reader zooms in.
 */
const smoothViewportField = (
  values: Float32Array,
  width: number,
  height: number,
): Float32Array => {
  let source = values
  for (let pass = 0; pass < 2; pass += 1) {
    const horizontal = new Float32Array(values.length)
    for (let row = 0; row < height; row += 1) {
      const start = row * width
      for (let column = 0; column < width; column += 1) {
        let total = 0
        let weight = 0
        for (const [offset, tap] of [[-1, 1], [0, 2], [1, 1]] as const) {
          const value = source[start + ((column + offset + width) % width)]
          if (!Number.isFinite(value)) continue
          total += value * tap
          weight += tap
        }
        horizontal[start + column] = weight ? total / weight : Number.NaN
      }
    }
    const smoothed = new Float32Array(values.length)
    for (let row = 0; row < height; row += 1) {
      for (let column = 0; column < width; column += 1) {
        let total = 0
        let weight = 0
        for (const [offset, tap] of [[-1, 1], [0, 2], [1, 1]] as const) {
          const sourceRow = Math.min(height - 1, Math.max(0, row + offset))
          const value = horizontal[sourceRow * width + column]
          if (!Number.isFinite(value)) continue
          total += value * tap
          weight += tap
        }
        smoothed[row * width + column] = weight ? total / weight : Number.NaN
      }
    }
    source = smoothed
  }
  return source
}

const viewportDivergence = (
  grid: FlowGrid,
  bounds: { west: number; east: number; north: number; south: number },
  width: number,
  height: number,
): Float32Array => {
  const values = new Float32Array(width * height)
  const topWorldY = latitudeToWorldY(bounds.north)
  const bottomWorldY = latitudeToWorldY(bounds.south)
  for (let row = 0; row < height; row += 1) {
    const worldY = topWorldY + ((bottomWorldY - topWorldY) * (row + 0.5)) / height
    const latitude = worldYToLatitude(worldY)
    for (let column = 0; column < width; column += 1) {
      const longitude =
        bounds.west + ((column + 0.5) / width) * (bounds.east - bounds.west)
      values[row * width + column] = sampleFlowDivergence(grid, longitude, latitude)
    }
  }
  return smoothViewportField(values, width, height)
}

/**
 * The visible seed band for a streamline pass.
 *
 * The streamlines used to be traced over the whole world and then drawn with
 * most of their geometry off screen: at zoom 5 that is several thousand lines
 * for a viewport that can show a few hundred. Limiting the lattice to the
 * camera, with a margin so a pan does not uncover bare water, is what makes a
 * flow drag as cheap as the particle layer's.
 */
const streamlineBounds = (
  map: MapLibreMap,
): { west: number; east: number; south: number; north: number } | null => {
  const bounds = map.getBounds()
  const west = bounds.getWest()
  let east = bounds.getEast()
  if (east < west) east += 360
  const width = east - west
  const height = bounds.getNorth() - bounds.getSouth()
  if (!(width > 0) || width > 180 || !(height > 0)) return null
  const padX = width * 0.15
  const padY = height * 0.15
  return {
    west: west - padX,
    east: east + padX,
    south: Math.max(-HEATMAP_LATITUDE_LIMIT, bounds.getSouth() - padY),
    north: Math.min(HEATMAP_LATITUDE_LIMIT, bounds.getNorth() + padY),
  }
}

/**
 * The pressure level a field key refers to, e.g. gh850 -> 850. Returns null for the
 * synthetic wind layer, which has no height field and so no axis of its own.
 *
 * This must be null rather than undefined: the level filter treats undefined as
 * "match every level", which drew all five levels' axes stacked on top of each
 * other in the wind view.
 */
const levelOfField = (fieldKey: string): number | null => {
  const suffix = fieldKey.replace(/^gh/, '')
  return /^\d+$/.test(suffix) ? Number(suffix) : null
}

// Round dots rather than dashes. A zero-length dash with a round cap renders as a
// dot whose diameter is the line width.
const RIDGE_DOT_LENGTH = 0.01
const RIDGE_DOT_GAP = 3.2
/**
 * How the axis opacity relates to the shading opacity underneath it, as
 * (shading alpha, axis alpha) pairs.
 *
 * The two are not the same at equal value, for two reasons. The ribbon is a dark
 * saturated orange over dark ocean and disappears below roughly a fifth of full
 * strength, while the axis is a pale tint and stays legible much lower. And the
 * ribbon is a translucent fill read as a mass, where the axis is a two pixel stroke
 * read as a mark, which biases the stroke brighter at the same alpha.
 *
 * So the axis is held at zero until the shading is actually visible, then follows
 * it more gently than one for one. This is a perceptual mapping chosen to make the
 * axis look like part of the ribbon, not a derived quantity, and the dead zone is
 * what stops a lone line appearing over ground that shows no ridge at all.
 */
const RIDGE_ALPHA_TRANSFER: [number, number][] = [
  [0, 0],
  [0.2, 0],
  [0.4, 0.12],
  [0.6, 0.4],
  [0.8, 0.7],
  [1, 1],
]

export const steeringBandLevels = (band: string): readonly number[] =>
  STEERING_BAND_LEVELS[band] ?? []

/**
 * The band a steering layer draws, or null for every other layer.
 *
 * The composite keys carry the band in their own name, so this is a lookup rather than a
 * table that could fall out of step with the palette registry.
 */
export const STEERING_BAND_LEVELS: Record<string, readonly number[]> = {
  lo: [850, 700],
  mid: [850, 500],
  deep: [850, 200],
}

export const steeringBandOfField = (fieldKey: string | null): string | null => {
  if (fieldKey === 'steer_lo') return 'lo'
  if (fieldKey === 'steer_mid') return 'mid'
  if (fieldKey === 'steer_deep') return 'deep'
  return null
}

/** The zoom the map opens at on a wide screen, and so the density asked for before it is ready. */
const ZOOM_FALLBACK = 3

/**
 * How long the layer keeps waiting for the steering document before leaving the map alone.
 *
 * Bounded rather than endless: a run published before the steering field existed has none at all,
 * and that should settle into an empty layer rather than ask for it until the tab is closed.
 */
const FLOW_WAIT_ATTEMPTS = 28

/**
 * The steering layer as streamlines of the steering wind itself.
 *
 * Everything the line is drawn from is the field it is drawn over: the geometry is integrated
 * along the wind, and the speed that colours it is the mean along its own length. There is no
 * second field anywhere in the picture, which is the whole difference from the contour layer, where
 * the line came from geopotential height and the travelling dashes from the wind.
 *
 * Returns null only if the steering document has not arrived, which the caller waits on. Unlike
 * the contour path there is no height frame to wait for as well: streamlines are computed entirely
 * from the steering grid, so this layer no longer downloads `gh700`, `gh500` or `gh300` at all.
 */
/**
 * One steering band with the selected cyclone's own circulation taken out, in metres per second.
 *
 * Both the lines and the shading behind them are read from this, which is the only way they can be
 * guaranteed to be the same field: the lines are integrated along the wind, the shading is coloured
 * by its speed, and a reader who sees bright water under a set of dashes is entitled to assume the
 * dashes are going through it.
 *
 * Cached per band and hour, because the heatmap asks for it once per pixel and the vortex
 * subtraction walks every cell of a 180x90 grid each time it is not.
 */
const steeringBandSpeedCache = new Map<string, SteeringGrid | null>()

const steeringBandSpeed = (
  document: SteeringDocument,
  fields: SteeringFields | null,
  hour: number,
  band: string | null,
  storm: TropicalStorm | null,
): SteeringGrid | null => {
  const key = `${band ?? 'none'}:${hour}:${storm?.id ?? 'none'}`
  const cached = steeringBandSpeedCache.get(key)
  if (cached !== undefined) return cached
  const grid = steeringGridAt(document, hour, band ?? '', fields)
  // Not cached while it is absent. The bands for an hour arrive in their own file, so "not
  // here yet" is the normal first answer, and a cache that remembered it would keep returning
  // a missing layer for the rest of the session.
  if (!grid) return null
  const levels = steeringLevelsFor(document, hour, storm?.id ?? null)
  const result = subtractVortices(grid, STEERING_BAND_LEVELS[band ?? ''] ?? [], levels)
  // Bounded by the bands and the hours a run can have, so a long session cannot grow it without
  // end. Cleared with the rest of the field caches when the run changes.
  if (steeringBandSpeedCache.size > 64) steeringBandSpeedCache.clear()
  steeringBandSpeedCache.set(key, result)
  return result
}

/**
 * The steering layer as streamlines of the steering wind itself.
 *
 * Everything the line is drawn from is the field it is drawn over: the geometry is integrated along
 * the wind, and the speed that colours it is the mean along its own length. There is no second field
 * anywhere in the picture, which is the whole difference from what this layer used to draw, where
 * the line came from geopotential height and the travelling dashes from the wind.
 *
 * Returns null only if the steering document has not arrived, which the caller waits on. Nothing
 * else has to arrive: the streamlines are computed entirely from the steering grid, so this layer
 * downloads no `gh700`, `gh500` or `gh300` frame at all.
 */
const steeringStreamlineBands = (
  document: SteeringDocument | null,
  fields: SteeringFields | null,
  offsetHours: number,
  band: string | null,
  zoom: number,
  storm: TropicalStorm | null,
  bounds: { west: number; east: number; south: number; north: number } | null,
  tuning: FlowTuning,
): ContourBand[] | null => {
  if (!document) return null
  // Not a steering layer: an empty set, which clears whatever lines are on the map, and not
  // a wait. The fetch for the old hour may still be in flight when the reader switches away,
  // and its arrival must not draw a layer they have already left.
  if (!band) return []
  const hour = Math.round(offsetHours / 6) * 6
  // Null while this hour's file is still in flight, which the caller waits on. A run that
  // carries its bands inline needs no file and comes back a grid on the first attempt.
  const grid = steeringGridAt(document, hour, band ?? '', fields)
  if (!grid) return null

  // The cyclone's own circulation is removed before tracing, not after drawing. The contour layer
  // drew the field with the vortex in it and then cut a hole round the storm; here the wind the
  // lines follow is the wind the reader is being shown, all the way out, so there is no ring to cut.
  const levels = steeringLevelsFor(document, hour, storm?.id ?? null)
  const cleaned = subtractVortices(grid, STEERING_BAND_LEVELS[band ?? ''] ?? [], levels)
  const centre = exclusionCentreAt(
      levels,
      storm ? stormPointAtOffset(storm, hour) ?? null : null,
    )

  // The exclusion is the storm's own radius of maximum wind, times whatever the drawer says, and
  // never below a floor that keeps the core clean. It is not a constant: `rankineWindAt` falls off
  // as 1/r with no cutoff, so there is no radius at which "the subtraction stops acting" and a flat
  // number would be a guess dressed as a derivation. Ragasa's is 118 km.
  const widest = levels.reduce(
    (widest, level) => Math.max(widest, level.radiusPeakKm), 0,
  )
  const exclusionKm = widest > 0
    ? Math.min(900, Math.max(200, widest * tuning.vortexAvoidScale))
    : 0

  return streamlineBands(
    cleaned,
    defaultStreamlineOptions(zoom, {
      // A scale on the rung's spacing rather than a spacing of its own, so a control moved at one
      // zoom keeps the same relationship to the ladder at every other one.
      spacingDegrees: defaultStreamlineOptions(zoom).spacingDegrees * tuning.spacingScale,
      minLengthKm: tuning.minLengthKm,
      calmFloorMs: tuning.calmFloorMs,
      bounds: bounds ?? undefined,
      // Seeds are not placed in the middle of a removed Rankine profile, where a streamline
      // would follow a wind that is not really there.
      avoid: centre && exclusionKm > 0
        ? { longitude: centre.longitude, latitude: centre.latitude, radiusKm: exclusionKm }
        : null,
    }),
  ).map((bandRuns) => ({ band: bandRuns.band, contours: bandRuns.runs }))
}


/**
 * The outflow/inflow layer as streamlines of its own wind.
 *
 * Nothing is subtracted here, unlike steering. The cyclone's circulation is the
 * signal: at 850 hPa the lines turn into the storm, and at 200 hPa they leave
 * it along the outflow channels. A vortex fit would remove exactly what the
 * layer exists to show.
 *
 * The selected storm does change the seeding, though. The global lattice is
 * coarse by design, and around a 700 km cyclone it puts only a handful of seeds
 * where the reader is looking. A denser storm-centred disc is traced first and
 * the lattice is skipped inside it, so the outflow channels and the inflow ring
 * are drawn without thickening the whole world.
 *
 * Null only while the hour's file is still in flight, which the caller waits on.
 */
const flowStreamlineBands = (
  document: FlowDocument | null,
  grid: FlowGrid | null,
  hour: number,
  zoom: number,
  storm: TropicalStorm | null,
  bounds: { west: number; east: number; south: number; north: number } | null,
  tuning: FlowTuning,
): ContourBand[] | null => {
  if (!document) return null
  if (!grid) return null
  const field = flowGridToFloat(grid)
  const centre = storm ? stormPointAtOffset(storm, hour) : undefined
  return streamlineBands(
    field,
    defaultStreamlineOptions(zoom, {
      spacingDegrees: defaultStreamlineOptions(zoom).spacingDegrees * tuning.spacingScale,
      minLengthKm: tuning.minLengthKm,
      calmFloorMs: tuning.calmFloorMs,
      bounds: bounds ?? undefined,
      focus: centre
        ? {
            longitude: centre.longitude,
            latitude: centre.latitude,
            radiusKm: STORM_FOCUS_RADIUS_KM,
            seedCount: stormFocusSeedCount(zoom),
            // The inner disc is what makes the outflow read as leaving the centre rather
            // than as a set of lines that happen to pass nearby.
            coreRadiusKm: STORM_CORE_RADIUS_KM,
            coreSeedCount: stormCoreSeedCount(zoom),
          }
        : null,
    }),
  ).map((bandRuns) => ({ band: bandRuns.band, contours: bandRuns.runs }))
}

const ridgeGeoJson = (
  document: unknown,
  offsetHours: number,
  level: number | null,
): FeatureCollection => ({
  type: 'FeatureCollection',
  features:
    level === null
      ? []
      : ridgeSegmentsAtOffset(document as never, Math.round(offsetHours / 6) * 6, level).map((segment) => ({
    type: 'Feature',
        properties: { kind: 'ridge', peak: segment.peak },
        geometry: { type: 'LineString', coordinates: segment.coordinates },
      })),
})

const troughGeoJson = (
  document: unknown,
  offsetHours: number,
  level: number | null,
): FeatureCollection => ({
  type: 'FeatureCollection',
  features:
    level === null || !TROUGH_AXIS_LEVELS.has(level)
      ? []
      : troughSegmentsAtOffset(document as never, Math.round(offsetHours / 6) * 6, level).map((segment) => ({
          type: 'Feature',
          properties: { kind: 'trough', depth: segment.depth },
          geometry: { type: 'LineString', coordinates: segment.coordinates },
        })),
})

/** H/L markers for the pressure centres, with the centre pressure in the label. */
const pressureCentreGeoJson = (centres: readonly PressureCentre[]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: centres.map((centre) => ({
    type: 'Feature',
    properties: {
      kind: centre.kind === 'high' ? 'H' : 'L',
      pressure: Math.round(centre.pressure),
    },
    geometry: { type: 'Point', coordinates: [centre.longitude, centre.latitude] },
  })),
})

/**
 * Line opacity from the crest height, on the same ramp as the shaded layer.
 *
 * The line is drawn from the layer's own threshold and fade rather than a scale of
 * its own, so moving either control moves the ribbon and the axis together.
 *
 * A crest below the threshold yields zero, so the dots appear only over the ribbon
 * they trace and never float above bare basemap. `interpolate` clamps outside its
 * range, which gives a crest above the ramp full opacity for free.
 *
 * The value is the height on the axis, the same number the layer shades, so the
 * line and the ribbon cannot disagree about how strong the ridge is there.
 */
/** The layer's own opacity curve, so the two can be compared on equal terms. */
const ribbonAlpha = (t: number) => {
  const c = Math.min(1, Math.max(0, t))
  return c * c * (3 - 2 * c)
}

/**
 * Invert ribbonAlpha, by bisection. The layer evaluates a smoothstep and a style
 * expression cannot, so the axis's stops are placed at the heights where the
 * shading reaches each alpha worth matching.
 */
const heightAtRibbonAlpha = (target: number): number => {
  let low = 0
  let high = 1
  for (let step = 0; step < 24; step += 1) {
    const mid = (low + high) / 2
    if (ribbonAlpha(mid) < target) low = mid
    else high = mid
  }
  return (low + high) / 2
}

const ridgeOpacityExpression = (maskBelow: number | null, maskBand: number): unknown => {
  if (maskBelow === null) return 0.85
  const top = maskBelow + Math.max(1e-6, maskBand)
  const expression: unknown[] = ['interpolate', ['linear'], ['get', 'peak']]
  for (const [shading, axis] of RIDGE_ALPHA_TRANSFER) {
    expression.push(maskBelow + (top - maskBelow) * heightAtRibbonAlpha(shading), axis)
  }
  return expression
}

// Returns the pair of forecast frames that bracket an offset, so the heatmap can
// be cross-faded between them. Falls back to the nearest frame when the offset
// sits outside the available range.
const bracketFrames = (frames: ForecastFrame[], offsetHours: number) => {
  if (frames.length === 0) return { lower: 0, upper: 0 }
  const ordered = [...frames].sort((left, right) => left.offsetHours - right.offsetHours)
  const first = ordered[0].offsetHours
  const last = ordered[ordered.length - 1].offsetHours
  if (offsetHours <= first) return { lower: first, upper: first }
  if (offsetHours >= last) return { lower: last, upper: last }
  for (let index = 0; index < ordered.length - 1; index += 1) {
    const lower = ordered[index].offsetHours
    const upper = ordered[index + 1].offsetHours
    if (offsetHours >= lower && offsetHours <= upper) return { lower, upper }
  }
  return { lower: first, upper: first }
}

export interface FocusTarget {
  /** Bumped to re-trigger a flight to the same place. */
  id: number
  longitude: number
  latitude: number
  /**
   * The scale to fly at, when the caller has one.
   *
   * Omitted by the opening flight and by the six-hour steps, both of which keep
   * `map.getZoom()`: a step through time should move the camera, not the scale, and the
   * opening flight starts on the fitted basin, which is the view the reader arrived at.
   * A selection passes `STORM_SELECT_ZOOM` instead, so every storm is looked at at the
   * same size.
   */
  zoom?: number
  /**
   * Re-frame on the opening view rather than on a point. The basin button needs the
   * same view the map opens on, and restating it as a centre and a zoom meant the two
   * had to be kept in agreement by hand.
   */
  basin?: boolean
}

interface WindMapProps {
  forecast: ForecastData | null
  offsetHours: number
  /**
   * The observed satellite overlay, or null when the map is showing forecast fields.
   *
   * In observed mode the wind heatmap, contours and forecast track are hidden: they
   * describe a different time domain from the image, and leaving them visible would
   * invite the reader to read a model hour off a satellite picture.
   */
  satellite: SatelliteOverlay | null
  /** The observed radar overlay, or null when the map is showing forecast fields. */
  radar?: RadarOverlay | null
  observationMode: boolean
  /** Whether the advisory card is on screen, so the edge ruler can avoid it. */
  advisoryOpen: boolean
  /**
   * The map's visible longitude/latitude rectangle after a move or resize.
   *
   * Used to disable satellite products whose footprint is wholly outside the view.
   * Partial coverage remains selectable, so this is an intersection test rather
   * than a containment one.
   */
  onBounds?: (bounds: SatelliteBounds) => void
  /** Called on a reader's drag or zoom, not on a programmatic flight. */
  onMapGesture?: () => void
  /**
   * Where to fly the camera. A destination rather than a counter, because the
   * six-hour navigation has to move to a specific cyclone position and "please move
   * somewhere" is not enough to say where.
   */
  focusTarget: FocusTarget | null
    ridges: unknown | null
    /** Precomputed trough axes, or null when this run has none. */
    troughs: unknown | null
    /**
     * The steering field for this run, or null when the run wrote none.
     *
     * Read only for the three steering layers, and only when the selected storm has a
     * position to take its circulation out around. A run with no steering document draws
     * nothing extra, which is the normal case today and not a failure.
     */
    steering: SteeringDocument | null
    /**
     * The outflow/inflow flow index, or null when the run wrote none.
     *
     * The four divergence layers read their wind from this, one level and hour
     * at a time. A run without it draws nothing extra for those layers.
     */
    flow: FlowDocument | null
    /**
     * The storm whose circulation the steering layers take out.
     *
     * Not "the strongest" or "the nearest": the one the reader has selected. A run can have
     * several systems on it and the subtraction is only meaningful around one of them, so
     * there is no right answer until the reader says which.
     */
    selectedStorm: TropicalStorm | null
    /**
     * Every storm in the run.
     *
     * Only used for the markers shown while the advisory panel is closed. Kept as the
     * whole list rather than a prepared projection because the marker overlay already
     * resolves each storm's centre from the playhead.
     */
    storms: TropicalStorm[]
    /** Whether those markers are shown: the advisory panel is closed. */
    showStormMarkers: boolean
    /**
     * Whether the selected storm's track is drawn.
     *
     * The track belongs to the advisory panel. Once the panel is dismissed the only
     * storm furniture left is the marker that reopens it; the line and its labels would
     * otherwise keep describing a storm whose panel is gone.
     */
    showStormTrack: boolean
    /** Draw only the agency/observed path, not the forecast path. */
    observedTrackOnly?: boolean
    /** Stop the forecast path at this ISO time. */
    forecastTrackUntil?: string | null
    /** Open a storm's advisory from its marker. */
    onSelectStorm: (storm: TropicalStorm) => void
    /**
     * The selected storm's ensemble members, or null when the run has none for it.
     *
     * The member lines are drawn from these, and the strike-probability layer samples
     * its raster from them. Both disappear when this is null: a run published before
     * the ensemble existed, an agency track the ensemble does not use, and a run whose
     * ensemble fetch failed all mean "nothing to draw", not an error.
     */
    ensembleStorm: EnsembleStorm | null
    /** The size of the whole ensemble, the denominator of the probability. */
    ensembleSize: number
    /** Whether the members' own lines are drawn. */
    showMemberTracks: boolean
    /** Deterministic comparison tracks selected by the reader. */
    modelTracks?: readonly ActiveModelTrack[]
    /** Whether those comparison tracks are drawn. */
    showModelTracks?: boolean
    /** The one gale ring drawn on the forecast-track layer, or null. */
    galeTrack?: ActiveModelTrack | null
    /** Ensemble member tracks for the active comparison sources. */
    modelSpreads?: readonly ActiveModelSpread[]
    /** Whether the member tracks are drawn. */
    showModelSpreads?: boolean
    /**
     * Whether the timeline's bottom wash is drawn.
     *
     * The wash exists to give the timeline's controls a ground. A view without a
     * timeline (the forecast-track layer) should not carry a bottom shadow for a
     * control that is not there.
     */
    showTimelineScrim?: boolean
  windScale: number
  calmThresholdKmh: number
  lifetimeSeconds: number
  trailSampleSeconds: number
  trailWidthPx: number
  trailFalloff: number
  trailHeadGain: number
  trailTailShare: number
  ready: boolean
  opacity: number
  heatmapOpacity: number
  fieldKey: string
  fieldRevision: number
  /**
   * The published offsets of the selected field that are already resident.
   *
   * The contour layer fetches a step only when its frame is here. It is also the signal
   * that a frame has arrived: the forecast object keeps its identity as data lands, so
   * without this the request would run once before the bytes and never again.
   */
  residentFieldOffsets: number[]
  /** Streamlines or contours, and the numbers the debug drawer has moved. */
  flowTuning: FlowTuning
  fieldMaskBelow: number | null
  fieldMaskBand: number
  /**
   * Which basemap to draw under the field. Changing it replaces the MapLibre style
   * wholesale, which drops every layer of ours, so the overlays are re-installed
   * from the style.load handler rather than only at startup.
   */
  basemap: string
  /** 0 to 1, multiplied into the basemap's own veil ceiling. See BasemapOption.seaVeil. */
  seaVeil: number
  /** Id of the selected wind colour scale. Ignored by every other field. */
  colorScale: string
  language: Language
  onProbe: (point: WindProbePoint | null) => void
  /** The probe's geographic anchor, or null when there is none to follow. */
  probeLocation: { longitude: number; latitude: number } | null
  /** The anchor's fresh screen position as the map moves under it. */
  onProbeScreenMove: (screenX: number, screenY: number) => void
  /**
   * A handle for placing the probe without a map click, filled when the map exists.
   *
   * The flag content is dragged, not the map: the drag reports client pixels and something
   * has to turn them into the longitude, latitude and container-relative position a probe
   * point carries. That transform is the map's, so it lives here rather than as a second
   * implementation wherever the flag happens to be rendered. Null when the map is not up.
   */
  mapApiRef?: React.MutableRefObject<MapProbeApi | null>
  /**
   * The tour's camera and projection handle, filled when the map exists.
   *
   * The tour is a DOM overlay outside this component, but the projection, camera and
   * user-gesture events are the map's. Exposing them through a small ref keeps the tour
   * from reaching into MapLibre directly or inventing a second implementation of the
   * projection.
   */
  tourApiRef?: React.MutableRefObject<MapTourApi | null>
  /** Fires once the MapLibre instance exists, so a deep link can wait for it. */
  onMapReady?: () => void
  /** Whether the guided tour owns the screen; the edge ruler clears its title band. */
  tourActive?: boolean
  probePinned: boolean
  onUnpinProbe: () => void
  onStats: (stats: ParticleStats) => void
  /**
   * The camera's zoom, to one decimal, when a gesture has finished changing it.
   *
   * Fired on `zoomend` rather than on `zoom`, because this is a readout for a human watching
   * a map and not something a renderer should repaint for. The streamlines already round the
   * same number to pick a density; this one keeps the decimal, because the question it answers
   * is "what scale am I at", and `STORM_SELECT_ZOOM` is 6 exactly while a reader is somewhere
   * either side of it.
   */
  onZoom?: (zoom: number) => void
  onMapError: (message: string) => void
  /**
   * True while the map is painting an earlier hour than the playhead is asking for.
   *
   * Faded rather than blanked, because the earlier hour is real data and on a slow
   * connection it is the only thing there is to look at. Faded, though, because a reader
   * who trusts it is reading the wrong hour, and saying so in the panel alone puts the
   * warning where the eye is not.
   */
  stale: boolean
  /**
   * Whether a click may set the probe.
   *
   * Off while the frame is missing or failed. A probe reads the raster that is on screen,
   * so with an older hour up it would answer with a number labelled as the requested one,
   * which is the one failure no amount of dimming prevents.
   */
  probeEnabled: boolean
}

const toViewport = (map: MapLibreMap): MapViewport => {
  const bounds = map.getBounds()
  const west = longitudeToWorld(bounds.getWest())
  let east = longitudeToWorld(bounds.getEast())
  if (east <= west) east += 1
  return {
    west,
    east,
    north: latitudeToWorld(bounds.getNorth()),
    south: latitudeToWorld(bounds.getSouth()),
    width: Math.max(1, map.getContainer().clientWidth),
    height: Math.max(1, map.getContainer().clientHeight),
    zoom: map.getZoom(),
  }
}

const trackPointFeature = (
  storm: TropicalStorm,
  point: StormPoint,
  kind: 'observed-point' | 'forecast-point' | 'satellite-point',
  phase: TrackPointPhase,
  trend?: IntensityTrend,
): Feature => ({
  type: 'Feature',
  properties: {
    id: storm.id,
    name: storm.name,
    kind,
    phase,
    time: point.validTime ?? point.time,
    offsetHours: point.offsetHours ?? null,
    windKmh: point.windKmh ?? null,
    pressure: point.pressure ?? null,
    category: point.category ?? null,
    source: point.source ?? null,
    trend: trend ?? null,
  },
  geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
})

const stormGeoJson = (
  storm: TropicalStorm | null,
  offsetHours: number,
  options: { observedOnly?: boolean; forecastUntil?: string | null } = {},
): FeatureCollection => {
  if (!storm) return { type: 'FeatureCollection', features: [] }
  const features: Feature[] = []
  const trends = forecastIntensityTrends(storm)
  const observed = storm.observed ?? []
  if (observed.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {
        id: storm.id,
        name: storm.name,
        kind: 'observed-track',
        source: observed[observed.length - 1]?.source ?? null,
      },
      geometry: {
        type: 'LineString',
        coordinates: observed.map((point) => [point.longitude, point.latitude]),
      },
    })
  }
  for (const point of observed) {
    features.push(
      trackPointFeature(
        storm,
        point,
        point.kind === 'satellite' ? 'satellite-point' : 'observed-point',
        point.kind === 'satellite' ? 'satellite' : 'observed',
      ),
    )
  }
  const currentPoint = stormPointAtOffset(storm, offsetHours)
  const until = options.forecastUntil ? Date.parse(options.forecastUntil) : null
  const forecastPoints = options.observedOnly
    ? []
    : forecastPointsAfterObserved(storm).filter(
        (point) => until === null || !Number.isFinite(until) || Date.parse(point.validTime ?? point.time) <= until,
      )
  // The orange current marker sits at the playhead. A white forecast point at that same
  // step would read as a second, older centre, so omit only that one when the playhead
  // is exactly on a forecast step.
  const displayedForecastPoints = forecastPointsForDisplay(
    forecastPoints,
    currentPoint?.offsetHours,
  )
  const forecastLine = options.observedOnly
    ? []
    : forecastLinePoints(storm).filter(
        (point) => until === null || !Number.isFinite(until) || Date.parse(point.validTime ?? point.time) <= until,
      )
  if (forecastLine.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {
        id: storm.id,
        name: storm.name,
        kind: 'forecast-track',
        connector: forecastPoints.length > 0 && forecastLine[0] !== forecastPoints[0],
      },
      geometry: {
        type: 'LineString',
        coordinates: forecastLine.map((point) => [point.longitude, point.latitude]),
      },
    })
  }
  for (const point of displayedForecastPoints) {
    features.push(
      trackPointFeature(
        storm,
        point,
        'forecast-point',
        point.offsetHours === 0 ? 'analysis' : 'forecast',
        trends.get(point),
      ),
    )
  }
  return { type: 'FeatureCollection', features }
}

const trackPointPopupElement = (feature: Feature, language: Language): HTMLElement => {
  const properties = feature.properties ?? {}
  const phase: TrackPointPhase =
    properties.phase === 'observed' ||
    properties.phase === 'analysis' ||
    properties.phase === 'satellite'
      ? properties.phase
      : 'forecast'
  const details = trackPointDetails(
    {
      time: typeof properties.time === 'string' ? properties.time : undefined,
      offsetHours:
        typeof properties.offsetHours === 'number' ? properties.offsetHours : undefined,
      windKmh: typeof properties.windKmh === 'number' ? properties.windKmh : undefined,
      pressure: typeof properties.pressure === 'number' ? properties.pressure : undefined,
      category: typeof properties.category === 'string' ? properties.category : undefined,
      source: typeof properties.source === 'string' ? properties.source : undefined,
      trend: isIntensityTrend(properties.trend) ? properties.trend : undefined,
    },
    phase,
    language,
  )
  const root = document.createElement('div')
  root.className = 'track-point-popup'
  const head = document.createElement('div')
  head.className = 'track-point-head'
  const phaseLabel = document.createElement('span')
  phaseLabel.className = 'track-point-phase'
  phaseLabel.textContent = details.phaseLabel
  head.append(phaseLabel)
  if (typeof properties.name === 'string' && properties.name) {
    const name = document.createElement('strong')
    name.className = 'track-point-name'
    name.textContent = properties.name
    head.append(name)
  }
  root.append(head)
  if (details.time) {
    const time = document.createElement('time')
    time.className = 'track-point-time'
    if (typeof properties.time === 'string') time.dateTime = properties.time
    time.textContent = details.time
    root.append(time)
  }
  const figures = document.createElement('dl')
  figures.className = 'track-point-figures'
  const appendFigure = (label: string, value: string) => {
    if (!value) return
    const row = document.createElement('div')
    row.className = 'track-point-figure'
    const term = document.createElement('dt')
    term.textContent = label
    const description = document.createElement('dd')
    description.textContent = value
    row.append(term, description)
    figures.append(row)
  }
  // A forecast point shows the model's direction rather than its absolute wind: the
  // number is the part of an AI forecast that under-estimates most, while the change
  // between steps is still usable. An observed fix, and the model's +0 h analysis when
  // it has no earlier step, keep the measured value.
  if (details.trend) {
    appendFigure(translate(language, 'trackPoint.trend'), details.trend)
  } else if (phase !== 'forecast') {
    appendFigure(translate(language, 'trackPoint.wind'), details.wind)
  }
  appendFigure(translate(language, 'trackPoint.category'), details.category)
  appendFigure(translate(language, 'trackPoint.pressure'), details.pressure)
  appendFigure(translate(language, 'trackPoint.source'), details.source)
  if (figures.childElementCount > 0) root.append(figures)
  if (!details.hasMeasurement) {
    const empty = document.createElement('p')
    empty.className = 'track-point-empty'
    empty.textContent = translate(language, 'trackPoint.noIntensity')
    root.append(empty)
  }
  return root
}

/**
 * Fly the camera to a focus target, keeping the reader's zoom unless one is named.
 *
 * Safe to call before the style has arrived: it only moves the camera, and the map
 * honours that from construction. It is called eagerly by the focus effect and then
 * again after `fitInitialView` in `initialize`, because the fit snaps the camera back
 * to the basin and would otherwise cancel an opening flight that started first.
 */
/**
 * The cyclone panel's box, or null when there is nothing up to clear.
 *
 * One place to read it, because three callers need it for different questions -- how far
 * the focus must shift, the bottom-sheet overlap, and whether a point is hidden at all --
 * and copies of this query are how they come to disagree about when the panel is up. A
 * collapsed panel has no box; anything else is measured, not assumed.
 */
const cyclonePanelBox = (): DOMRect | null => {
  const panel = document.querySelector('.map-cyclone .cyclone-panel')
  if (!(panel instanceof HTMLElement)) return null
  const box = panel.getBoundingClientRect()
  return box.height > 0 ? box : null
}

/**
 * How much of the map's bottom edge the cyclone card covers, in pixels.
 *
 * On a phone the card floats over the bottom of the map, above the timeline, so centring
 * a storm puts it underneath the card. Measured from the card itself rather than from a
 * breakpoint or a constant, so the two cannot disagree about when the card is up.
 *
 * Only a card that occupies the map's lower band counts. It has to start below the top
 * fifth and reach the bottom fifth: the phone card does both, while the desktop card is
 * anchored to the top and is allowed to grow down -- on a 1280x800 window it is 720px
 * tall, past the middle of an 800px map, and a gate that only asked "does this reach the
 * centre" read that as a bottom sheet and pushed every focus up by half the map. Latitude
 * moved and longitude did not, which is the whole signature of the fault. The desktop card
 * is on the right rather than over the lower band, so it contributes nothing here; see
 * `sidePanelOverlapPx` for its horizontal inset.
 *
 * A collapsed card has no box and contributes nothing either. Capped well short of the
 * whole map, so a card taller than expected still leaves a chart to look at.
 */
const sheetOverlapPx = (map: MapLibreMap): number => {
  const box = cyclonePanelBox()
  if (!box) return 0
  const mapBox = map.getContainer().getBoundingClientRect()
  if (mapBox.height <= 0) return 0
  // A card in the lower band, not one anchored to the top. The phone card's top is near
  // the map's middle -- 414px of an 844px map -- so the old "below the middle" gate would
  // have excluded it by eight pixels; the desktop card starts at 20px and is excluded.
  if (box.top < mapBox.top + mapBox.height * 0.2) return 0
  if (box.bottom < mapBox.top + mapBox.height * 0.8) return 0
  const overlap = mapBox.bottom - box.top
  if (overlap <= 0) return 0
  return Math.min(overlap, mapBox.height * 0.8)
}

/**
 * How much of the map's right edge the desktop advisory covers, in pixels.
 *
 * The desktop panel floats over the right-hand side rather than taking a column out of
 * the layout. Centring a storm in the full container therefore puts it under the panel,
 * so a focus flight has to aim at the middle of the chart that remains visible. A panel
 * below the map (the phone layout) has no vertical overlap and contributes nothing.
 */
const sidePanelOverlapPx = (map: MapLibreMap): number => {
  const box = cyclonePanelBox()
  if (!box) return 0
  const mapBox = map.getContainer().getBoundingClientRect()
  if (mapBox.width <= 0) return 0
  const verticalOverlap = Math.min(box.bottom, mapBox.bottom) - Math.max(box.top, mapBox.top)
  if (verticalOverlap <= 0) return 0
  // Only a panel anchored to the right shifts the focus left. The phone card can also
  // overlap the map, but it spans the width from the left edge and is handled by
  // `sheetOverlapPx` instead.
  if (box.left <= mapBox.left + mapBox.width * 0.5) return 0
  const overlap = mapBox.right - box.left
  if (overlap <= 0) return 0
  return Math.min(overlap, mapBox.width * 0.6)
}

/**
 * Whether a geographic point is on the chart the reader can see.
 *
 * The map API uses this before flying to a storm for the six-hour stepper. A point under
 * the phone's cyclone sheet does not count as visible; the sheet is the part of the map
 * the reader cannot read.
 */
const pointIsVisible = (
  map: MapLibreMap,
  longitude: number,
  latitude: number,
): boolean => {
  const box = map.getContainer().getBoundingClientRect()
  if (box.width <= 0 || box.height <= 0) return false
  const projected = map.project([longitude, latitude])
  const x = projected.x
  const y = projected.y
  if (x < 0 || x > box.width || y < 0 || y > box.height) return false
  const sheet = cyclonePanelBox()
  if (!sheet) return true
  const left = sheet.left - box.left
  const right = sheet.right - box.left
  const top = sheet.top - box.top
  const bottom = sheet.bottom - box.top
  return !(x >= left && x <= right && y >= top && y <= bottom)
}

/**
 * Whether a point is already at the centre of the chart the reader can see.
 *
 * Merely being visible is not enough to skip an opening focus. A storm near the edge of
 * the basin is visible but not where the reader is being asked to look, and leaving it
 * there made the desktop opening feel off-centre. The centre is the padded centre, so a
 * phone sheet moves the target up and the desktop advisory moves it left rather than
 * hiding it.
 */
const pointIsNearCentre = (
  map: MapLibreMap,
  longitude: number,
  latitude: number,
): boolean => {
  const box = map.getContainer().getBoundingClientRect()
  if (box.width <= 0 || box.height <= 0) return false
  const projected = map.project([longitude, latitude])
  const centreX = (box.width - sidePanelOverlapPx(map)) / 2
  const centreY = (box.height - sheetOverlapPx(map)) / 2
  const tolerance = Math.min(box.width, box.height) * 0.04
  return (
    Math.abs(projected.x - centreX) <= tolerance &&
    Math.abs(projected.y - centreY) <= tolerance
  )
}

const applyFocusTarget = (
  map: MapLibreMap,
  target: FocusTarget,
  markApplied: (id: number) => void,
) => {
  if (target.basin) {
    const { clientWidth, clientHeight } = map.getContainer()
    map.fitBounds(initialBoundsFor(clientWidth, clientHeight), {
      padding: 0,
      duration: 900,
      essential: true,
    })
  } else {
    // A focus without a zoom is "go and look at this", not "reframe it". If it is
    // already at the visible centre there is nothing to go to, and flying would drag
    // the map out from under the reader and fetch a second set of tiles for the
    // privilege. Being visible but off-centre still moves: the opening view is meant to
    // put the storm where the reader is looking, not merely somewhere on the chart.
    // Focus targets that name a zoom still move: the selection scale is part of the
    // request.
    if (target.zoom === undefined && pointIsNearCentre(map, target.longitude, target.latitude)) {
      markApplied(target.id)
      return
    }
    // Padded by whatever the panel covers, so the storm lands in the middle of the map
    // the reader can actually see rather than in the middle of the full container. On a
    // phone that is the bottom sheet; on a desktop it is the advisory on the right.
    map.flyTo({
      center: [target.longitude, target.latitude],
      zoom: target.zoom ?? map.getZoom(),
      padding: {
        bottom: sheetOverlapPx(map),
        right: sidePanelOverlapPx(map),
      },
      duration: 900,
      essential: true,
    })
  }
  markApplied(target.id)
}

export function WindMap({
  forecast,
  offsetHours,
  satellite,
  radar = null,
  observationMode,
  advisoryOpen,
  onBounds,
  onMapGesture,
  focusTarget,
  ridges,
  troughs,
  steering,
  flow,
  selectedStorm,
  storms,
  showStormMarkers,
  showStormTrack,
  observedTrackOnly = false,
  forecastTrackUntil = null,
  onSelectStorm,
  ensembleStorm,
  ensembleSize,
  showMemberTracks,
  modelTracks = [],
  showModelTracks = false,
  galeTrack = null,
  modelSpreads = [],
  showModelSpreads = false,
  showTimelineScrim = true,
  windScale,
  calmThresholdKmh,
  lifetimeSeconds,
  trailSampleSeconds,
  trailWidthPx,
  trailFalloff,
  trailHeadGain,
  trailTailShare,
  ready,
  opacity,
  heatmapOpacity,
  fieldKey,
  fieldRevision,
  residentFieldOffsets,
  flowTuning,
  fieldMaskBelow,
  fieldMaskBand,
  basemap,
  seaVeil,
  colorScale,
  language,
  onProbe,
  mapApiRef,
  tourApiRef,
  onMapReady,
  tourActive = false,
  probeLocation,
  onProbeScreenMove,
  probePinned,
  onUnpinProbe,
  onStats,
  onZoom,
  onMapError,
  stale,
  probeEnabled,
}: WindMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const windAlignmentOn = useMemo(() => windAlignmentEnabled(), [])
  const mapRef = useRef<MapLibreMap | null>(null)
  const onMapReadyRef = useRef(onMapReady)
  const onMapGestureRef = useRef(onMapGesture)
  useEffect(() => {
    onMapReadyRef.current = onMapReady
  }, [onMapReady])
  useEffect(() => {
    onMapGestureRef.current = onMapGesture
  }, [onMapGesture])
  const veilRef = useRef(seaVeil)
  // Whether the app has asked for a storm focus, which then owns the camera. The first
  // resize below re-fits the opening view while the camera is still where the fit put it;
  // a load-focus flight starts from exactly that spot, so without this the refit reads as
  // "nothing moved yet" and yanks the camera back to the basin mid-flight.
  const focusTargetRef = useRef<FocusTarget | null>(focusTarget)
  // Which focus flights have already been handed to the map, so a re-render for an
  // unrelated reason does not fly the camera twice to the same place.
  const appliedFocusIdRef = useRef(0)
  // The opening fit owns the camera until it has happened. A focus target can arrive
  // while the style is still loading; applying it then starts a flight that the fit
  // immediately undoes, and the second application flies again. Waiting for the fit
  // means one move, from the view the reader actually sees.
  const initialViewReadyRef = useRef(false)
  /* Bumped when a lead time's steering bands arrive, so the flow layer redraws
     on their arrival rather than waiting for an unrelated change to re-run it. */
  const [steeringEpoch, setSteeringEpoch] = useState(0)
  const [flowEpoch, setFlowEpoch] = useState(0)

  const [mapInstance, setMapInstance] = useState<MapLibreMap | null>(null)
  /**
   * Bumped every time the overlays are installed onto a style.
   *
   * The overlays are torn down and rebuilt whenever the basemap changes, so a layer that
   * populates its own source from an effect can run that effect before the source exists
   * and then never run it again -- nothing in its dependencies has changed, because what
   * changed was the style underneath it. The steering flow did exactly that and drew
   * nothing until this was here: the source was added with the field the reader had when
   * the style loaded, and the effect that should have refilled it had already come and gone.
   */
  const [overlayEpoch, setOverlayEpoch] = useState(0)

  /**
   * The zoom the flow's density is chosen for, rounded.
   *
   * Only the streamlines have an opinion about zoom -- the seed spacing is read off a ladder with
   * one entry per level -- and it is deliberately not the map's zoom, but that rounded, so that a
   * gesture which crosses no ladder rung does not re-trace the world.
   *
   * Held as a state rather than read out of the map inside the drawing effect because the effect has
   * to be told when it changed; reading `getZoom()` there would give the right number and no way of
   * knowing it had moved.
   */
  const [flowZoom, setFlowZoom] = useState<number | null>(null)
  /**
   * The flow layer's own clock: the playhead quantised to the interpolation step.
   *
   * The published wind is six-hourly, but the layer blends the two surrounding fields, so
   * it can follow the 10 m wind's continuous playhead without re-tracing on every slider
   * tick. The quantisation is what bounds that work.
   */
  const flowClock = flowOffsetForTimeline(offsetHours)
  /** Bumped when the camera settles, so the visible streamline band is retraced. */
  const [flowCameraEpoch, setFlowCameraEpoch] = useState(0)
  const flowTuningRef = useRef(flowTuning)
  /**
   * The flow or steering layer the streamlines currently belong to.
   *
   * Switching level has to clear the old lines before the new field arrives, or the map
   * shows 200 hPa streamlines under an 850 hPa label for as long as the download takes.
   * The identity, not the hour, is what matters: scrubbing the timeline keeps the lines
   * until the next hour's bands are ready, which is the behaviour a reader expects.
   */
  const streamlineIdentityRef = useRef<string | null>(null)

  /**
   * The cursor says whether a click will do anything.
   *
   * Kept off the click handler's own path, which was installed once at startup and would
   * otherwise close over whatever availability it was given on the first render.
   */
  useEffect(() => {
    const canvas = mapInstance?.getCanvas()
    if (!canvas) return
    canvas.style.cursor = observationMode ? '' : probeEnabled ? 'grab' : 'progress'
  }, [mapInstance, probeEnabled, observationMode])
  const particleRendererRef = useRef<WindParticleRenderer | null>(null)
  const forecastRef = useRef(forecast)
  const offsetRef = useRef(offsetHours)
  const probeRef = useRef(onProbe)
  const probeLocationRef = useRef(probeLocation)
  const onProbeScreenMoveRef = useRef(onProbeScreenMove)
  const probeEnabledRef = useRef(probeEnabled)
  useEffect(() => { probeEnabledRef.current = probeEnabled }, [probeEnabled])
  const probePinnedRef = useRef(probePinned)
  const unpinProbeRef = useRef(onUnpinProbe)
  const statsRef = useRef(onStats)
  const zoomRef = useRef(onZoom)
  const errorRef = useRef(onMapError)
  const boundsRef = useRef(onBounds)
  const heatmapOpacityRef = useRef(heatmapOpacity)
  const windOptionsRef = useRef({ windScale, opacity, calmThresholdKmh, lifetimeSeconds })
  const trailOptionsRef = useRef({
    trailSampleSeconds,
    trailWidthPx,
    trailFalloff,
    trailHeadGain,
    trailTailShare,
  })
  const readyRef = useRef(ready)
  const fieldKeyRef = useRef(fieldKey)
  const maskRef = useRef({ below: fieldMaskBelow, band: fieldMaskBand })
  const steeringRef = useRef(steering)
  const selectedStormRef = useRef(selectedStorm)
  const ensembleStormRef = useRef(ensembleStorm)
  const ensembleSizeRef = useRef(ensembleSize)
  const showMemberTracksRef = useRef(showMemberTracks)
  const modelTracksRef = useRef<readonly ActiveModelTrack[]>(modelTracks)
  const showModelTracksRef = useRef(showModelTracks)
  const modelSpreadsRef = useRef<readonly ActiveModelSpread[]>(modelSpreads)
  const showModelSpreadsRef = useRef(showModelSpreads)
  const showStormTrackRef = useRef(showStormTrack)
  const observedTrackOnlyRef = useRef(observedTrackOnly)
  const forecastTrackUntilRef = useRef(forecastTrackUntil)
  const satelliteRef = useRef<SatelliteOverlay | null>(satellite)
  const radarRef = useRef<RadarOverlay | null>(radar)
  const observationModeRef = useRef(observationMode)
  const lastSatelliteProductRef = useRef<string | null>(null)
  const lastSatelliteRevisionRef = useRef<number | null>(null)
  const lastRadarProductRef = useRef<string | null>(null)
  const lastRadarFrameRef = useRef<string | null>(null)
  const lastRadarRevisionRef = useRef<number | null>(null)
  const ridgesRef = useRef(ridges)
  const troughsRef = useRef(troughs)
  const updateHeatmapRef = useRef<() => void>(() => {})
  // The colour scale is read through a ref like the mask and the field, so changing
  // it repaints without rebuilding the renderer. Only the wind palette has a
  // selectable scale, so for every other field this resolves to that field's own ramp.
  const colorScaleRef = useRef(colorScale)
  const basemapRef = useRef(basemap)
  // The style currently installed, so a re-render that does not change the basemap
  // does not reload it. MapLibre exposes no getter for the style URL it is showing.
  const styleUrlRef = useRef<string | null>(null)
  const trackPopupRef = useRef<maplibregl.Popup | null>(null)
  const trackPopupKeyRef = useRef('')
  const languageRef = useRef(language)

  useEffect(() => {
    forecastRef.current = forecast
    offsetRef.current = offsetHours
    focusTargetRef.current = focusTarget
    probeRef.current = onProbe
    probeLocationRef.current = probeLocation
    onProbeScreenMoveRef.current = onProbeScreenMove
    probePinnedRef.current = probePinned
    unpinProbeRef.current = onUnpinProbe
    statsRef.current = onStats
    zoomRef.current = onZoom
    errorRef.current = onMapError
    boundsRef.current = onBounds
    heatmapOpacityRef.current = heatmapOpacity
    windOptionsRef.current = { windScale, opacity, calmThresholdKmh, lifetimeSeconds }
    trailOptionsRef.current = {
      trailSampleSeconds,
      trailWidthPx,
      trailFalloff,
      trailHeadGain,
      trailTailShare,
    }
    readyRef.current = ready
    fieldKeyRef.current = fieldKey
    maskRef.current = { below: fieldMaskBelow, band: fieldMaskBand }
    ridgesRef.current = ridges
    troughsRef.current = troughs
    steeringRef.current = steering
    selectedStormRef.current = selectedStorm
    ensembleStormRef.current = ensembleStorm
    ensembleSizeRef.current = ensembleSize
    showMemberTracksRef.current = showMemberTracks
    modelTracksRef.current = modelTracks
    showModelTracksRef.current = showModelTracks
    modelSpreadsRef.current = modelSpreads
    showModelSpreadsRef.current = showModelSpreads
    showStormTrackRef.current = showStormTrack
    observedTrackOnlyRef.current = observedTrackOnly
    forecastTrackUntilRef.current = forecastTrackUntil
    satelliteRef.current = satellite
    radarRef.current = radar
    observationModeRef.current = observationMode
    colorScaleRef.current = colorScale
    basemapRef.current = basemap
    flowTuningRef.current = flowTuning
}, [forecast, offsetHours, heatmapOpacity, windScale, opacity, calmThresholdKmh, lifetimeSeconds,
    trailSampleSeconds, trailWidthPx, trailFalloff, trailHeadGain, trailTailShare, ready, onProbe, probePinned, onUnpinProbe,
    onStats, onZoom, onMapError, fieldKey, fieldRevision, ridges, troughs, fieldMaskBelow, fieldMaskBand, colorScale,
    basemap, steering, selectedStorm, ensembleStorm, ensembleSize, showMemberTracks, modelTracks, showModelTracks,
    modelSpreads, showModelSpreads,
    showStormTrack, satellite, radar, observationMode, focusTarget, onBounds])

  useEffect(() => {
    // The veil is a paint property on a layer the style installs. Updating the ref is
    // enough for the next style load; an existing layer has to be repainted as well.
    veilRef.current = seaVeil
    const map = mapRef.current
    const veil = resolveBasemap(basemap).seaVeil
    if (!map || !veil || !map.getLayer(SEA_VEIL_LAYER_ID)) return
    map.setPaintProperty(SEA_VEIL_LAYER_ID, 'fill-opacity', seaVeil * veil.maxOpacity)
  }, [seaVeil, basemap, overlayEpoch])

  useEffect(() => {
    languageRef.current = language
    trackPopupRef.current?.remove()
    trackPopupRef.current = null
    trackPopupKeyRef.current = ''
  }, [language])

  useEffect(() => {
    trackPopupRef.current?.remove()
    trackPopupRef.current = null
    trackPopupKeyRef.current = ''
  }, [selectedStorm])

  useEffect(() => {
    if (!mapContainerRef.current || !overlayRef.current) return
    let animationFrame = 0
    let disposed = false
    const initialStyle = resolveBasemap(basemapRef.current)
    if (!initialStyle.styleUrl) return
    // The protocol is global to MapLibre, so this is idempotent and safe on every mount.
    registerSatelliteProtocol()
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: initialStyle.styleUrl,
      // A close approximation first, then an exact fitBounds once the container has
      // been measured. Starting at a hardcoded centre and animating to the target on
      // load would fly the map across the world for no reason.
      center: INITIAL_CENTRE,
      zoom: 4,
      minZoom: 1.2,
      maxZoom: 10,
      maxPitch: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      // The basemap credits live on the About page rather than in a widget over the map.
      // MapLibre's control is a white plate in the corner of a field the reader is trying
      // to read, and it sat under the timeline's wash on a phone. The About page carries
      // the same provider names and links (see AboutBody and content/about.ts).
      attributionControl: false,
    })
      mapRef.current = map
      if (mapApiRef) {
        mapApiRef.current = {
          probeAt: (clientX: number, clientY: number) => {
            const box = mapContainerRef.current?.getBoundingClientRect()
            if (!box || box.width <= 0 || box.height <= 0) return null
            const point = map.unproject([clientX - box.left, clientY - box.top])
            return {
              longitude: point.lng,
              latitude: point.lat,
              screenX: clientX - box.left,
              screenY: clientY - box.top,
              containerWidth: box.width,
              containerHeight: box.height,
            }
          },
          // Whether a geographic point is on screen and out from under the panel. The
          // stepper asks before flying: a storm already in view stays put, and only one
          // that has left the visible chart moves the camera. The panel can be a bottom
          // sheet (mobile) or a top card (desktop), so a point is hidden only when it is
          // inside the panel's own rectangle, not merely below its top edge.
          isPointVisible: (longitude: number, latitude: number) =>
            pointIsVisible(map, longitude, latitude),
        }
      }
      if (tourApiRef) {
        const frameListeners = new Set<() => void>()
        const gestureListeners = new Set<() => void>()
        let frameQueued = 0
        const emitFrame = () => {
          if (frameQueued) return
          frameQueued = window.requestAnimationFrame(() => {
            frameQueued = 0
            for (const listener of frameListeners) listener()
          })
        }
        const emitGesture = () => {
          for (const listener of gestureListeners) listener()
        }
        // Programmatic flights also emit drag/zoom start events. Only a DOM event means
        // the reader moved the map; without this every slide would show "refocus".
        const gestureStart = (event: { originalEvent?: unknown }) => {
          if (event.originalEvent) emitGesture()
        }
        const moveTo = (
          target: TourCamera,
          duration: number,
          mode: 'fly' | 'ease',
        ): Promise<void> =>
          new Promise((resolve) => {
            let settled = false
            const finish = () => {
              if (settled) return
              settled = true
              map.off('moveend', finish)
              resolve()
            }
            map.once('moveend', finish)
            const options = {
              center: target.center,
              zoom: target.zoom,
              ...(target.bearing === undefined ? {} : { bearing: target.bearing }),
              ...(target.pitch === undefined ? {} : { pitch: target.pitch }),
              ...(target.padding === undefined ? {} : { padding: target.padding }),
              duration: Math.max(0, duration),
              essential: true,
            }
            if (duration <= 0) {
              map.jumpTo(options)
              finish()
              return
            }
            if (mode === 'fly') map.flyTo(options)
            else map.easeTo(options)
            // moveend is the normal completion. The timeout is for an interrupted
            // flight, where MapLibre may stop without emitting it; the controller
            // still needs the promise to settle so its transition can finish.
            window.setTimeout(finish, duration + 700)
          })
        const fitBoundsTo = (
          bounds: [[number, number], [number, number]],
          duration: number,
          padding?: { top: number; right: number; bottom: number; left: number },
        ): Promise<void> =>
          new Promise((resolve) => {
            let settled = false
            const finish = () => {
              if (settled) return
              settled = true
              map.off('moveend', finish)
              resolve()
            }
            map.once('moveend', finish)
            map.fitBounds(bounds, {
              padding,
              duration: Math.max(0, duration),
              essential: true,
            })
            window.setTimeout(finish, Math.max(0, duration) + 700)
          })
        const camera = () => {
          const center = map.getCenter()
          return {
            center: [center.lng, center.lat] as [number, number],
            zoom: map.getZoom(),
            bearing: map.getBearing(),
            pitch: map.getPitch(),
          }
        }
        const containerRect = () => {
          const box = map.getContainer().getBoundingClientRect()
          return { left: box.left, top: box.top, width: box.width, height: box.height }
        }
        const project = (position: [number, number]) => {
          const point = map.project(position)
          return { x: point.x, y: point.y }
        }
        const isVisible = (position: [number, number]) => {
          const point = project(position)
          const box = map.getContainer()
          return (
            point.x >= 0 &&
            point.y >= 0 &&
            point.x <= box.clientWidth &&
            point.y <= box.clientHeight
          )
        }
        map.on('move', emitFrame)
        map.on('zoom', emitFrame)
        map.on('resize', emitFrame)
        map.on('render', emitFrame)
        map.on('dragstart', gestureStart)
        map.on('zoomstart', gestureStart)
        map.on('rotatestart', gestureStart)
        map.on('pitchstart', gestureStart)
        tourApiRef.current = {
          camera,
          flyTo: (target, durationMs) => moveTo(target, durationMs, 'fly'),
          easeTo: (target, durationMs) => moveTo(target, durationMs, 'ease'),
          fitBounds: fitBoundsTo,
          jumpTo: (target) => {
            map.jumpTo({
              center: target.center,
              zoom: target.zoom,
              ...(target.bearing === undefined ? {} : { bearing: target.bearing }),
              ...(target.pitch === undefined ? {} : { pitch: target.pitch }),
              ...(target.padding === undefined ? {} : { padding: target.padding }),
            })
          },
          stop: () => map.stop(),
          project,
          containerSize: () => ({
            width: map.getContainer().clientWidth,
            height: map.getContainer().clientHeight,
          }),
          containerRect,
          onFrame: (listener) => {
            frameListeners.add(listener)
            return () => frameListeners.delete(listener)
          },
          onUserGesture: (listener) => {
            gestureListeners.add(listener)
            return () => gestureListeners.delete(listener)
          },
          isVisible,
        }
        map.on('remove', () => {
          window.cancelAnimationFrame(frameQueued)
          frameQueued = 0
          frameListeners.clear()
          gestureListeners.clear()
        })
      }
      styleUrlRef.current = initialStyle.styleUrl
      // A handle on the map itself, but only when asked for by the URL. Nothing in the app
      // reads it, and without it there is no way to test that anything was drawn: the map is a
      // canvas, so every assertion about it is otherwise a guess from the outside, and the one
      // that matters most -- whether the field layer is on screen at all -- has no non-pixel
      // evidence to check. Gated the same way `?theme` and `?demo` are, so it is a handle
      // rather than a permanent global.
      if (new URLSearchParams(window.location.search).has('probe')) {
        ;(window as unknown as { __knowindMap?: unknown }).__knowindMap = map
      }
      setMapInstance(map)
      onMapReadyRef.current?.()
    const handleMapError = (event: ErrorEvent) => {
      const message = event.error?.message
      if (message) errorRef.current(message)
    }
    map.on('error', handleMapError)
    // Programmatic flights also emit drag/zoom start events. Only an event produced by
    // the DOM means the reader moved the camera; that is what reveals the recenter
    // control in the advisory panel.
    const handleMapGesture = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) onMapGestureRef.current?.()
    }
    map.on('dragstart', handleMapGesture)
    map.on('zoomstart', handleMapGesture)
    // The flag follows the map. Its screen position was measured at click time, so any
    // pan, zoom, rotation or resize after that leaves the dot pointing at empty water
    // while the reading describes the place it used to be on. Re-projecting the anchor
    // on every camera change keeps the two together; the geography is the source of
    // truth here, and the pixels follow it rather than the other way round.
    const followProbe = () => {
      const location = probeLocationRef.current
      if (!location) return
      const { x, y } = map.project([location.longitude, location.latitude])
      onProbeScreenMoveRef.current?.(x, y)
    }
    map.on('move', followProbe)
    map.on('zoom', followProbe)
    map.on('rotate', followProbe)
    map.on('resize', followProbe)
    // No ScaleControl. A distance bar over a satellite image of the open ocean is a claim
    // about the projection underneath, drawn at a size that is legible on a desktop and
    // wrong on a phone; and the map has one honest scale already, the one in the legend.
    // The reader who needs metres has the coordinates in the probe.
    // No AttributionControl either: the constructor disables it, and the basemap credits
    // are on the About page. Adding one here would put the widget back.
    const trackPointLayers = [
      'storm-observed-points',
      'storm-satellite-points',
      'storm-forecast-points',
    ]
    const closeTrackPointPopup = () => {
      const popup = trackPopupRef.current
      trackPopupRef.current = null
      trackPopupKeyRef.current = ''
      popup?.remove()
    }
    const showTrackPointPopup = (feature: Feature) => {
      const geometry = feature.geometry
      if (geometry.type !== 'Point') return
      const properties = feature.properties ?? {}
      const key = [
        properties.kind,
        properties.time,
        properties.offsetHours,
        geometry.coordinates.join(','),
      ].join('|')
      if (trackPopupRef.current && trackPopupKeyRef.current === key) return
      closeTrackPointPopup()
      const popup = new maplibregl.Popup({
        closeButton: true,
        closeOnClick: false,
        offset: 12,
        maxWidth: '280px',
        className: 'track-point-popup-shell',
      })
      popup.setLngLat(geometry.coordinates as [number, number])
      popup.setDOMContent(trackPointPopupElement(feature, languageRef.current))
      popup.on('close', () => {
        if (trackPopupRef.current !== popup) return
        trackPopupRef.current = null
        trackPopupKeyRef.current = ''
      })
      popup.addTo(map)
      // MapLibre appends a popup to the map container, which is the bottom layer of the
      // stage: the particle canvas and the SVG track overlay paint above it, so the wind
      // animated over the card and the track line crossed it. The stage has the same size
      // and origin as the map container, so moving the element there leaves MapLibre's own
      // projection untouched while letting the card sit above both.
      const stage = map.getContainer().parentElement
      const element = popup.getElement()
      if (stage && element) stage.appendChild(element)
      trackPopupRef.current = popup
      trackPopupKeyRef.current = key
    }
    const handleTrackPointEnter = () => {
      map.getCanvas().style.cursor = 'pointer'
    }
    const handleTrackPointLeave = () => {
      map.getCanvas().style.cursor = probeEnabledRef.current ? 'grab' : 'progress'
    }
    const handleTrackPointClick = (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0]
      if (!feature) return
      showTrackPointPopup(feature)
    }
    map.on('mouseenter', trackPointLayers, handleTrackPointEnter)
    map.on('mouseleave', trackPointLayers, handleTrackPointLeave)
    map.on('click', trackPointLayers, handleTrackPointClick)
    // Click only. A probe that followed the cursor was on screen constantly, over
    // whatever the reader was trying to look at, and it covered the map rather than
    // answering a question the reader had asked.
    const handleMapClick = (event: MapMouseEvent) => {
      // A click on a track point opens its card instead of the probe. Asking the rendered
      // layers rather than timing the layer listener avoids a race: both handlers run for
      // the same gesture, and the map-wide one must stand down only for that point.
      const pointLayersPresent = trackPointLayers.some((layer) => map.getLayer(layer))
      if (
        pointLayersPresent &&
        map.queryRenderedFeatures(event.point, { layers: trackPointLayers }).length > 0
      ) {
        return
      }
      closeTrackPointPopup()
      if (!probeEnabledRef.current) return
      const { x, y } = map.project(event.lngLat)
      const box = mapContainerRef.current?.getBoundingClientRect()
      probeRef.current({
        longitude: event.lngLat.lng,
        latitude: event.lngLat.lat,
        pinned: false,
        screenX: x,
        screenY: y,
        containerWidth: box?.width ?? 0,
        containerHeight: box?.height ?? 0,
      })
    }
    const handleProbeKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (trackPopupRef.current) {
        event.preventDefault()
        closeTrackPointPopup()
        return
      }
      if (!probePinnedRef.current) return
      event.preventDefault()
      unpinProbeRef.current()
    }
    map.on('click', handleMapClick)
    window.addEventListener('keydown', handleProbeKeyDown)

    // The particle field is a separate Three.js canvas with its own orthographic
    // camera, and it only lines up with the map if it is told where the map is
    // looking. It used to be told on the map's move and resize events, which is not
    // the same thing as being correct: a programmatic fitBounds followed by the
    // container's own first resize left the overlay a frame behind, so the field drew
    // shifted north of the weather until the reader dragged the map. Read the camera
    // every frame instead and push it only when the numbers actually change.
    let lastViewportKey = ''
    const updateViewport = () => {
      if (!particleRendererRef.current || disposed) return
      const viewport = toViewport(map)
      const key = [
        viewport.west,
        viewport.east,
        viewport.north,
        viewport.south,
        viewport.width,
        viewport.height,
        viewport.zoom,
      ].join('|')
      if (key === lastViewportKey) return
      lastViewportKey = key
      particleRendererRef.current.setViewport(viewport)
    }

    /**
     * Report the visible rectangle after a gesture or resize.
     *
     * `moveend` rather than `move`: the layer menu's coverage state only needs to be
     * current when the reader can act on it, and a state update on every frame of a
     * drag would re-render the whole app for no visible gain. Programmatic flights and
     * fits also end with moveend, so the menu is correct after the camera settles.
     */
    const publishBounds = () => {
      if (disposed) return
      const bounds = map.getBounds()
      boundsRef.current?.({
        west: bounds.getWest(),
        south: bounds.getSouth(),
        east: bounds.getEast(),
        north: bounds.getNorth(),
      })
    }
    map.on('moveend', publishBounds)
    map.on('resize', publishBounds)

    let updateHeatmap = () => {}

    const render = (timestamp: number) => {
      if (disposed) return
      updateViewport()
      updateHeatmap()
      particleRendererRef.current?.resize()
      if (!observationModeRef.current) {
        particleRendererRef.current?.renderFrame(timestamp)
      }
      animationFrame = requestAnimationFrame(render)
    }

    const initialize = async () => {
      try {
        // The style, not the map. This used to wait for `load`, which MapLibre does
        // not fire until every source in the style has fetched its first tile. The
        // ocean styles carry dozens of sources, so the wait was as long as the
        // slowest of them, and the particle overlay sat there with no size and no
        // viewport for all of it: an unsized 300x150 canvas stretched over the map,
        // which is the field appearing in the wrong place with none of it in
        // register. Nothing below needs a tile; it needs a style, so that is what
        // this waits for. `load` is kept as a second door so a style that finished
        // between the check and the listener cannot leave this hanging.
        await new Promise<void>((resolve, reject) => {
          if (map.isStyleLoaded()) {
            resolve()
            return
          }
          let settled = false
          const timeout = window.setTimeout(() => {
            if (settled) return
            settled = true
            map.off('style.load', onStyleLoad)
            map.off('load', onStyleLoad)
            map.off('error', onLoadError)
            reject(new Error('Map style did not load within 15 seconds'))
          }, 15000)
          const onStyleLoad = () => {
            if (settled) return
            settled = true
            window.clearTimeout(timeout)
            map.off('load', onStyleLoad)
            map.off('error', onLoadError)
            resolve()
          }
          const onLoadError = (event: ErrorEvent) => {
            if (settled || map.isStyleLoaded()) return
            settled = true
            window.clearTimeout(timeout)
            map.off('style.load', onStyleLoad)
            map.off('load', onStyleLoad)
            reject(new Error(event.error?.message ?? 'Map style failed to load'))
          }
          map.once('style.load', onStyleLoad)
          map.once('load', onStyleLoad)
          map.on('error', onLoadError)
        })
        if (disposed) return
        // The particle overlay is allowed to fail without taking the field with it.
        //
        // It is not a dependency of anything below -- the heat map is a raster layer the map
        // draws itself, and the ridge boundary and the tracks are line layers -- but it was created
        // first, so a machine with no usable WebGL context lost the whole map rather than only
        // the moving part of it. A missing animation is a smaller failure than a missing
        // forecast, and a still field serves the reader better than an empty screen with an
        // error on it.
        let particleRenderer: WindParticleRenderer | null = null
        // The particle renderer asks for a sample per particle per frame. Recomputing
        // the storm-relative alignment there would sort the frames and walk the track
        // thousands of times a second, so cache it by forecast/storm/offset identity.
        let alignmentForecast: ForecastData | null = null
        let alignmentStorm: TropicalStorm | null = null
        let alignmentOffset = Number.NaN
        let alignment = null as ReturnType<typeof windAlignmentForOffset>
        try {
          particleRenderer = await WindParticleRenderer.create({
            canvas: overlayRef.current as HTMLCanvasElement,
            maxParticles: 24000,
            // Still air when there is no run. The overlay is hidden until `ready` goes
            // true, so this only covers the window between the ref being set and the
            // field being gated on, and it returns a real reading rather than throwing
            // in the middle of an animation frame.
            sampleWind: (longitude, latitude, frameOffset) => {
              const current = forecastRef.current
              if (!current) return { u: 0, v: 0 }
              const storm = selectedStormRef.current
              if (
                current !== alignmentForecast ||
                storm !== alignmentStorm ||
                frameOffset !== alignmentOffset
              ) {
                alignmentForecast = current
                alignmentStorm = storm
                alignmentOffset = frameOffset
                alignment = windAlignmentOn
                  ? windAlignmentForOffset(storm, frameOffset, current.frames)
                  : null
              }
              return current.sample(longitude, latitude, frameOffset, alignment)
            },
            getForecastOffset: () => offsetRef.current,
            frameOffsets: forecastRef.current?.frames.map((frame) => frame.offsetHours) ?? [],
            onStats: (stats) => statsRef.current(stats),
            onError: (message) => errorRef.current(message),
          })
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unable to start the particle field'
          errorRef.current(message)
        }
        if (disposed) {
          particleRenderer?.dispose()
          return
        }
        particleRendererRef.current = particleRenderer
        // The effects above may have run before the asynchronous renderer existed.
        // Apply the opening values here as well, or the first frame keeps the
        // renderer defaults instead of the panel's state.
        particleRenderer?.setWindOptions(windOptionsRef.current)
        const presentation = layerPresentationFor(
          fieldKeyRef.current,
          observationModeRef.current,
        )
        particleRenderer?.setParticleDensityScale(presentation.particleDensityScale)
        particleRenderer?.setTrailWidthPx(trailOptionsRef.current.trailWidthPx)
        particleRenderer?.setTrailOptions(trailOptionsRef.current)
        particleRenderer?.setViewport(toViewport(map))
        particleRenderer?.setParticlesVisible(presentation.particlesVisible)
        // Everything below is style-dependent and lives in installOverlays, because
        // setStyle throws all of it away. The buffers and caches here are not, so they
        // stay in initialize and survive every basemap change: a repaint after a switch
        // reuses the value grids it already has instead of resampling 72 hours of wind.
        const { width: heatmapWidth, height: heatmapHeight } = parseHeatmapSize()
        // One grid per forecast offset per field, so a frame only has to be sampled
        // once. About 54MB per field for a 72h run at native size, so the cache is
        // keyed by field as well as offset. Deliberately not keyed by colour scale:
        // these are wind speeds, and they do not change when the ramp does.
        const fieldGrids = new Map<string, Float32Array>()
        const pixelCount = heatmapWidth * heatmapHeight
        const pixelBuffer = new Uint8ClampedArray(pixelCount * 4)
        const heatmapImage = new ImageData(heatmapWidth, heatmapHeight)
        // Keyed on the run rather than the object: App replaces the forecast object
        // when supplemental documents arrive, and that must not discard a wind grid
        // that took a million samples to build. A new run, or a republished revision
        // with the same run time, has a different updatedAt.
        let cachedForecastRunKey: string | null = null
/**
           * The value grid for one hour, or null when the frames it needs have not arrived.
           *
           * The null is the whole point. A grid sampled from frames nobody has fetched comes back
           * entirely NaN, and caching that made the field blank at that hour for the rest of the
           * run: the cache is only cleared when the forecast itself changes, so once the empty
           * grid was in it the real one was never rebuilt, however many times the bytes landed.
           * The reader seeks to an hour whose frame is still coming, watches the field vanish,
           * and it never comes back.
           *
           * So an empty grid is not cached and not returned. Refusing is what lets the caller
           * leave the previous hour on screen and try again on the next frame, which is the
           * difference between waiting and being left with nothing.
           */
          const fieldGrid = (spec: FieldPalette, offsetHours: number): Float32Array | null => {
            const storm = ensembleStormRef.current
            // The probability is cumulative over the whole track and does not change
            // with the playhead, so its grid is cached against the storm rather than
            // the hour. Every other field is one hour's frame and is cached per hour.
            const key =
              spec.source === 'ensemble'
                ? `${spec.key}:${storm?.id ?? '-'}`
                : `${spec.key}:${offsetHours}`
            const cached = fieldGrids.get(key)
            if (cached) return cached
// Four sources now, and the steering one is the band the lines are drawn from --
              // same field, same subtraction, so the shading and the streamlines cannot disagree
              // about where the fast water is. The probability is the fourth: it is sampled
              // through the same field renderer so its colours come from the palette, but
              // the values are computed from the ensemble tracks rather than fetched.
              const flowLevel = flowLevelOfField(spec.key)
              const sample = spec.source === 'ensemble'
                ? (longitude: number, latitude: number) => {
                    if (!storm) return Number.NaN
                    const field = strikeProbabilityField(storm, ensembleSizeRef.current)
                    if (!field) return Number.NaN
                    const probability = field.probabilityAtLonLat(longitude, latitude)
                    // Nothing at or below the palette's own floor is a value; letting
                    // those cells stay zero would count them as finite and make an empty
                    // basin look like a field that had arrived.
                    return probability > 0 ? probability * 100 : Number.NaN
                  }
                : spec.source === 'steering'
                ? (longitude: number, latitude: number, offset: number) => {
                    const document = steeringRef.current
                    if (!document) return Number.NaN
                    const grid = steeringBandSpeed(
                      document,
                      forecastRef.current?.steeringFieldsAt(Math.round(offset / 6) * 6) ?? null,
                      Math.round(offset / 6) * 6,
                      steeringBandOfField(spec.key),
                      selectedStormRef.current,
                    )
                    if (!grid) return Number.NaN
                    const u = sampleGrid(grid, 'u', longitude, latitude)
                    const v = sampleGrid(grid, 'v', longitude, latitude)
                    if (Number.isNaN(u) || Number.isNaN(v)) return Number.NaN
                    return Math.sqrt(u * u + v * v) * 3.6
                  }
                : flowLevel !== null
                ? (() => {
                    // The world heatmap is only the fallback at a whole-world
                    // camera; the normal path is the viewport flow image. Cache
                    // the grid per hour so a fallback repaint does not decode it
                    // once per pixel.
                    let cachedHour = Number.NaN
                    let cachedGrid: FlowGrid | null = null
                    return (longitude: number, latitude: number, offset: number) => {
                      const hour = Math.round(offset / 6) * 6
                      if (hour !== cachedHour) {
                        cachedHour = hour
                        cachedGrid = forecastRef.current?.flowFieldsAt(flowLevel, hour) ?? null
                      }
                      if (!cachedGrid) return Number.NaN
                      return sampleFlowDivergence(cachedGrid, longitude, latitude)
                    }
                  })()
                : spec.field
                  ? (longitude: number, latitude: number, offset: number) =>
                      forecastRef.current?.sampleField(
                        spec.field as string, longitude, latitude, offset,
                      ) ?? Number.NaN
                  : (longitude: number, latitude: number, offset: number) => {
                      const wind = forecastRef.current?.sample(longitude, latitude, offset)
                      return wind ? Math.sqrt(wind.u * wind.u + wind.v * wind.v) * 3.6 : Number.NaN
                    }
            const grid = createFieldGrid(spec, sample, offsetHours, heatmapWidth, heatmapHeight)
            let finite = 0
            for (let index = 0; index < grid.length; index += 1) {
              if (Number.isFinite(grid[index])) finite += 1
            }
            // Nothing but a handful of cells is a field that has not arrived rather than one
            // that happens to be calm, and the threshold is deliberately low: an all-NaN grid
            // is the shape of a missing frame, and a real field over open ocean is still mostly
            // finite even when the wind is near zero everywhere.
            if (finite < 64) return null
            fieldGrids.set(key, grid)
            return grid
          }
        let lastStrength = -1
        let lastOffset = Number.NaN
        let lastPaintKey = ''
        /**
         * The viewport flow image and the values it was built from.
         *
         * The image is regenerated when the camera or the hour changes, not on
         * every opacity or palette change: recolouring the same values is much
         * cheaper than resampling a million points.
         */
        let flowValues: Float32Array | null = null
        let flowValuesKey = ''
        /** Per published endpoint, the divergence values already sampled for this camera. */
        const flowEndpointValues = new Map<string, Float32Array>()
        const flowEndpointOrder: string[] = []
        let flowBlendedValues: Float32Array | null = null
        let flowImage: ImageData | null = null
        let flowImageWidth = 0
        let flowImageHeight = 0
        let lastFlowStrength = -1
        let lastFlowBaseKey = ''
        // True while the viewport image does not match the current camera. The
        // render loop runs on every frame, but resampling the field at that rate
        // is what made dragging feel heavy; only a settled camera clears this.
        let flowCameraDirty = true
        let flowActive = false

        const paintFlowHeatmap = (
          level: number,
          spec: FieldPalette,
          offset: number,
          strength: number,
          runKey: string,
        ): boolean => {
          const source = map.getSource(FLOW_HEATMAP_SOURCE_ID) as ImageSource | undefined
          if (!source || !map.getLayer(FLOW_HEATMAP_LAYER_ID)) return false
          if (observationModeRef.current) {
            if (lastFlowStrength !== 0) {
              map.setPaintProperty(FLOW_HEATMAP_LAYER_ID, 'raster-opacity', 0)
              lastFlowStrength = 0
            }
            return true
          }

          // Everything below the camera-dependent work has a cheap key. During
          // a drag the render loop calls this many times a second, and the
          // camera has not settled, so leaving the previous image in place is
          // both correct and what keeps the gesture smooth.
          //
          // The flow is the one field that does not snap to a published frame:
          // it draws the two surrounding six-hourly winds blended at the
          // timeline's clock. The availability flags are part of the key so a
          // second frame arriving after the first still triggers a repaint.
          const flowTime = flowOffsetForTimeline(offset)
          const offsets = forecastRef.current?.flow?.leadTimes?.map((step) => step.offsetHours) ?? []
          const pair = flowTimePair(offsets, flowTime)
          if (!pair) return true
          const lowerGrid = forecastRef.current?.flowFieldsAt(level, pair.lower) ?? null
          const upperGrid = pair.upper === pair.lower
            ? lowerGrid
            : forecastRef.current?.flowFieldsAt(level, pair.upper) ?? null
          // A file that is still in flight leaves the previous image up rather than
          // flashing the basemap. The flow loader bumps `flowEpoch`, which calls this
          // again when the bytes arrive.
          if (!lowerGrid && !upperGrid) return true
          const frameKey =
            `${level}|${flowTime}|${lowerGrid ? 'L' : '-'}${upperGrid ? 'U' : '-'}|${runKey}`
          const baseKey = `${frameKey}|${lutKey(spec)}`
          if (!flowCameraDirty && baseKey === lastFlowBaseKey && flowActive) {
            if (strength !== lastFlowStrength) {
              map.setPaintProperty(FLOW_HEATMAP_LAYER_ID, 'raster-opacity', strength)
              lastFlowStrength = strength
            }
            return true
          }

          const bounds = map.getBounds()
          const west = bounds.getWest()
          let east = bounds.getEast()
          // A camera that has wrapped past the seam reports an east edge smaller
          // than its west; the image coordinates are allowed to run past 180.
          if (east < west) east += 360
          const north = Math.min(
            HEATMAP_LATITUDE_LIMIT,
            Math.max(-HEATMAP_LATITUDE_LIMIT, bounds.getNorth()),
          )
          const south = Math.min(
            HEATMAP_LATITUDE_LIMIT,
            Math.max(-HEATMAP_LATITUDE_LIMIT, bounds.getSouth()),
          )
          // A whole-world view is the one case the viewport texture cannot cover
          // without spending more pixels than it saves; the world layer already
          // exists for that camera.
          if (!(east > west) || east - west > 180 || !(north > south)) return false

          // Sample a little beyond the viewport. The image is anchored to its
          // geographic corners, so during a drag the old image travels with the
          // map; the margin is what keeps the shading present until the camera
          // settles and a fresh frame replaces it.
          const topWorldY = latitudeToWorldY(north)
          const bottomWorldY = latitudeToWorldY(south)
          const padWorldY = (bottomWorldY - topWorldY) * 0.2
          const imageTopWorldY = Math.max(0, topWorldY - padWorldY)
          const imageBottomWorldY = Math.min(1, bottomWorldY + padWorldY)
          const imageNorth = worldYToLatitude(imageTopWorldY)
          const imageSouth = worldYToLatitude(imageBottomWorldY)
          const padLongitude = Math.min(
            (east - west) * 0.2,
            Math.max(0, 180 - (east - west)) / 2,
          )
          const imageWest = west - padLongitude
          const imageEast = east + padLongitude

          const canvas = map.getCanvas()
          // Match physical pixels on a high-density screen, but not past the
          // point where the cap below starts throwing resolution away again.
          const density = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
          const widthScale = (imageEast - imageWest) / (east - west)
          const heightScale =
            (imageBottomWorldY - imageTopWorldY) / (bottomWorldY - topWorldY)
          let width = Math.max(64, Math.round(canvas.clientWidth * density * widthScale))
          let height = Math.max(64, Math.round(canvas.clientHeight * density * heightScale))
          const scale = Math.min(
            1,
            Math.sqrt(FLOW_VIEWPORT_MAX_PIXELS / Math.max(1, width * height)),
          )
          if (scale < 1) {
            width = Math.max(64, Math.round(width * scale))
            height = Math.max(64, Math.round(height * scale))
          }

          const imageBounds = {
            west: imageWest,
            east: imageEast,
            north: imageNorth,
            south: imageSouth,
          }
          const endpointKey = (step: number): string =>
            `${level}|${step}|${runKey}|${imageWest.toFixed(4)}|${imageEast.toFixed(4)}|${imageSouth.toFixed(4)}|${imageNorth.toFixed(4)}|${width}x${height}`
          const endpointValues = (
            grid: FlowGrid | null,
            step: number,
          ): Float32Array | null => {
            if (!grid) return null
            const key = endpointKey(step)
            const cached = flowEndpointValues.get(key)
            if (cached) return cached
            const values = viewportDivergence(grid, imageBounds, width, height)
            flowEndpointValues.set(key, values)
            flowEndpointOrder.push(key)
            // Both ends of the current pair, plus the two most recent neighbours, is
            // what a reader crossing a step boundary asks for. Anything older is a
            // duplicate of ground that has already left the camera.
            while (flowEndpointOrder.length > 4) {
              const oldest = flowEndpointOrder.shift()
              if (oldest !== undefined) flowEndpointValues.delete(oldest)
            }
            return values
          }
          const lowerValues = endpointValues(lowerGrid, pair.lower)
          const upperValues = pair.upper === pair.lower
            ? lowerValues
            : endpointValues(upperGrid, pair.upper)
          if (!lowerValues && !upperValues) return true

          const key = `${frameKey}|${imageWest.toFixed(4)}|${imageEast.toFixed(4)}|${imageSouth.toFixed(4)}|${imageNorth.toFixed(4)}|${width}x${height}`
          if (key !== flowValuesKey) {
            if (lowerValues && upperValues && pair.alpha > 0 && pair.alpha < 1) {
              if (!flowBlendedValues || flowBlendedValues.length !== lowerValues.length) {
                flowBlendedValues = new Float32Array(lowerValues.length)
              }
              for (let index = 0; index < flowBlendedValues.length; index += 1) {
                const lowerValue = lowerValues[index]
                const upperValue = upperValues[index]
                flowBlendedValues[index] =
                  Number.isFinite(lowerValue) && Number.isFinite(upperValue)
                    ? lowerValue + (upperValue - lowerValue) * pair.alpha
                    : Number.isFinite(lowerValue) ? lowerValue : upperValue
              }
              flowValues = flowBlendedValues
            } else {
              flowValues = lowerValues ?? upperValues
            }
            flowValuesKey = key
            flowImage = null
          }
          if (!flowValues) return true
          if (!flowImage || flowImageWidth !== width || flowImageHeight !== height) {
            flowImage = new ImageData(width, height)
            flowImageWidth = width
            flowImageHeight = height
          }

          const pixels = flowImage.data
          for (let index = 0; index < flowValues.length; index += 1) {
            const value = flowValues[index]
            const pixel = index * 4
            if (!Number.isFinite(value)) {
              pixels[pixel] = 0
              pixels[pixel + 1] = 0
              pixels[pixel + 2] = 0
              pixels[pixel + 3] = 0
              continue
            }
            const [red, green, blue] = fieldColor(spec, value)
            const alpha = fieldAlpha(spec, value)
            // ImageData is unpremultiplied, and that is the form the image
            // source expects. Premultiplying it here was tried to hide an
            // earlier raster staircase, but the viewport-resolution sampling is
            // what actually fixed that; the premultiply only darkened low-alpha
            // pixels, which read as a shadow around every patch on pale land.
            pixels[pixel] = red
            pixels[pixel + 1] = green
            pixels[pixel + 2] = blue
            pixels[pixel + 3] = alpha
          }
          source.updateImage({
            image: flowImage,
            coordinates: [
              [imageWest, imageNorth],
              [imageEast, imageNorth],
              [imageEast, imageSouth],
              [imageWest, imageSouth],
            ],
          })
          if (strength !== lastFlowStrength) {
            map.setPaintProperty(FLOW_HEATMAP_LAYER_ID, 'raster-opacity', strength)
            lastFlowStrength = strength
          }
          if (!flowActive && map.getLayer(HEATMAP_LAYER_ID)) {
            map.setLayoutProperty(HEATMAP_LAYER_ID, 'visibility', 'none')
          }
          flowActive = true
          lastFlowBaseKey = baseKey
          flowCameraDirty = false
          return true
        }
        // The storm the ensemble probability grid was last built for. Switching storms
        // changes the field without changing the palette or the hour, so it needs its own
        // reason to repaint.
        let cachedEnsembleStorm: unknown = null
        // The storm-relative wind alignment is a property of the selected storm. Switching
        // storms must repaint even when the hour and palette are unchanged.
        let cachedAlignmentStorm: unknown = null
        updateHeatmap = () => {
          // Looked up per call rather than captured once. The source is created by
          // installOverlays and destroyed by every setStyle, so a captured reference
          // would be stale after the first basemap change and the field would stop
          // updating without any error to show for it.
          const heatmapSource = map.getSource(HEATMAP_SOURCE_ID) as ImageSource | undefined
          if (!heatmapSource || !map.getLayer(HEATMAP_LAYER_ID)) return
          // The shading is the field the lines are drawn from. A steering layer is streamlines of
          // the wind, so the shading behind them is that wind's speed and a colour means a speed.
          const spec = withWindColorScale(
            steeringBandOfField(fieldKeyRef.current) !== null
              ? steeringPalette(fieldKeyRef.current)
              : fieldPaletteWithMask(
                fieldKeyRef.current,
                maskRef.current.below,
                maskRef.current.band,
              ),
            colorScaleRef.current,
          )
          let rebuilt = false
          const runKey = `${forecastRef.current?.runTime ?? ''}|${forecastRef.current?.updatedAt ?? ''}|${forecastRef.current?.fieldModelId ?? ''}|${forecastRef.current?.fieldRunTime ?? ''}`
          if (runKey !== cachedForecastRunKey) {
            cachedForecastRunKey = runKey
            fieldGrids.clear()
            rebuilt = true
          }
          // Includes the mask and the colour scale, so moving the threshold, changing
          // the fade width, or picking a different ramp all repaint. The value grids
          // are untouched by any of those, so the repaint is a recolour and not a
          // resample.
          const paintKey = lutKey(spec)
          if (paintKey !== lastPaintKey) {
            lastPaintKey = paintKey
            rebuilt = true
          }
          if (ensembleStormRef.current !== cachedEnsembleStorm) {
            cachedEnsembleStorm = ensembleStormRef.current
            rebuilt = true
          }
          if (selectedStormRef.current !== cachedAlignmentStorm) {
            cachedAlignmentStorm = selectedStormRef.current
            rebuilt = true
          }
          // A new style starts with its own layer at opacity 0, so the remembered
          // value is dropped with the rest of the style state.
          const offset = offsetRef.current
          const strength =
            readyRef.current && !observationModeRef.current ? heatmapOpacityRef.current : 0
          const flowLevel = flowLevelOfField(fieldKeyRef.current)
          if (flowLevel !== null && paintFlowHeatmap(flowLevel, spec, offset, strength, runKey)) {
            return
          }
          // Not a flow layer, or a camera the viewport image cannot cover: hand
          // the shading back to the world layer.
          if (flowActive || lastFlowStrength !== 0) {
            if (map.getLayer(FLOW_HEATMAP_LAYER_ID)) {
              map.setPaintProperty(FLOW_HEATMAP_LAYER_ID, 'raster-opacity', 0)
            }
            lastFlowStrength = 0
            if (map.getLayer(HEATMAP_LAYER_ID)) {
              map.setLayoutProperty(HEATMAP_LAYER_ID, 'visibility', 'visible')
            }
            flowActive = false
          }
          if (strength !== lastStrength) {
            map.setPaintProperty(HEATMAP_LAYER_ID, 'raster-opacity', strength)
            lastStrength = strength
          }
          // Observed mode has no model field to paint. Stop before sampling the
          // forecast grid, so changing the satellite frame never costs a heatmap
          // rebuild and no stale model colours can appear under the image.
          if (observationModeRef.current) return
          // The timeline only moves every 50ms, so most animation frames have
          // nothing to redraw. Re-uploading an unchanged texture 60 times a
          // second would cost far more than the blend itself. The probability does
          // not depend on the hour at all, so it only repaints when something other
          // than the playhead changes.
          if (!rebuilt && (spec.source === 'ensemble' || offset === lastOffset)) return
          lastOffset = offset
          // The band the playhead is in, not the playhead itself. Playback moves
          // continuously and spends most of its time between two frames, where no single
          // file applies, so requiring an exact match would leave the map blank for all
          // but the instant the playhead landed on a step.
          const band = nearestFrameOffset(offset, forecastRef.current?.frames ?? [])
          // Both grids are taken at the band rather than at the two frames bracketing the
          // playhead, so a continuous playhead paints a real frame instead of a blend of
          // two that may not both be resident. The wind particles still interpolate on the
          // exact offset, which is where a continuous reading belongs.
          const { lower, upper } = bracketFrames(forecastRef.current?.frames ?? [], offset)
          // Whether the positions about to be painted are actually readable. The playhead
          // moves before its frame does, so this is the normal state for a moment after a
          // scrub rather than an exception.
          //
          // Only the positions being painted are required. Demanding the whole field would
          // mean the map showed nothing until all 25 had arrived, which is the opposite of
          // fetching one at a time.
          const resident = (candidate: number): boolean => {
            if (!forecastRef.current) return false
            return spec.field
              ? forecastRef.current.hasFieldAt(spec.field, candidate)
              : forecastRef.current.hasFieldAt(WIND_U_FIELD, candidate) &&
                forecastRef.current.hasFieldAt(WIND_V_FIELD, candidate)
          }
          if (!resident(band) || !resident(spec.field ? band : upper)) {
            // The offset is invalidated too, because an unchanged offset is not
            // repainted: without this the blank would be permanent rather than a
            // moment's wait, which is what a timeline click produced.
            lastOffset = Number.NaN
            return
          }
const span = upper - lower
            const mix = span === 0 ? 0 : (offset - lower) / span
            // Both grids are resolved before either is blended, and an end that is not there is
            // dropped rather than allowed to poison the blend.
            //
            // This is the same reasoning `blendSampled` uses one layer down: a grid sampled from
            // frames nobody fetched is all NaN, and `a + (b - a) * mix` is NaN for any mix at all
            // -- including mix 1, where the absent end contributes nothing and the reader still
            // loses the whole field. And it is not a rare shape: `bracketFrames` hands back the
            // pair *ending* at the playhead, so at a published step the lower end is the step
            // before it, which the prefetcher has no reason to have fetched.
            //
            // So a missing end is replaced by the other one, which makes the blend that end
            // alone. Two missing ends is the genuine wait, and the previous hour stays up.
            const lowerGrid = fieldGrid(spec, spec.field ? band : lower)
            const upperGrid = fieldGrid(spec, spec.field ? band : upper)
            if (lowerGrid === null && upperGrid === null) {
              lastOffset = Number.NaN
              return
            }
            const alignment =
              windAlignmentOn && spec.key === 'wind' && lowerGrid !== null && upperGrid !== null
                ? windAlignmentForOffset(
                    selectedStormRef.current,
                    offset,
                    forecastRef.current?.frames ?? [],
                  )
                : null
            blendFieldGrids(
              lowerGrid ?? (upperGrid as Float32Array),
              upperGrid ?? (lowerGrid as Float32Array),
              mix,
              heatmapWidth,
              heatmapHeight,
              pixelBuffer,
              spec,
              alignment ? { alignment } : null,
            )
          heatmapImage.data.set(pixelBuffer)
          heatmapSource.updateImage({ image: heatmapImage })
        }
        updateHeatmapRef.current = updateHeatmap

        /**
         * Adds every layer this app draws on top of the basemap.
         *
         * MapLibre's setStyle replaces the style outright, so this has to be callable
         * again for each new style rather than only once at startup: without it, the
         * first basemap switch silently left the map with no field, no ridge boundary and
         * no tracks on it. It is written to be idempotent, because it is called from
         * style.load as well as directly.
         */
        const installOverlays = () => {
          if (disposed) return
          const option = resolveBasemap(basemapRef.current)
          // The style's own graticule, removed before anything is drawn over it.
          // setStyle brings the layers back, so this has to run on every load and not
          // once at startup.
          for (const layerId of option.hiddenLayerIds ?? []) {
            if (map.getLayer(layerId)) map.removeLayer(layerId)
          }
          const heatmapCoordinates: [[number, number], [number, number], [number, number], [number, number]] = [
            [-180, HEATMAP_LATITUDE_LIMIT],
            [180, HEATMAP_LATITUDE_LIMIT],
            [180, -HEATMAP_LATITUDE_LIMIT],
            [-180, -HEATMAP_LATITUDE_LIMIT],
          ]
          // A single raster layer that is rebuilt every frame from the two
          // bracketing forecast frames. Cross-fading two pre-rendered images was
          // the source of the one-frame flashes at every 6h boundary: handing the
          // images over between layers depends on texture uploads and opacity
          // writes landing in the same composited frame, and whenever they did not
          // the incoming frame was briefly drawn at the outgoing frame's opacity.
          // Blending the wind speeds and colourising once removes the handoff
          // entirely, and costs about 1ms for a full 512x256 repaint.
          map.addSource(HEATMAP_SOURCE_ID, { type: 'image', coordinates: heatmapCoordinates })
          map.addLayer({
            id: HEATMAP_LAYER_ID,
            type: 'raster',
            source: HEATMAP_SOURCE_ID,
            paint: {
              'raster-opacity': 0,
              'raster-fade-duration': 0,
              'raster-resampling': 'linear',
            },
          })
          // The flow layers replace the world texture with their own viewport
          // image. It is created here, immediately above the world field, so the
          // contours, tracks and labels added below stay above both.
          map.addSource(FLOW_HEATMAP_SOURCE_ID, {
            type: 'image',
            coordinates: heatmapCoordinates,
          })
          map.addLayer({
            id: FLOW_HEATMAP_LAYER_ID,
            type: 'raster',
            source: FLOW_HEATMAP_SOURCE_ID,
            paint: {
              'raster-opacity': 0,
              'raster-fade-duration': 0,
              'raster-resampling': 'linear',
            },
          })
          flowActive = false
          lastFlowStrength = -1
          lastFlowBaseKey = ''
          flowCameraDirty = true
          flowValuesKey = ''
          flowImage = null
          if (option.waterLayerId && map.getLayer(option.waterLayerId)) {
            map.setPaintProperty(option.waterLayerId, 'fill-color', option.waterColor)
          }
          // The base style ships its label layers: settlements, country and state
          // names, road numbers and shields, water names, POIs and transit. All of
          // them are hidden here, before any layer of ours is added, so the map
          // shows only the city names drawn by CityLabels. Enumerated rather than
          // listed, because which labels a provider ships is theirs to change.
          let firstSymbolLayer: string | null = null
          // The contour labels use the basemap's own glyph stack. A style with no symbol
          // layers at all has no glyphs to borrow, so the fallback is only a name; the
          // lines still draw and only the labels are absent.
          let labelFont: string[] = ['Open Sans Regular']
          for (const layer of map.getStyle().layers ?? []) {
            if (layer.type !== 'symbol' || !map.getLayer(layer.id)) continue
            const font = layer.layout?.['text-font']
            if (Array.isArray(font) && font.length > 0) labelFont = font as string[]
            map.setLayoutProperty(layer.id, 'visibility', 'none')
            if (firstSymbolLayer === null) firstSymbolLayer = layer.id
          }

          // The sea veil, on the styles that ask for one.
          //
          // Inserted below the first symbol layer, which is a rule rather than a name:
          // the symbols are all hidden anyway, and that puts the veil above every layer
          // that actually draws — the depth bands, the contour lines and the bathymetry
          // hillshade. Above the hillshade matters most, because it paints white at up
          // to 0.6 alpha and would otherwise wash most of the darkening straight back
          // out. Naming a layer id here instead would be a line that breaks the day
          // MapTiler renames something.
          const veil = option.seaVeil
          const veilSource = option.coastline
          if (veil && veilSource && map.getSource(veilSource.source)) {
            map.addLayer(
              {
                id: SEA_VEIL_LAYER_ID,
                type: 'fill',
                source: veilSource.source,
                'source-layer': veilSource.sourceLayer,
                paint: {
                  'fill-color': veil.color,
                  'fill-opacity': veilRef.current * veil.maxOpacity,
                },
              },
              // A style with no symbol layer at all would have nothing to sit under, so
              // it goes on top instead of being skipped.
              firstSymbolLayer ?? undefined,
            )
          }
          // The observed image, when the reader is in satellite mode. It is added
          // before the field, contours and tracks so those layers stay above it;
          // in observed mode they are hidden, leaving the image, the coastline and
          // the observed track. A style rebuild creates a new map and therefore a
          // new source, so this runs on every load.
          if (satelliteRef.current) addSatelliteLayer(map, satelliteRef.current)
          if (radarRef.current) addRadarLayer(map, radarRef.current)
          // The height contours are native MapLibre layers: the GPU projects them on every
          // pan and zoom, so dragging the map does not re-project a thousand paths in the
          // main thread. They sit above the shaded field and the sea veil, below the wind
          // particle canvas and the storm track.
          map.addSource(HEIGHT_CONTOUR_SOURCE_ID, {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          })
          map.addLayer({
            id: HEIGHT_CONTOUR_LAYER_ID,
            type: 'line',
            source: HEIGHT_CONTOUR_SOURCE_ID,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#000000',
              'line-width': ['case', ['get', 'ridge'], 2, 1] as never,
              // The labels below carry a little more weight than their lines.
              'line-opacity': CONTOUR_OPACITY,
            },
          })
          map.addLayer({
            id: HEIGHT_CONTOUR_LABEL_LAYER_ID,
            type: 'symbol',
            source: HEIGHT_CONTOUR_SOURCE_ID,
            layout: {
              'text-field': ['to-string', ['get', 'level']] as never,
              'text-size': 11,
              'text-font': labelFont,
              'symbol-placement': 'line',
              'symbol-spacing': 240,
              'text-keep-upright': true,
              'text-allow-overlap': false,
              'text-padding': 4,
              // Lift the label just clear of its own line. Line-placed labels are rotated
              // with the line; the offset is applied after that rotation in screen space.
              'text-offset': [0, -0.9] as never,
            },
            paint: {
              'text-color': '#0b0d10',
              'text-opacity': CONTOUR_LABEL_OPACITY,
              // A light, translucent halo is enough to hold the number over the teal and
              // red field; it is not the opaque box that made the old labels read as a
              // second set of marks.
              'text-halo-width': 1.2,
              'text-halo-blur': 0.35,
              'text-halo-color': 'rgba(255, 255, 255, 0.62)',
            },
          })
          // H/L centres for mean sea level pressure. The marker is a symbol on its own
          // source, so switching to another field empties it without disturbing the
          // isobars. A light halo is kept here: H and L are annotations on top of the
          // pressure colours, not contour labels, and they must survive the darker highs.
          map.addSource(PRESSURE_CENTRE_SOURCE_ID, {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          })
          map.addLayer({
            id: PRESSURE_CENTRE_LAYER_ID,
            type: 'symbol',
            source: PRESSURE_CENTRE_SOURCE_ID,
            layout: {
              'text-field': ['concat', ['get', 'kind'], ' ', ['to-string', ['get', 'pressure']]] as never,
              'text-size': 13,
              'text-font': labelFont,
              'text-allow-overlap': true,
              'text-ignore-placement': false,
            },
            paint: {
              'text-color': '#0b0d10',
              'text-halo-color': 'rgba(255, 255, 255, 0.92)',
              'text-halo-width': 1.2,
            },
          })
            // The steering flow is deliberately not a MapLibre layer. A line layer here draws
            // a curve symmetric about its own seed, so it carries no direction at all, and its
            // dash property cross-fades between two textures rather than marching, so however
            // it is configured it cannot say which way the wind is going. The lines are drawn
            // in the particle overlay instead, where the dash offset is a uniform that can be
            // advanced every frame -- see SteeringLines.
          map.addSource(RIDGE_SOURCE_ID, {
            type: 'geojson',
            data: ridgeGeoJson(
              ridgesRef.current,
              offsetRef.current,
              levelOfField(fieldKeyRef.current),
            ),
          })
          map.addLayer({
            id: RIDGE_LAYER_ID,
            type: 'line',
            source: RIDGE_SOURCE_ID,
            layout: { 'line-cap': 'round' },
            paint: {
              'line-color': cssColor(RIDGE_AXIS_TINT),
              'line-width': 2,
              'line-opacity': ridgeOpacityExpression(
                maskRef.current.below,
                maskRef.current.band,
              ) as never,
              'line-dasharray': [RIDGE_DOT_LENGTH, RIDGE_DOT_GAP],
            },
          })
          // The trough axis is a white dashed line with a dark under-stroke. The dark
          // halo is what keeps it visible over the pale neutral band; the white keeps it
          // visible over the teal trough and the red ridge. The ridge line stays orange
          // dotted, so the two annotations cannot be confused.
          map.addSource(TROUGH_SOURCE_ID, {
            type: 'geojson',
            data: troughGeoJson(
              troughsRef.current,
              offsetRef.current,
              levelOfField(fieldKeyRef.current),
            ),
          })
          map.addLayer({
            id: TROUGH_HALO_LAYER_ID,
            type: 'line',
            source: TROUGH_SOURCE_ID,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': 'rgba(11, 13, 16, 0.55)',
              'line-width': 3.2,
            },
          })
          map.addLayer({
            id: TROUGH_LAYER_ID,
            type: 'line',
            source: TROUGH_SOURCE_ID,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#ffffff',
              'line-width': 1.6,
              'line-opacity': 0.95,
              'line-dasharray': TROUGH_DASH as never,
            },
          })
          // A field drawn opaquely erases the basemap's coastline along with its land
          // and water colours, so the outline is restated above the field. It goes after
          // the ridge boundary rather than before it because addLayer's beforeId has to name
          // a layer that already exists; ordering it the other way round makes MapLibre
          // reject the call outright.
          //
          // Skipped when the chosen style has no layer to take it from. The source and
          // layer names are the provider's to choose and differ between them, so a
          // basemap that does not publish the polygons cannot supply the outline. The
          // field is still drawn; only the outline above it is missing.
          const coast = option.coastline
          if (coast && map.getSource(coast.source)) {
            // The coast is a polygon source, so a line layer draws its rings. A 1px
            // outline was lost over the opaque teal/red field; the shadow line gives the
            // white one an edge on pale neutral bands and the extra pixel makes it survive
            // the saturated colours.
            map.addLayer(
              {
                id: COASTLINE_SHADOW_LAYER_ID,
                type: 'line',
                source: coast.source,
                'source-layer': coast.sourceLayer,
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                  'line-color': COASTLINE_SHADOW_COLOR,
                  'line-width': 3,
                  'line-blur': 0.35,
                  'line-opacity': 0.65,
                },
              },
              RIDGE_LAYER_ID,
            )
            map.addLayer(
              {
                id: COASTLINE_LAYER_ID,
                type: 'line',
                source: coast.source,
                'source-layer': coast.sourceLayer,
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                  'line-color': COASTLINE_COLOR,
                  'line-width': 1.5,
                  'line-opacity': 0.85,
                },
              },
              RIDGE_LAYER_ID,
            )
          }
          map.addSource(MEMBER_TRACKS_SOURCE_ID, {
            type: 'geojson',
            data: ensembleMemberGeoJson(ensembleStormRef.current),
          })
          map.addLayer({
            id: MEMBER_TRACKS_LAYER_ID,
            type: 'line',
            source: MEMBER_TRACKS_SOURCE_ID,
            layout: {
              'line-cap': 'round',
              'line-join': 'round',
              visibility:
                showMemberTracksRef.current && ensembleStormRef.current ? 'visible' : 'none',
            },
            paint: {
              'line-color': '#f8fafc',
              'line-width': 0.8,
              'line-opacity': 0.35,
            },
          })
          map.addSource(MODEL_SPREAD_SOURCE_ID, {
            type: 'geojson',
            data: modelSpreadGeoJson(modelSpreadsRef.current),
          })
          map.addLayer({
            id: MODEL_SPREAD_LAYER_ID,
            type: 'line',
            source: MODEL_SPREAD_SOURCE_ID,
            layout: {
              'line-cap': 'round',
              'line-join': 'round',
              visibility:
                showModelSpreadsRef.current && modelSpreadsRef.current.length > 0
                  ? 'visible'
                  : 'none',
            },
            paint: {
              'line-color': ['get', 'color'],
              'line-width': 0.7,
              'line-opacity': 0.3,
            },
          })
          map.addSource(MODEL_TRACKS_SOURCE_ID, {
            type: 'geojson',
            data: modelTrackGeoJson(modelTracksRef.current),
          })
          map.addLayer({
            id: MODEL_TRACKS_LAYER_ID,
            type: 'line',
            source: MODEL_TRACKS_SOURCE_ID,
            layout: {
              'line-cap': 'round',
              'line-join': 'round',
              visibility:
                showModelTracksRef.current && modelTracksRef.current.length > 0
                  ? 'visible'
                  : 'none',
            },
            paint: {
              'line-color': ['get', 'color'],
              'line-width': 2.2,
              'line-opacity': 0.9,
              'line-dasharray': [2.5, 1.6],
            },
          })
          map.addSource(STORM_SOURCE_ID, {
            type: 'geojson',
            data: stormGeoJson(selectedStormRef.current, offsetRef.current, {
              observedOnly: observedTrackOnlyRef.current,
              forecastUntil: forecastTrackUntilRef.current,
            }),
          })
          map.addLayer({
            id: 'storm-observed-glow',
            type: 'line',
            source: STORM_SOURCE_ID,
            filter: ['==', ['get', 'kind'], 'observed-track'],
            paint: {
              'line-color': '#f8fafc',
              'line-width': 6,
              'line-opacity': 0,
              'line-blur': 2.5,
            },
          })
          map.addLayer({
            id: 'storm-observed-line',
            type: 'line',
            source: STORM_SOURCE_ID,
            filter: ['==', ['get', 'kind'], 'observed-track'],
            paint: {
              'line-color': '#0b1220',
              'line-width': 2.2,
              'line-opacity': 0,
            },
          })
          map.addLayer({
            id: 'storm-track-glow',
            type: 'line',
            source: STORM_SOURCE_ID,
            filter: ['==', ['get', 'kind'], 'forecast-track'],
            paint: {
              'line-color': '#0b1220',
              'line-width': 5,
              'line-opacity': 0,
              'line-blur': 3,
            },
          })
          map.addLayer({
            id: 'storm-track-line',
            type: 'line',
            source: STORM_SOURCE_ID,
            filter: ['==', ['get', 'kind'], 'forecast-track'],
            paint: {
              'line-color': '#f8fafc',
              'line-width': 1.8,
              'line-opacity': 0,
              'line-dasharray': [1, 1.5],
            },
          })
          map.addLayer({
            id: 'storm-observed-points',
            type: 'circle',
            source: STORM_SOURCE_ID,
            filter: ['==', ['get', 'kind'], 'observed-point'],
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 2.2, 6, 3.2, 10, 4.6],
              'circle-color': '#0b1220',
              'circle-stroke-color': '#f8fafc',
              'circle-stroke-width': 1.4,
              'circle-opacity': 0.98,
            },
          })
          map.addLayer({
            id: 'storm-satellite-points',
            type: 'circle',
            source: STORM_SOURCE_ID,
            filter: ['==', ['get', 'kind'], 'satellite-point'],
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 2.8, 6, 4.0, 10, 5.6],
              'circle-color': '#67e8f9',
              'circle-stroke-color': '#0b1220',
              'circle-stroke-width': 1.6,
              'circle-opacity': 0.98,
            },
          })
          map.addLayer({
            id: 'storm-forecast-points',
            type: 'circle',
            source: STORM_SOURCE_ID,
            filter: ['==', ['get', 'kind'], 'forecast-point'],
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 1.8, 6, 2.6, 10, 3.8],
              'circle-color': '#f8fafc',
              'circle-stroke-color': '#0b1220',
              'circle-stroke-width': 1.2,
              'circle-opacity': 0.98,
            },
          })

          // A style rebuild creates the layers visible by default; put them back in step
          // with the panel before the first frame is painted. The forecast track is
          // deliberately kept over the satellite image too: it gives the observed cloud
          // field the model's motion context instead of leaving the reader with a still.
          const observation = observationModeRef.current
          for (const id of OBSERVED_STORM_LAYER_IDS) {
            map.setLayoutProperty(
              id,
              'visibility',
              showStormTrackRef.current ? 'visible' : 'none',
            )
          }
          for (const id of FORECAST_STORM_LAYER_IDS) {
            map.setLayoutProperty(
              id,
              'visibility',
              showStormTrackRef.current && !observedTrackOnlyRef.current ? 'visible' : 'none',
            )
          }
          for (const id of [
            HEIGHT_CONTOUR_LAYER_ID,
            HEIGHT_CONTOUR_LABEL_LAYER_ID,
            PRESSURE_CENTRE_LAYER_ID,
            RIDGE_LAYER_ID,
            TROUGH_HALO_LAYER_ID,
            TROUGH_LAYER_ID,
          ]) {
            if (map.getLayer(id)) {
              map.setLayoutProperty(id, 'visibility', observation ? 'none' : 'visible')
            }
          }
          // The overlays are back, so the field has to be painted into them: the
          // frame that was cached belongs to the source that was just destroyed.
          lastPaintKey = ''
          lastOffset = Number.NaN
          // And the new raster layer is created transparent, with its opacity written
          // only when it differs from the one last applied. Carrying the old value
          // over would mean it no longer differs, so nothing would write it, and the
          // field would stay invisible on every basemap after the first.
          lastStrength = -1
          updateHeatmap()
        }
        map.on('style.load', installOverlays)
        // Density follows zoom, but only when the layer is drawn as streamlines: the contours are
        // deliberately the same field at every zoom, and must not be rebuilt because the reader
        // zoomed. Held outside `installOverlays` so it survives a style change.
        map.on('zoomend', () => {
          const level = map.getZoom()
          const rounded = Math.round(level)
          setFlowZoom((current) => (current === rounded ? current : rounded))
          zoomRef.current?.(Math.round(level * 10) / 10)
        })
        // The flow shading is a viewport image, so a pan or a zoom invalidates
        // it. Rebuilt once the camera settles rather than on every frame: a
        // million-point resample per animation frame would make dragging the
        // map feel like the layer is fighting the gesture.
        map.on('moveend', () => {
          if (flowLevelOfField(fieldKeyRef.current) !== null) {
            flowCameraDirty = true
            setFlowCameraEpoch((epoch) => epoch + 1)
            updateHeatmapRef.current?.()
          } else if (steeringBandOfField(fieldKeyRef.current) !== null) {
            setFlowCameraEpoch((epoch) => epoch + 1)
          }
        })
        installOverlays()
        // The overlays exist only from here on, so any effect that fills one of their
        // sources has to be told they are there. Without it the steering flow's redraw
        // could run before the source existed and never run again: nothing in its
        // dependencies would have changed, because what changed was the style underneath.
        setOverlayEpoch((epoch) => epoch + 1)
        // The exact fit, once the container is measured. The constructor's zoom is
        // only an approximation, because the right zoom depends on viewport size and
        // a narrow phone shows a noticeably wider area at the same zoom.
        // No padding. The rectangle is already aspect-matched to the window, so any
        // padding would push the specified latitudes off the top and bottom edges and
        // the corners the view is defined by would no longer be the screen corners.
        const initialContainer = map.getContainer()
        const fitInitialView = (duration = 0) =>
          map.fitBounds(
            initialBoundsFor(initialContainer.clientWidth, initialContainer.clientHeight),
            { padding: 0, duration },
          )
        fitInitialView()
        initialViewReadyRef.current = true
        // The container is not its final size yet when the style loads: the timeline
        // and the cards under it have not been laid out, so the first fit solves for
        // a shorter box and the map settles a little wider than it was asked to be.
        // Re-fit on that first resize, but only while the camera is still exactly
        // where the fit put it, so this can never yank the view back after the
        // reader has started looking around.
        const fittedCentre = map.getCenter()
        const fittedZoom = map.getZoom()
        let refitPending = true
        const handleResize = () => {
          updateViewport()
          // A viewport flow image is sized to the container, so a resize changes
          // both the image and the bounds it covers.
          if (flowLevelOfField(fieldKeyRef.current) !== null) {
            flowCameraDirty = true
            setFlowCameraEpoch((epoch) => epoch + 1)
            updateHeatmapRef.current?.()
          } else if (steeringBandOfField(fieldKeyRef.current) !== null) {
            setFlowCameraEpoch((epoch) => epoch + 1)
          }
          if (!refitPending) return
          // A requested storm focus owns the camera from here on. This runs before the
          // flight has moved anything, so the spot check below would still pass and the
          // fit would cancel a flight the app asked for.
          if (focusTargetRef.current) {
            refitPending = false
            return
          }
          const centre = map.getCenter()
          const sameSpot =
            Math.abs(centre.lng - fittedCentre.lng) < 1e-6 &&
            Math.abs(centre.lat - fittedCentre.lat) < 1e-6 &&
            Math.abs(map.getZoom() - fittedZoom) < 1e-6
          if (!sameSpot) {
            refitPending = false
            return
          }
          refitPending = false
          fitInitialView()
        }
        // A storm focus that arrived before the fit: the effect above already flew it,
        // and this fit has just snapped the camera straight back to the basin. So it lands
        // again here, unconditionally -- an earlier application is not proof it survived.
        // After this the focus effect owns every later target on its own.
        const pendingFocus = focusTargetRef.current
        if (pendingFocus) {
          applyFocusTarget(map, pendingFocus, (id) => {
            appliedFocusIdRef.current = id
          })
        }
        publishBounds()
        map.on('move', updateViewport)
        map.on('resize', handleResize)
        animationFrame = requestAnimationFrame(render)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to initialize wind renderer'
        errorRef.current(message)
      }
    }

    void initialize()

    return () => {
      disposed = true
      cancelAnimationFrame(animationFrame)
      map.off('move', updateViewport)
      map.off('resize', updateViewport)
      map.off('moveend', publishBounds)
      map.off('resize', publishBounds)
      map.off('move', followProbe)
      map.off('zoom', followProbe)
      map.off('rotate', followProbe)
      map.off('resize', followProbe)
      map.off('error', handleMapError)
      map.off('dragstart', handleMapGesture)
      map.off('zoomstart', handleMapGesture)
      window.removeEventListener('keydown', handleProbeKeyDown)
      particleRendererRef.current?.dispose()
      particleRendererRef.current = null
      map.remove()
      mapRef.current = null
      if (mapApiRef) mapApiRef.current = null
      if (tourApiRef) tourApiRef.current = null
    }
  }, [mapApiRef, tourApiRef, windAlignmentOn])

  // Swapping the basemap replaces the MapLibre style, which throws away every source
  // and layer the app added and re-requests the tiles. installOverlays is registered
  // on style.load, so the overlays come back on their own once the new style is ready.
        useEffect(() => {
      if (!focusTarget || appliedFocusIdRef.current === focusTarget.id) return
      // The opening fit applies a target that arrived before it. Applying one here as
      // well would start a flight, let the fit snap the camera back, and then start the
      // same flight again.
      if (!initialViewReadyRef.current) return
      const map = mapRef.current
      if (!map) return
      applyFocusTarget(map, focusTarget, (id) => {
        appliedFocusIdRef.current = id
      })
    }, [focusTarget, overlayEpoch])

  /**
   * Keep the MapLibre satellite source in step with the selected frame.
   *
   * The source is replaced when the product changes, because the GIBS layer and
   * its native zoom are properties of the source. A frame change only changes the
   * tile template, which `setTiles` swaps without destroying the layer or losing
   * tiles that are still valid from the previous frame.
   */
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const overlay = satelliteRef.current
    if (!overlay) {
      removeSatelliteLayer(map)
      lastSatelliteProductRef.current = null
      lastSatelliteRevisionRef.current = null
      return
    }
    // `isStyleLoaded()` stays false while the basemap's own tiles are still arriving.
    // The overlay only needs the style object, not every tile in it, so require the
    // layers to exist rather than waiting on the network.
    const style = map.getStyle()
    if (!style?.layers) return
    const source = map.getSource(SATELLITE_SOURCE_ID) as RasterTileSource | undefined
    const productChanged = lastSatelliteProductRef.current !== overlay.product.id
    const revisionChanged = lastSatelliteRevisionRef.current !== overlay.revision
    if (!source || !map.getLayer(SATELLITE_LAYER_ID) || productChanged || revisionChanged) {
      addSatelliteLayer(map, overlay)
      lastSatelliteProductRef.current = overlay.product.id
      lastSatelliteRevisionRef.current = overlay.revision
      return
    }
    source.setTiles([satelliteTileTemplate(overlay.product, overlay.frame)])
  }, [satellite?.product.id, satellite?.frame.time, satellite?.revision, overlayEpoch])

  useEffect(() => {
    const map = mapRef.current
    const overlay = satelliteRef.current
    if (!map || !overlay) return
    if (map.getLayer(SATELLITE_LAYER_ID)) {
      map.setPaintProperty(SATELLITE_LAYER_ID, 'raster-opacity', overlay.opacity)
    }
  }, [satellite?.opacity, overlayEpoch])

  /**
   * Keep the radar source in step with the selected frame.
   *
   * A product change replaces the source because the delivery type, tile template and
   * maximum zoom all belong to it. A frame change inside a tile product only swaps the
   * template; an HKO image frame is a new URL and coordinates on the same source.
   */
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const overlay = radarRef.current
    if (!overlay) {
      removeRadarLayer(map)
      lastRadarProductRef.current = null
      lastRadarFrameRef.current = null
      lastRadarRevisionRef.current = null
      return
    }
    const style = map.getStyle()
    if (!style?.layers) return
    const productChanged = lastRadarProductRef.current !== overlay.product.id
    const revisionChanged = lastRadarRevisionRef.current !== overlay.revision
    if (!map.getLayer(RADAR_LAYER_ID) || productChanged || revisionChanged) {
      addRadarLayer(map, overlay)
      lastRadarProductRef.current = overlay.product.id
      lastRadarFrameRef.current = overlay.frame.validTime
      lastRadarRevisionRef.current = overlay.revision
      return
    }
    if (overlay.product.delivery === 'tiles' && overlay.frame.tileTemplate) {
      const source = map.getSource(RADAR_SOURCE_ID) as RasterTileSource | undefined
      source?.setTiles([overlay.frame.tileTemplate])
      // The coverage template is constant for a product. Re-setting it on every frame
      // makes MapLibre discard and re-request the same coverage tiles, doubling the
      // request count for no visual change.
    } else if (overlay.frame.imageUrl) {
      const source = map.getSource(RADAR_SOURCE_ID) as ImageSource | undefined
      source?.updateImage({
        url: overlay.frame.imageUrl,
        coordinates: radarImageCoordinates(overlay.frame.bounds ?? overlay.product.coverage),
      })
    }
    lastRadarFrameRef.current = overlay.frame.validTime
  }, [radar?.product.id, radar?.frame.validTime, radar?.revision, overlayEpoch])

  useEffect(() => {
    const map = mapRef.current
    const overlay = radarRef.current
    if (!map || !overlay) return
    if (map.getLayer(RADAR_LAYER_ID)) {
      map.setPaintProperty(RADAR_LAYER_ID, 'raster-opacity', overlay.opacity)
    }
  }, [radar?.opacity, overlayEpoch])

  const radarPrefetchKey = radar
    ? `${radar.product.id}:${radar.frames.length}:${radar.frames[0]?.validTime ?? ''}`
    : ''

  /**
   * Warm the radar loop before the reader presses play.
   *
   * The first frame is already being fetched by MapLibre. The remaining frames are
   * fetched here at the current viewport, which turns the first loop from a sequence of
   * empty tile holes into browser-cache hits. Map movement aborts the old warm-up and
   * starts one for the new viewport; frame changes do not, because the queue is already
   * running ahead of the playhead.
   */
  useEffect(() => {
    const map = mapRef.current
    const overlay = radarRef.current
    if (!map || !overlay || document.visibilityState === 'hidden') return undefined
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void prefetchRadarFrames(
        map,
        overlay.product,
        overlay.frames,
        overlay.frameIndex,
        {
          all: overlay.product.id === 'rainviewer-nwp',
          ahead: 2,
          signal: controller.signal,
        },
      )
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [radarPrefetchKey, overlayEpoch])

  /**
   * Warm the next frames after the one on screen.
   *
   * Deliberately tied to the frame, not to playback: a paused reader still gets the
   * couple of frames either side that make scrubbing feel immediate, and a moving
   * reader gets a slightly longer run. The work is cancelled when the frame changes,
   * so a fast scrub does not leave a queue of stale downloads behind it.
   */
  useEffect(() => {
    const map = mapRef.current
    const overlay = satellite
    if (!map || !overlay || document.visibilityState === 'hidden') return undefined
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void prefetchSatelliteFrames(
        map,
        overlay.product,
        overlay.frames,
        overlay.frameIndex,
        {
          ahead: overlay.product.daily ? 1 : overlay.playing ? 2 : 1,
          signal: controller.signal,
        },
      )
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [satellite, overlayEpoch])

  /**
   * Keep the observed track visible over an observation layer.
   *
   * The image and the model run are on different clocks, so the forecast line is hidden
   * in observation mode: it would invite a reader to read a model hour off a radar or
   * satellite picture. The observed line is the part that belongs to the same domain.
   */
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    for (const id of OBSERVED_STORM_LAYER_IDS) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(
          id,
          'visibility',
          showStormTrack ? 'visible' : 'none',
        )
      }
    }
    for (const id of FORECAST_STORM_LAYER_IDS) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(
          id,
          'visibility',
          showStormTrack && !observedTrackOnly ? 'visible' : 'none',
        )
      }
    }
    for (const id of [
      HEIGHT_CONTOUR_LAYER_ID,
      HEIGHT_CONTOUR_LABEL_LAYER_ID,
      PRESSURE_CENTRE_LAYER_ID,
      RIDGE_LAYER_ID,
      TROUGH_HALO_LAYER_ID,
      TROUGH_LAYER_ID,
    ]) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', observationMode ? 'none' : 'visible')
      }
    }
  }, [observationMode, showStormTrack, observedTrackOnly, overlayEpoch])

  /**
       * Not redrawn when the map moves, which is the point of contours.
       *
       * They are computed over the whole grid, so they describe the field and not the window:
       * the picture a reader has at one zoom is the same picture at another, and a drag changes
       * nothing at all. The streamlines this replaced were seeded from the viewport, so every pan
       * produced a new lattice and the whole map was replaced under the reader's hand.
       *
       * Retried while the height frame is still arriving. The band needs a geopotential height
       * file that is fetched on demand, and the first attempt after a layer change is almost
       * always before the bytes are there. Nothing else re-runs this effect when they land -- the
       * layer the reader picked themselves loads its field through the prefetcher, which does not
       * touch the revision the advisory-driven loader bumps -- so without the retry the contours
       * would wait for a change that had already happened and never appear.
       *
       * Bounded rather than endless: a run whose height file is genuinely missing should leave an
       * empty layer, not retry for as long as the tab is open.
       */
      /**
       * Fetch the bands for the hour on screen, and redraw when they land.
       *
       * The fields are one file per lead time now, so this layer's data is fetched the way a
       * wind frame is: when the hour it needs is asked for. It is not fetched with the
       * document, which every open of the app would otherwise pay for whether or not anyone
       * switches a steering layer on -- and it is fetched only for a steering layer, so the
       * two and a half megabytes are spent on drawing rather than on arriving.
       *
       * The epoch is bumped on completion rather than polled for, so the redraw happens when
       * the bytes land however long that took.
       */
      useEffect(() => {
        const band = steeringBandOfField(fieldKey)
        if (!band || !steering) return
        // The same clock the lines are drawn on, so the file being fetched and the
        // geometry being asked for cannot disagree about which six-hour step is current.
        const hour = Math.round(flowClock / 6) * 6
        let cancelled = false
        void forecastRef.current?.loadSteeringAt(hour).then((loaded) => {
          if (!cancelled && loaded) setSteeringEpoch((epoch) => epoch + 1)
        })
        return () => {
          cancelled = true
        }
      }, [fieldKey, flowClock, steering])

      /**
       * The same on-demand pattern for the outflow/inflow flow, one level and
       * hour at a time. A file is about 100 kB gzipped, so this is the fetch the
       * timeline pays for on a new step.
       */
      useEffect(() => {
        const level = flowLevelOfField(fieldKey)
        if (level === null || !flow) return
        const offsets = flow.leadTimes?.map((step) => step.offsetHours) ?? []
        const pair = flowTimePair(offsets, flowClock)
        if (!pair) return
        const current = forecastRef.current
        const missing = []
        if (!current?.flowFieldsAt(level, pair.lower)) missing.push(pair.lower)
        if (pair.upper !== pair.lower && !current?.flowFieldsAt(level, pair.upper)) {
          missing.push(pair.upper)
        }
        // Both bracketing steps are needed to interpolate. If one is already here, only
        // the other is fetched; if both are here nothing is fetched, so moving the
        // playhead within a pair does not keep bumping the render epoch.
        let cancelled = false
        if (missing.length > 0) {
          void Promise.all(
            missing.map((hour) => forecastRef.current?.loadFlowAt(level, hour) ?? Promise.resolve(false)),
          ).then((loaded) => {
            if (!cancelled && loaded.some(Boolean)) setFlowEpoch((epoch) => epoch + 1)
          })
        }
        // Warm the next couple of published steps after the reader settles. This runs even
        // when the current pair is already here, or the layer would only discover the next
        // pair's far end after the playhead had already crossed into it. A fast scrub
        // cancels the timer, so dragging the playhead does not leave a queue of downloads
        // behind it; the files are about 100 kB each.
        const timer = window.setTimeout(() => {
          const future = forecastRef.current?.flow?.leadTimes?.map((step) => step.offsetHours) ?? []
          const index = future.indexOf(pair.upper)
          if (index < 0) return
          for (const next of future.slice(index + 1, index + 3)) {
            void forecastRef.current?.loadFlowAt(level, next)
          }
        }, 220)
        return () => {
          cancelled = true
          window.clearTimeout(timer)
        }
      }, [fieldKey, flowClock, flow])

      useEffect(() => {
        let attempts = 0
        let timer = 0
        const attempt = () => {
          attempts += 1
          const level = flowLevelOfField(fieldKey)
          const map = mapRef.current
          const bounds = map ? streamlineBounds(map) : null
          const identity = level !== null
            ? `flow:${level}`
            : `steering:${steeringBandOfField(fieldKey) ?? ''}`
          if (streamlineIdentityRef.current !== identity) {
            streamlineIdentityRef.current = identity
            particleRendererRef.current?.setSteeringContours([])
          }
          // The flow is drawn from the two published fields either side of the playhead,
          // blended at this clock. A level with only one of the pair loaded still draws
          // the field that is here; the other arrives on `flowEpoch`.
          let flowGrid: FlowGrid | null = null
          if (level !== null) {
            const current = forecastRef.current
            const offsets = current?.flow?.leadTimes?.map((step) => step.offsetHours) ?? []
            const pair = flowTimePair(offsets, flowClock)
            if (pair) {
              const lower = current?.flowFieldsAt(level, pair.lower) ?? null
              const upper = pair.upper === pair.lower
                ? lower
                : current?.flowFieldsAt(level, pair.upper) ?? null
              flowGrid = lower && upper
                ? blendFlowGrids(lower, upper, pair.alpha)
                : lower ?? upper
            }
          }
          // Steering fields are published per six-hour step and cached under that
          // rounded offset. Looking them up at the quarter-hour flow clock returned
          // nothing for every playhead between steps, which cleared the layer.
          const steeringHour = Math.round(flowClock / 6) * 6
          const streamlines = level !== null
            ? flowStreamlineBands(
                flow,
                flowGrid,
                flowClock,
                flowZoom ?? ZOOM_FALLBACK,
                selectedStorm,
                bounds,
                flowTuning,
              )
            : steeringStreamlineBands(
                steeringRef.current,
                forecastRef.current?.steeringFieldsAt(steeringHour) ?? null,
                steeringHour,
                steeringBandOfField(fieldKey),
                flowZoom ?? ZOOM_FALLBACK,
                selectedStorm,
                bounds,
                flowTuning,
              )
          if (streamlines === null) {
            if (attempts < FLOW_WAIT_ATTEMPTS) timer = window.setTimeout(attempt, 150)
            return
          }
          particleRendererRef.current?.setSteeringContours(streamlines, {
            track: flowTuning.hairline,
            dashPeriodPx: flowTuning.dashPeriodPx,
            dashDuty: flowTuning.dashDuty,
            // The dashes only carry direction while they move. The arrows are the same direction
            // in a fixed shape, so a screenshot -- or a reader with reduced motion -- can still
            // tell which way the wind is going.
            arrows: true,
            zoom: flowZoom ?? ZOOM_FALLBACK,
          })
        }
        attempt()
        return () => window.clearTimeout(timer)
      }, [fieldKey, flowClock, selectedStorm, steering, flow, ready, overlayEpoch, fieldRevision,
        // Bumped when the hour's bands arrive, so the layer draws as soon as they are there
        // rather than when a later change happens to re-run this effect.
        steeringEpoch, flowEpoch,
        // Null when the zoom has not crossed a rung of the density ladder, so a gesture that
        // does not change the density does not re-trace the world.
        flowZoom,
        // A settled pan or zoom changes the visible seed band.
        flowCameraEpoch,
        flowTuning])

    useEffect(() => {
      const map = mapRef.current
      const source = map?.getSource(RIDGE_SOURCE_ID) as GeoJSONSource | undefined
      if (source) {
      source.setData(
        ridgeGeoJson(ridgesRef.current, offsetHours, levelOfField(fieldKeyRef.current)),
      )
    }
  }, [offsetHours, ridges])

  useEffect(() => {
    // The axis belongs to the height level on screen, so switching level has to
    // redraw the line even though the lead time and document are unchanged.
    const map = mapRef.current
    const source = map?.getSource(RIDGE_SOURCE_ID) as GeoJSONSource | undefined
    if (!map || !source) return
    const level = levelOfField(fieldKey)
    source.setData(ridgeGeoJson(ridgesRef.current, offsetHours, level))
    if (level !== null) {
      map.setPaintProperty(
        RIDGE_LAYER_ID,
        'line-opacity',
        ridgeOpacityExpression(maskRef.current.below, maskRef.current.band) as never,
      )
    }
  }, [fieldKey, offsetHours, ridges])

  useEffect(() => {
    // The line's opacity comes from the same threshold and fade as the layer, so
    // moving either control has to move the axis with it.
    const map = mapRef.current
    if (!map || !map.getLayer(RIDGE_LAYER_ID)) return
    map.setPaintProperty(
      RIDGE_LAYER_ID,
      'line-opacity',
      ridgeOpacityExpression(fieldMaskBelow, fieldMaskBand) as never,
    )
  }, [fieldMaskBelow, fieldMaskBand, fieldKey])

  useEffect(() => {
    // The trough document is a single run-wide file, so the line is redrawn only when
    // the hour or the selected height level changes. The level check is in the GeoJSON
    // builder, which returns no features for the layers the trough product does not cover.
    const map = mapRef.current
    const source = map?.getSource(TROUGH_SOURCE_ID) as GeoJSONSource | undefined
    if (!source) return
    source.setData(
      troughGeoJson(troughsRef.current, offsetHours, levelOfField(fieldKey)),
    )
  }, [fieldKey, offsetHours, troughs])

  useEffect(() => {
    // Repaint when the palette changes, and again when a lazily fetched field
    // finishes arriving, which is the second half of fieldRevision. The ensemble
    // probability is recomputed for a different storm, so a selection change repaints
    // it even though no frame arrived.
    updateHeatmapRef.current()
  }, [fieldKey, fieldRevision, ensembleStorm, ensembleSize, flowEpoch])

  useEffect(() => {
    const map = mapRef.current
    const source = map?.getSource(STORM_SOURCE_ID) as GeoJSONSource | undefined
    if (source) source.setData(
      stormGeoJson(selectedStorm, offsetHours, {
        observedOnly: observedTrackOnly,
        forecastUntil: forecastTrackUntil,
      }),
    )
    const popup = trackPopupRef.current
    trackPopupRef.current = null
    trackPopupKeyRef.current = ''
    popup?.remove()
  }, [offsetHours, selectedStorm, observedTrackOnly, forecastTrackUntil])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const source = map.getSource(MEMBER_TRACKS_SOURCE_ID) as GeoJSONSource | undefined
    if (source) source.setData(ensembleMemberGeoJson(ensembleStorm))
    if (map.getLayer(MEMBER_TRACKS_LAYER_ID)) {
      map.setLayoutProperty(
        MEMBER_TRACKS_LAYER_ID,
        'visibility',
        showMemberTracks && ensembleStorm ? 'visible' : 'none',
      )
    }
  }, [ensembleStorm, showMemberTracks, overlayEpoch])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const source = map.getSource(MODEL_SPREAD_SOURCE_ID) as GeoJSONSource | undefined
    if (source) source.setData(modelSpreadGeoJson(modelSpreads))
    if (map.getLayer(MODEL_SPREAD_LAYER_ID)) {
      map.setLayoutProperty(
        MODEL_SPREAD_LAYER_ID,
        'visibility',
        showModelSpreads && modelSpreads.length > 0 ? 'visible' : 'none',
      )
    }
  }, [modelSpreads, showModelSpreads, overlayEpoch])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const source = map.getSource(MODEL_TRACKS_SOURCE_ID) as GeoJSONSource | undefined
    if (source) source.setData(modelTrackGeoJson(modelTracks))
    if (map.getLayer(MODEL_TRACKS_LAYER_ID)) {
      map.setLayoutProperty(
        MODEL_TRACKS_LAYER_ID,
        'visibility',
        showModelTracks && modelTracks.length > 0 ? 'visible' : 'none',
      )
    }
  }, [modelTracks, showModelTracks, overlayEpoch])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (!showStormTrack) {
      // A popup left open over a track that is no longer there is the map equivalent of
      // a sentence with its subject removed.
      trackPopupRef.current?.remove()
      trackPopupRef.current = null
      trackPopupKeyRef.current = ''
    }
  }, [showStormTrack, overlayEpoch])

  useEffect(() => {
    const presentation = layerPresentationFor(fieldKey, observationMode)
    particleRendererRef.current?.setWindOptions({
      windScale,
      opacity,
      calmThresholdKmh,
      lifetimeSeconds,
    })
    particleRendererRef.current?.setParticleDensityScale(presentation.particleDensityScale)
    particleRendererRef.current?.setParticlesVisible(presentation.particlesVisible)
  }, [fieldKey, observationMode, windScale, opacity, calmThresholdKmh, lifetimeSeconds])

  useEffect(() => {
    particleRendererRef.current?.setTrailWidthPx(trailWidthPx)
    particleRendererRef.current?.setTrailOptions({
      trailSampleSeconds,
      trailFalloff,
      trailHeadGain,
      trailTailShare,
    })
  }, [trailSampleSeconds, trailWidthPx, trailFalloff, trailHeadGain, trailTailShare])

  /**
   * Height contours and pressure isobars, at the published step the playhead is nearest.
   *
   * The step is quantised on purpose. A playhead moves continuously, but the field is
   * published in discrete frames, and fetching new geometry on every animation tick would
   * buy nothing but load. The geometry itself is precomputed by the pipeline; a run
   * without it draws no contours rather than tracing its own.
   */
  const publishedContourSpec = forecast?.contours?.fields?.[fieldKey] ?? null
  const contourStep = forecast ? nearestFrameOffset(offsetHours, forecast.frames) : offsetHours
  const contourStepResident = residentFieldOffsets.includes(contourStep)
  const publishedContourKey = `${forecast?.runTime ?? ''}@${fieldKey}@${contourStep}`
  const [publishedContourState, setPublishedContourState] = useState<{
    key: string
    collection: ContourCollection | null
  }>({ key: '', collection: null })
  const publishedContours =
    publishedContourSpec !== null &&
    contourStepResident &&
    publishedContourState.key === publishedContourKey
      ? publishedContourState.collection
      : null

  useEffect(() => {
    if (!forecast || !publishedContourSpec || !contourStepResident) {
      return undefined
    }
    const key = publishedContourKey
    let cancelled = false
    forecast.loadContoursAt(fieldKey, contourStep).then((collection) => {
      if (cancelled) return
      setPublishedContourState({ key, collection })
    })
    return () => {
      cancelled = true
    }
    // `publishedContourKey` carries the field and step; `contourStepResident` is what
    // prevents a contour from being drawn over a field that has not arrived yet.
  }, [forecast, fieldKey, contourStep, contourStepResident, publishedContourKey, publishedContourSpec])

  const contourData = publishedContours ?? EMPTY_CONTOUR_COLLECTION
  const contourSource = publishedContours ? 'published' : 'none'
  const contourStatsForLayer = useMemo(() => contourStats(publishedContours), [publishedContours])

  const troughsForLayer = useMemo(
    () => troughSegmentsAtOffset(
      troughs as never,
      contourStep,
      levelOfField(fieldKey) ?? undefined,
    ),
    [troughs, contourStep, fieldKey],
  )

  const pressureCentres = useMemo(() => {
    if (fieldKey !== 'msl' || !forecast) return []
    if (!contourStepResident) return []
    // The H/L search is a neighbourhood scan, so it runs on a coarser grid than the
    // isobars. A 1-degree lattice still resolves a synoptic high or low and costs a
    // fraction of the half-degree contour grid.
    const grid = smoothHeightGrid(
      heightGridFrom(
        (longitude, latitude, hours) => forecast.sampleField('msl', longitude, latitude, hours),
        360,
        180,
        1,
        contourStep,
      ),
      8,
    )
    return pressureCentresFromGrid(grid, {
      radiusDegrees: 10,
      minProminence: 0.5,
      limit: 6,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldKey, forecast, contourStep, contourStepResident, fieldRevision])

  useEffect(() => {
    const map = mapRef.current
    const source = map?.getSource(HEIGHT_CONTOUR_SOURCE_ID) as GeoJSONSource | undefined
    if (!source) return
    source.setData(contourData)
  }, [contourData, overlayEpoch])

  useEffect(() => {
    const map = mapRef.current
    const source = map?.getSource(PRESSURE_CENTRE_SOURCE_ID) as GeoJSONSource | undefined
    if (!source) return
    source.setData(pressureCentreGeoJson(pressureCentres))
  }, [pressureCentres, overlayEpoch])

  return (
    <div
      className="map-stage"
      data-height-contour-count={fieldKey === 'msl' ? 0 : contourStatsForLayer.count}
      data-height-ridge-count={
        publishedContourSpec?.ridge !== undefined ? contourStatsForLayer.ridgeCount : 0
      }
      data-height-contour-levels={contourStatsForLayer.levels.join(' ')}
      data-pressure-contour-count={fieldKey === 'msl' ? contourStatsForLayer.count : 0}
      data-pressure-contour-levels={contourStatsForLayer.levels.join(' ')}
      data-contour-source={contourSource}
      data-pressure-centre-count={pressureCentres.length}
      data-trough-count={troughsForLayer.length}
      data-tour-forecast-until={forecastTrackUntil ?? ''}
      data-tour-observed-only={observedTrackOnly ? '1' : '0'}
    >
      <div
        ref={mapContainerRef}
        className={stale ? 'map-container is-stale' : 'map-container'}
      />
      <canvas
        ref={overlayRef}
        className={observationMode ? 'wind-overlay is-hidden' : 'wind-overlay'}
        aria-label="Animated wind particle field"
      />
      {showTimelineScrim ? (
        <div className="timeline-scrim" aria-hidden="true" />
      ) : null}
      {showStormTrack && (
        <>
          <StormTrackOverlay
            map={mapInstance}
            storm={selectedStorm}
            offsetHours={offsetHours}
            frames={forecast?.frames ?? []}
            observedOnly={observedTrackOnly}
            forecastUntil={forecastTrackUntil}
          />
          <TrackPointLabels
            map={mapInstance}
            storm={selectedStorm}
            language={language}
            forecastUntil={forecastTrackUntil}
            observedOnly={observedTrackOnly}
          />
        </>
      )}
      {showStormMarkers && !observationMode && (
        <StormMarkers
          map={mapInstance}
          storms={storms}
          offsetHours={offsetHours}
          language={language}
          onSelect={onSelectStorm}
        />
      )}
      {galeTrack ? (
        <GaleAreaOverlay
          map={mapInstance}
          source={galeTrack}
          offsetHours={offsetHours}
        />
      ) : null}
      <MapEdgeRuler map={mapInstance} advisoryOpen={advisoryOpen} tourActive={tourActive} />
      <CityLabels map={mapInstance} language={language} />
    </div>
  )
}
