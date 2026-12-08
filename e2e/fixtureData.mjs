// The fixture's data, in plain JavaScript.
//
// Not TypeScript because two different things need to read it: Playwright, which
// transpiles the specs, and the step that writes the fixture into the build before the
// server starts. The second exists so the cache tests can observe a real file over HTTP on
// a fresh clone, where no published run exists to observe.

export const RUN_ID = '20260101T000000Z'
export const RUN_TIME = '2026-01-01T00:00:00Z'
export const OFFSETS = [0, 6, 12, 18, 24]
export const WIDTH = 8
export const HEIGHT = 4
export const CELLS = WIDTH * HEIGHT

/** The fields the fixture publishes. The wind pair is the layer the app opens on. */
export const VARIABLES = ['10u', '10v', 'tp', 'tp6h', 'tcc', 'gh700', 'gh500', 'gh300', 'shear200to850', 'msl', 't850', 'tcw', 'w850']
export const SHEAR_FIELD = 'shear200to850'

/**
 * The heights the steering composites shade.
 *
 * Published so the picker offers the three composites: each one's `field` is one of these,
 * and the picker hides a layer whose field the run does not have. A fixture without them
 * would leave the steering feature untestable in the app rather than merely empty.
 */
export const STEERING_HEIGHT_FIELDS = ['gh700', 'gh500', 'gh300']

/**
 * The layer the ridge clause opens, as the pipeline now writes it.
 *
 * Hand-copied from `derive.py`, so it drifts the moment that changes -- and it did: this
 * fixture still said `gh500` after the clause was remapped onto the composite, and the e2e
 * test caught it. Worth stating rather than fixing silently, because a fixture that copies
 * pipeline output is a second source of truth for the pipeline's behaviour.
 */
export const RIDGE_CLAUSE_LAYER = 'steer_mid'

export const WIND_U = '10u'
export const WIND_V = '10v'
/** A six-hour window, differenced across the step boundary by the pipeline. */
export const WINDOW_FIELD = 'tp6h'
/** The cumulative accumulation it differences. */
export const TOTAL_FIELD = 'tp'

const MISSING = -32768
const SCALE = 0.05

/** int16 little-endian, the encoding `decodeFrame` is handed. */
export const frameBody = (value) => {
  const buffer = Buffer.alloc(CELLS * 2)
  for (let i = 0; i < CELLS; i += 1) {
    const perCell = typeof value === 'function'
    if (value === undefined) throw new Error('frameBody needs a value or a per-cell function')
    const cell = perCell ? value(i) : value
    if (cell === null) {
      buffer.writeInt16LE(MISSING, i * 2)
      continue
    }
    if (!Number.isFinite(cell)) throw new Error(`frame cell ${i} is ${cell}`)
    const scale = perCell ? HEIGHT_ENCODING.scale : SCALE
    const offset = perCell ? HEIGHT_ENCODING.offset : 0
    buffer.writeInt16LE(Math.round((cell - offset) / scale), i * 2)
  }
  return buffer
}

const variable = (units, display, encoding) => ({
  units,
  dtype: 'int16',
  byteOrder: 'little',
  scale: SCALE,
  offset: 0,
  missingValue: MISSING,
  ...(encoding ? { ...encoding } : {}),
  ...(display ? { display } : {}),
})

/**
 * Height fields are metres, and metres do not fit the wind field's scale.
 *
 * At 0.05 a 5500 m height is 110000, which wraps twice inside an int16 and decodes as a field
 * of nonsense -- so the contour generator was handed a broken field and drew nothing, which reads
 * exactly like "the contours are not working". The pipeline stores heights the same way this
 * does: unit scale, with the offset carrying the large part.
 */
const HEIGHT_ENCODING = { scale: 1, offset: 5500 }

/**
 * The value each field holds at each position.
 *
 * Chosen so that the states under test are all reachable without editing anything: the
 * window field is entirely missing at step zero (no block has elapsed yet), which is the
 * case a reader meets first and the one most likely to be mistaken for a fault.
 */
export const valueAt = (name, offsetHours) => {
  if (name === WINDOW_FIELD && offsetHours === 0) return null
  if (name === WIND_U) return offsetHours * 0.5
  if (name === WIND_V) return offsetHours * 0.25
  if (name === TOTAL_FIELD) return offsetHours * 0.4
  if (name === WINDOW_FIELD) return offsetHours * 0.3
  if (name === 'tcc') return 40 + offsetHours
  if (name === SHEAR_FIELD) return 8 + offsetHours * 0.5
  if (name === 't850') return 270 + offsetHours * 0.1
  if (name === 'tcw') return 30 + offsetHours * 0.2
  if (name === 'w850') return offsetHours % 2 === 0 ? -1 : 1
  return 0
}

/** A pressure field with a tropical low and a subtropical high, for the isobars and H/L. */
export const pressureAt = (index) => {
  const column = index % WIDTH
  const row = Math.floor(index / WIDTH)
  const longitude = -180 + (column / WIDTH) * 360
  const latitude = 90 - (row / HEIGHT) * 180
  const low = 22 * Math.exp(-(((longitude - 140) ** 2) / 1800 + ((latitude - 15) ** 2) / 800))
  const high = 12 * Math.exp(-(((longitude + 40) ** 2) / 2500 + ((latitude - 35) ** 2) / 1200))
  return 1008 - low + high
}

export const isPressureField = (name) => name === 'msl'

/**
 * A geopotential height field, per cell rather than per frame.
 *
 * The steering layers now draw height contours, and a contour set needs a field with structure:
 * the fixture's other frames are one value repeated across the whole grid, which is fine for a
 * scalar layer and produces no contours at all for this one.
 *
 * A ridge and a trough in longitude, so there are levels to draw and the spacing between them
 * varies -- which is what the layer claims the spacing means. Amplitude is a few hundred metres,
 * the right order for a mid-latitude pattern and enough to cross several 40 m contours.
 */
export const heightAt = (index) => {
  const column = index % WIDTH
  const row = Math.floor(index / WIDTH)
  const longitude = -180 + (column / WIDTH) * 360
  const latitude = 90 - (row / HEIGHT) * 180
  const zonal = 320 * Math.sin((longitude / 360) * 2 * Math.PI)
  const trough = 140 * Math.sin((longitude / 360) * 4 * Math.PI)
  // A ridge that leans with latitude, so the contours are not meridians.
  //
  // A field varying only with longitude gives perfectly straight north-south lines, which no
  // real height field does -- and which made every screenshot of this layer look like a comb
  // rather than like a pressure pattern, so the layer could not be judged from one.
  const leaning = 260 * Math.cos((latitude / 90) * Math.PI) *
    Math.sin((((longitude + latitude * 2.5) / 360) * 2 * Math.PI))
  return 5500 + zonal + trough + leaning
}

export const isHeightField = (name) => /^gh\d+$/.test(name)

export const manifest = (options = {}) => ({
  schemaVersion: 1,
  model: 'AIFS Single',
  modelId: 'aifs-single',
  runTime: RUN_TIME,
  source: 'ecmwf',
  updatedAt: RUN_TIME,
  dropped: [],
  tracks: 'tracks.json',
  // The steering field. Present, so the three composites can be opened and asserted on.
  steering: 'steering.json',
  // Precomputed contour geometry. It is the only contour source the app has.
  contours: 'contours.json',
  // Ridge axes, beside the troughs. Present so the lazy height-overlay loader has
  // something to fetch when a height layer is chosen.
  ridges: 'ridges.json',
  // Trough axes, derived from the same height field. Present by default so the layer
  // can be asserted on; an absent document is the normal case for a run without it.
  ...(options.troughs === false ? {} : { troughs: 'troughs.json' }),
  // The per-member tracks the probability layer is computed from. Present so the suite
  // can assert that the layer is offered whenever the run has them; a test that wants a
  // run without the layer can remove the key.
  ...(options.ensemble === false ? {} : { ensembleTracks: 'ensemble-tracks.json' }),
  grid: {
    width: WIDTH,
    height: HEIGHT,
    resolutionDegrees: 180 / WIDTH,
    bounds: { west: -180, south: -90, east: 180, north: 90 },
    order: { array: 'rowMajorXY', longitude: 'westToEast', latitude: 'northToSouth' },
  },
  frames: OFFSETS.map((offsetHours) => ({
    offsetHours,
    validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
    width: WIDTH,
    height: HEIGHT,
    files: Object.fromEntries(
      VARIABLES.map((name) => [
        name,
        { url: `frames/${String(offsetHours).padStart(3, '0')}h-${name}.bin`, bytes: CELLS * 2 },
      ]),
    ),
  })),
  variables: Object.fromEntries(
    VARIABLES.map((name) => {
      if (name === WINDOW_FIELD) {
        return [name, variable('kg m-2', {
          min: 0, max: 100, ticks: [1, 5, 10, 25, 50],
          ramp: 'sequential', maskBelow: 0.5, maskBand: 49.5, alphaCurve: 'power',
        })]
      }
      if (name === TOTAL_FIELD) {
        return [name, variable('kg m-2', {
          min: 0, max: 120, ticks: [1, 5, 10, 25, 50],
          ramp: 'sequential', maskBelow: 0.5, maskBand: 59.5, alphaCurve: 'power',
        })]
      }
      if (name === 'tcc') {
        // The real manifest masks cloud below 10% and publishes ticks above it. The
        // legend's threshold is then the lowest label, which is what the underline
        // regression test needs; a plain 0-100 ramp has no threshold at all.
        return [name, variable('%', {
          min: 0, max: 100, ramp: 'sequential',
          maskBelow: 10, maskBand: 90, alphaCurve: 'power',
          ticks: [25, 50, 75, 100],
        })]
      }
      if (name === SHEAR_FIELD) return [name, variable('m s-1', { min: 0, max: 30, ticks: [0, 7.7, 15, 25.7, 30], ramp: 'sequential' })]
      if (name === 'msl') {
        return [name, variable('hPa', {
          min: 900, max: 1030, ramp: 'pressure', ticks: [900, 940, 980, 1010, 1030],
        }, HEIGHT_ENCODING)]
      }
      if (name === 't850') {
        return [name, variable('K', {
          min: 240, max: 300, ramp: 'thermal', ticks: [240, 255, 270, 285, 300],
        })]
      }
      if (name === 'tcw') {
        return [name, variable('kg m-2', {
          min: 0, max: 80, ramp: 'moisture', ticks: [0, 40, 80],
        })]
      }
      if (name === 'w850') {
        return [name, variable('Pa s-1', {
          min: -2, max: 2, ramp: 'motion', ticks: [-2, 0, 2],
        })]
      }
      if (name === 'gh500') {
        // The production manifest publishes the height layers on the ridge ramp. The app
        // overrides that with the product's fixed anomaly scale, so the manifest shape here
        // is deliberately the old ribbon: it keeps the override exercised rather than
        // letting the fixture agree with the app by accident.
        return [name, variable('m', {
          min: 5000, max: 6000, ticks: [5020, 5040, 5060, 5080], ramp: 'ridge',
          maskBelow: 5000, maskBand: 100,
        }, HEIGHT_ENCODING)]
      }
      if (isHeightField(name)) {
        return [name, variable('m', {
          min: 5000, max: 6000, ticks: [5020, 5040, 5060, 5080], ramp: 'sequential',
        }, HEIGHT_ENCODING)]
      }
      return [name, variable('m s-1')]
    }),
  ),
})

/**
 * Precomputed contour geometry for the fixture run.
 *
 * Deliberately small and with levels that the fixture's height field would not produce
 * on its own: an e2e test that sees 5880 from the published file knows the app used the
 * fast path rather than quietly tracing the eight-column fixture field.
 */
const CONTOUR_SPECS = {
  gh700: { interval: 20, min: 2500, max: 3200 },
  gh500: { interval: 40, min: 4850, max: 5950, ridge: 5880 },
  gh300: { interval: 50, min: 8200, max: 9760 },
  msl: { interval: 4, min: 900, max: 1030, majorInterval: 20 },
}

const contourUrl = (field, offsetHours) =>
  `contours/${String(offsetHours).padStart(3, '0')}h-${field}.json`

/**
 * A ridge axis for each level the product covers, kept parallel to the trough fixture.
 */
export const ridgeDocument = () => ({
  schemaVersion: 1,
  type: 'FeatureCollection',
  runTime: RUN_TIME,
  updatedAt: RUN_TIME,
  source: 'aifs-single',
  levels: [500, 300],
  offsets: OFFSETS,
  features: OFFSETS.flatMap((offsetHours) =>
    [500, 300].map((level) => ({
      type: 'Feature',
      properties: {
        level,
        offsetHours,
        validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
        peak: 5880,
      },
      geometry: {
        type: 'LineString',
        coordinates: [[125, 24], [145, 27], [165, 29]],
      },
    })),
  ),
})

/**
 * A trough axis for each level the product covers. The line is deliberately simple and
 * separate from the height field, so the e2e asserts on the overlay's presence and not
 * on the skeleton's every bend.
 */
export const troughDocument = () => ({
  schemaVersion: 1,
  type: 'FeatureCollection',
  runTime: RUN_TIME,
  updatedAt: RUN_TIME,
  source: 'aifs-single',
  levels: [250, 300, 500],
  offsets: OFFSETS,
  features: OFFSETS.flatMap((offsetHours) =>
    [500, 300, 250].map((level) => ({
      type: 'Feature',
      properties: {
        kind: 'trough',
        level,
        offsetHours,
        validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
        depth: -120 - (500 - level) / 2,
      },
      geometry: {
        type: 'LineString',
        coordinates: [[140, 55], [145, 50], [150, 45], [155, 42]],
      },
    })),
  ),
})

export const contourDocument = () => ({
  schemaVersion: 1,
  runTime: RUN_TIME,
  source: 'ecmwf',
  updatedAt: RUN_TIME,
  fields: CONTOUR_SPECS,
  frames: OFFSETS.map((offsetHours) => ({
    offsetHours,
    validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
    fields: Object.fromEntries(
      Object.keys(CONTOUR_SPECS).map((field) => [field, { url: contourUrl(field, offsetHours) }]),
    ),
  })),
})

const line = (level, ridge, coordinates) => ({
  type: 'Feature',
  properties: { level, ridge },
  geometry: { type: 'LineString', coordinates },
})

export const contourFile = (field, offsetHours) => {
  if (field === 'gh500') {
    return {
      type: 'FeatureCollection',
      features: [
        line(5800, false, [[120, 8], [130, 12], [140, 16], [150, 20]]),
        line(5880, true, [[135, 18], [150, 24], [165, 27], [178, 25]]),
        line(5920, false, [[150, 30], [165, 34], [178, 32]]),
      ],
    }
  }
  if (field === 'gh700') {
    return { type: 'FeatureCollection', features: [line(3000, false, [[120, 10], [150, 18], [176, 20]])] }
  }
  if (field === 'gh300') {
    return { type: 'FeatureCollection', features: [line(9100, false, [[125, 20], [155, 28], [176, 30]])] }
  }
  if (field === 'msl') {
    return {
      type: 'FeatureCollection',
      features: [
        line(1000, true, [[110, 15], [130, 18], [150, 20]]),
        line(1020, true, [[120 + offsetHours, 30], [145, 33], [172, 31]]),
      ],
    }
  }
  return { type: 'FeatureCollection', features: [] }
}

/** Match a fixture contour file request, returning the field and lead time. */
export const parseContourUrl = (url) => {
  const match = /contours\/(\d{3})h-([a-z0-9]+)\.json$/.exec(url)
  if (!match) return null
  return { field: match[2], offsetHours: Number(match[1]) }
}

/**
 * One storm, because a run with no track has no cyclone panel and therefore no stepper.
 *
 * The six-hour buttons that move the playhead live in that panel, so a fixture without a
 * storm cannot exercise stepping at all. The points are on a real-ish track because the
 * panel interpolates between them and a straight line at the equator would be a shape no
 * reader would ever see.
 */
export const STORM_ID = '07L'
export const OTHER_STORM_ID = 'OTHER_ID'


export const tracks = () => ({
  schemaVersion: 1,
  model: 'AIFS Single',
  modelId: 'aifs-single',
  runTime: RUN_TIME,
  source: 'ecmwf',
  updatedAt: RUN_TIME,
  format: 'application/json',
  status: 'decoded',
  count: 1,
  tracks: [
    {
id: STORM_ID,
        name: STORM_ID,
        canonicalId: 'wp-2026-07l',
        basin: 'AIFS basin',
        status: 'active',
        source: 'test',
        observed: [-6, -12, -18, -24].map((hours) => ({
          /*
           * Where the agency says the storm has been, which is a different claim from the
           * forecast below and is drawn as a different line. Ages here, and west of the
           * forecast's own first point, so it cannot be mistaken for a re-run of it.
           */
          time: new Date(Date.parse(RUN_TIME) + hours * 3600_000).toISOString(),
          latitude: 13.1 - hours * 0.04,
          longitude: 140.2 - hours * 0.28,
          windKmh: 120,
          pressureHpa: 968,
          category: 'typhoon',
          source: 'hko',
        })),
        observedCurrent: {
          time: new Date(Date.parse(RUN_TIME) - 3 * 3600_000).toISOString(),
          latitude: 13.1,
          longitude: 140.2,
          windKmh: 140,
          pressureHpa: 960,
          category: 'typhoon',
          source: 'hko',
          fieldSources: { category: 'hko', wind: 'hko', pressure: 'jma' },
        },
        points: OFFSETS.map((offsetHours) => ({
        kind: offsetHours === 0 ? 'analysis' : 'forecast',
        latitude: 14 + offsetHours * 0.32,
        longitude: 138 + offsetHours * 0.55,
        offsetHours,
        time: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
        validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
        // The wire's own field names and units: the app reads `windMps` and `pressureHpa`,
        // where this fixture used to write `windKmh` and `pressure`, which the normalizer
        // drops. Every wind-derived figure was therefore absent under the fixture -- most
        // visibly the panel's category, which no test could have caught while the value it
        // reads was never on the wire.
        windMps: (110 + offsetHours * 2) / 3.6,
        pressureHpa: 975 - offsetHours * 0.6,
      })),
    },
    /*
     * A second system, well clear of the first, kept so the picker has something to select
     * and the map has an unselected cyclone it must not draw. It is also the point a test
     * can click where a storm used to be: the click must open the probe, not switch the
     * panel to a marker the reader cannot see.
     *
     * Named differently, so a test can tell which panel is on screen without reading the
     * storm's name off the map.
     */
    {
      id: 'OTHER_ID',
      name: 'OTHER_ID',
      basin: 'AIFS basin',
      status: 'active',
      source: 'test',
      points: OFFSETS.map((offsetHours) => ({
        kind: offsetHours === 0 ? 'analysis' : 'forecast',
        latitude: 18 + offsetHours * 0.2,
        longitude: 120 + offsetHours * 0.5,
        offsetHours,
        time: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
        validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
        windMps: 40 / 3.6,
        pressureHpa: 1002,
      })),
    },
  ],
})

/**
 * The ensemble document the probability layer is built from.
 *
 * Four members, each a little offset from the deterministic track, so the raster has a
 * real spread and every point of the member spaghetti belongs to a different forecast.
 * The ids match `tracks()` because the layer is selected by the storm the reader has
 * chosen; an ensemble with its own identifiers would be a document the app cannot join
 * to anything.
 */
const GUIDANCE_MODELS = {
  'ifs-hres': {
    label: 'ECMWF IFS',
    kind: 'deterministic',
    source: 'ECMWF',
    trackId: '37W',
    offset: 0,
  },
  gfs: {
    label: 'GFS',
    kind: 'deterministic',
    source: 'NOAA/NCEP',
    trackId: '30WP',
    offset: 0.4,
  },
  hko: {
    label: 'HKO',
    kind: 'authority',
    source: 'Hong Kong Observatory',
    trackId: '2648',
    offset: 0.8,
  },
  jma: {
    label: 'JMA',
    kind: 'authority',
    source: 'Japan Meteorological Agency',
    trackId: '2631',
    offset: 1.2,
  },
  jtwc: {
    label: 'JTWC',
    kind: 'authority',
    source: 'Joint Typhoon Warning Center',
    trackId: '30W',
    offset: 1.6,
  },
  cma: {
    label: 'CMA',
    kind: 'authority',
    source: 'China Meteorological Administration',
    trackId: '2631',
    offset: 2.0,
  },
}

export const guidanceIndex = () => ({
  schemaVersion: 1,
  generatedAt: RUN_TIME,
  models: Object.entries(GUIDANCE_MODELS).map(([id, model]) => ({
    id,
    label: model.label,
    kind: model.kind,
    source: model.source,
    runTime: RUN_TIME,
    tracks: `models/${id}/20261031T000000Z/tracks.json`,
    ...(id === 'ifs-hres' || id === 'gfs'
      ? { ensembleTracks: `models/${id}/20261031T000000Z/ensemble-tracks.json` }
      : {}),
    stormIds: ['wp-2026-07l'],
  })),
})

export const guidanceTrackDocument = (modelId) => {
  const model = GUIDANCE_MODELS[modelId] ?? GUIDANCE_MODELS['ifs-hres']
  return {
    schemaVersion: 1,
    modelId: GUIDANCE_MODELS[modelId] ? modelId : 'ifs-hres',
    modelName: model.label,
    source: model.source,
    runTime: RUN_TIME,
    updatedAt: RUN_TIME,
    tracks: [
      {
        id: model.trackId,
        canonicalId: 'wp-2026-07l',
        points: OFFSETS.map((offsetHours) => ({
          offsetHours,
          validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
          longitude: 138.6 + offsetHours * 0.52 + model.offset,
          latitude: 14.2 + offsetHours * 0.3,
        })),
      },
    ],
  }
}

export const guidanceEnsembleDocument = (modelId) => {
  const model = GUIDANCE_MODELS[modelId] ?? GUIDANCE_MODELS['ifs-hres']
  const members = Array.from({ length: 3 }, (_, index) => ({
    number: index + 1,
    type: index === 0 ? 0 : 4,
    points: OFFSETS.map((offsetHours) => [
      offsetHours,
      138.2 + offsetHours * 0.53 + model.offset + index * 0.7,
      14.1 + offsetHours * 0.31 + index * 0.2,
    ]),
  }))
  return {
    schemaVersion: 1,
    modelId,
    modelName: model.label,
    runTime: RUN_TIME,
    ensembleSize: members.length,
    storms: [
      {
        id: model.trackId,
        canonicalId: 'wp-2026-07l',
        maxHour: OFFSETS[OFFSETS.length - 1],
        members,
      },
    ],
  }
}

export const ensembleDocument = () => {
  const members = Array.from({ length: 4 }, (_, index) => ({
    number: index + 1,
    type: index < 2 ? 0 : 4,
    points: OFFSETS.map((offsetHours) => [
      offsetHours,
      138 + offsetHours * 0.55 + index * 0.6,
      14 + offsetHours * 0.32 + index * 0.25,
    ]),
  }))
  return {
    schemaVersion: 1,
    model: 'AIFS ENS',
    modelId: 'aifs-ens',
    runTime: RUN_TIME,
    source: 'ecmwf',
    updatedAt: RUN_TIME,
    format: 'application/json',
    status: 'decoded',
    ensembleSize: members.length,
    count: 1,
    storms: [
      {
        id: STORM_ID,
        name: 'TEST',
        maxHour: OFFSETS[OFFSETS.length - 1],
        members,
      },
    ],
  }
}

/**
 * A packet carrying an advisory, so the suite can exercise the panel.
 *
 * Written by hand to match what the pipeline emits rather than copied from a run, because a
 * fixture that tracks the real output stops being a fixture the moment the output changes --
 * and the field this exists to test is the clause structure, which is exactly the thing most
 * likely to change. Two sections and three clauses, with the figures, units and layers a real
 * advisory carries, because a version without them tests the fallback path and not the thing.
 */
// `label` is what the pipeline now lifts out of the clause: the factor's own name, which
// the interface underlines and makes the click target. The fixture supplies it by hand
// because a fixture that copies the pipeline's output stops being a fixture.
const LABELS = {
  ridge: ['副熱帶高壓', 'subtropical ridge'],
  shear: ['垂直風切', 'vertical wind shear'],
  sea: ['海面溫度', 'sea surface temperature'],
}
const clause = (id, text, extra = {}) => ({
  id,
  kind: 'factor',
  text,
  influence: 60,
  ...extra,
})

export const advisorySections = (locale) => {
  const zh = locale === 'zh-Hant'
  return [
    {
      id: 'overview',
      parts: [
        { id: 'size', kind: 'fact', text: zh ? '系統規模中等' : 'the system is moderate in size', influence: 100,
          value: 251, unit: 'km', layer: '10u' },
        { id: 'position', kind: 'fact',
          text: zh
            ? '6小時後，測試颱風於香港時間14:00將會集結在香港東南約300公里，即北緯16.0度、東經141.3度。'
            : 'In 6 hours, at 14:00 Hong Kong time, TEST is expected to be near about 300 km to the south-east of Hong Kong, at 16.0°N 141.3°E.',
          influence: 100 },
      ],
    },
    {
      id: 'track',
      parts: [
        { id: 'movement', kind: 'fact',
          text: zh
            ? '測試颱風以平穩的速度向西北偏西方向移動。預料未來6小時維持這個方向，移動平穩，時速約每小時22公里。'
            : 'TEST is moving west-north-west at a moderate pace. Over the coming 6 hours it holds this direction, at moderate pace and about 22 km/h.',
          influence: 100 },
        clause('ridge', zh ? '中等的副熱帶高壓位於氣旋的北，呈近於東西走向' : 'a moderate subtropical ridge lies to the north of the cyclone, oriented close to east-west',
          { layer: RIDGE_CLAUSE_LAYER, unit: 'deg', value: 58 }),
      ],
    },
    {
      id: 'strength',
      parts: [
        clause('shear', zh ? '200至850 hPa的環境垂直風切偏低' : 'environmental vertical wind shear over 200-850 hPa is low',
          { layer: 'shear200to850', unit: 'm/s', value: 6.3 }),
        clause('sea', zh ? '海面溫度偏暖' : 'sea surface temperature is warm',
          { layer: 'sst', unit: '°C', value: 29.4 }),
        { id: 'trend', kind: 'fact',
          text: zh ? '測試颱風預料未來6小時將減弱，減弱至熱帶風暴級別。' : 'TEST is expected to weaken over the coming 6 hours, weakening to Tropical storm.',
          influence: 100 },
      ],
    },
  ]
}

const translation = (locale) => {
  const zh = locale === 'zh-Hant'
  const withLabels = advisorySections(locale).map((s) => ({
    id: s.id,
    text: s.parts.map((p) => p.text).join(' '),
    parts: s.parts.map((p) => ({
      ...p,
      ...(LABELS[p.id] ? { label: LABELS[p.id][zh ? 0 : 1] } : {}),
    })),
  }))
  return {
    locale,
    text: withLabels.map((s) => s.text).join('\n\n'),
    drivers: { track: 'ridge', strength: 'shear' },
    slots: withLabels.flatMap((s) => s.parts).map((p) => ({
      id: p.id,
      kind: p.kind,
      influence: p.influence,
      ...(p.unit ? { unit: p.unit } : {}),
      ...(p.layer ? { layer: p.layer } : {}),
      ...(p.value !== undefined ? { value: p.value } : {}),
      ...(p.label ? { label: p.label } : {}),
    })),
    sections: withLabels,
    suppressed: [],
  }
}

export const packet = () => ({
  schemaVersion: 1,
  runTime: RUN_TIME,
  status: 'ok',
  // The detected centre, which is where the app reads the run's own position from, and
  // which is how an advisory with no international number gets joined to a track. Without
  // it the panel finds a storm, an advisory, and no way to say they are the same thing,
  // and renders neither.
  steps: OFFSETS.map((offsetHours) => ({
    offsetHours,
    validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
    centre: { latitude: 14 + offsetHours * 0.32, longitude: 138 + offsetHours * 0.55 },
    metrics: { centralPressure: 975, maxSurfaceWind: 30.6 },
    neighbours: [],
    steering: {},
  })),
  storm: {
    nameEn: 'TEST',
    nameZh: '測試颱風',
    nearestKm: 320,
    matched: true,
    matchedBy: 'jma',
  },
  advisory: {
    status: 'ok',
    storm: {
      // The track's stable identity. Without one the app cannot attach the advisory to
      // 07L and opens on the nearer OTHER_ID instead, which has no advisory.
      id: STORM_ID,
      canonicalId: 'wp-2026-07l',
      nameEn: 'TEST',
      nameZh: '測試颱風',
      // No international number, so the join falls through to the canonical id. A number
      // here that matched nothing would leave the panel permanently empty.
      nearestKm: 320,
      matched: true,
      matchedBy: 'jma',
    },
    observationErrors: [],
    steps: OFFSETS.map((offsetHours) => ({
      offsetHours,
      source: offsetHours === 0 ? 'observed' : 'forecast',
      translations: {
        en: translation('en'),
        'zh-Hant': translation('zh-Hant'),
      },
    })),
  },
})

/**
 * A run-level advisory with the production section shape: current, satellite, track.
 *
 * The per-step translations exercise the fallback shape, but the real published document
 * has one report for the run. This fixture lets a test exercise the satellite phrase's
 * analysis time and the environment summary's per-mention links without copying a real
 * packet, which would stop being a fixture as soon as the pipeline changed.
 *
 * The summary names 垂直風切變 twice, at +6 h and +12 h, so the panel has to put the two
 * times on the two mentions rather than one link on the term.
 */
export const runLevelPacket = (satelliteObservedAt = RUN_TIME) => {
  const document = packet()
  document.advisory.report = {}
  for (const locale of ['zh-Hant', 'en']) {
    const zh = locale === 'zh-Hant'
    const term = zh ? '垂直風切變' : 'vertical wind shear'
    const summary = zh
      ? '垂直風切變增強，其後垂直風切變減弱。'
      : 'Vertical wind shear strengthens, then vertical wind shear weakens.'
    const satellite = zh
      ? '最新衞星影像（21:09）顯示清晰風眼。'
      : 'The latest satellite imagery (21:09 HKT) shows a clear eye.'
    document.advisory.report[locale] = {
      locale,
      issuedLocal: zh ? '1月1日 08:00' : '1 Jan 08:00',
      issuedIso: RUN_TIME,
      text: [zh ? '現況。' : 'Current.', satellite, summary].join('\n\n'),
      drivers: {},
      slots: [],
      suppressed: [],
      sections: [
        {
          id: 'current',
          text: zh ? '現況。' : 'Current.',
          parts: [{
            id: 'current',
            kind: 'fact',
            text: zh ? '現況。' : 'Current.',
            influence: 100,
          }],
        },
        {
          id: 'satellite',
          text: satellite,
          parts: [{
            id: 'satellite',
            kind: 'factor',
            text: satellite,
            label: zh ? '衞星影像' : 'Satellite imagery',
            layer: 'sat:himawari-ir',
            observedAt: satelliteObservedAt,
            influence: 0,
          }],
          sources: ['JMA AHI', 'NASA GIBS'],
        },
        {
          id: 'track',
          text: summary,
          parts: [{
            id: 'environment_summary',
            kind: 'text',
            text: summary,
            influence: 100,
            links: [
              { term, layer: 'shear200to850' },
              { term, layer: 'shear200to850', occurrence: 1, offsetHours: 6 },
              { term, layer: 'shear200to850', occurrence: 2, offsetHours: 12 },
            ],
          }],
          sources: ['AIFS'],
        },
      ],
    }
  }
  return document
}

/**
 * An independent satellite observation for the tour fixture.
 *
 * The timestamp is the run's own, so the test can serve a deterministic GIBS time index
 * around the same instant. The eye and convection values are synthetic but shaped like
 * the worker's metrics, which is enough to exercise the structure callouts.
 */
export const satelliteObservations = (observedAt = RUN_TIME) => ({
  schemaVersion: 1,
  observations: {
    [STORM_ID]: {
      stormId: STORM_ID,
      observedAt,
      source: 'himawari',
      metrics: {
        centre: { latitude: 14, longitude: 138 },
        cloudTopC: -78,
        cloudTopHeightKm: 15,
        eye: {
          state: 'clear',
          diameterKm: 26,
          confidence: 0.9,
          latitude: 14.1,
          longitude: 138.2,
        },
        convection: {
          centroid: { offsetKm: 25, bearingDeg: 135 },
        },
      },
      fix: {
        time: observedAt,
        latitude: 14,
        longitude: 138,
      },
    },
  },
})

/** A structured AI environment advisory for the tour, when a test asks for one. */
export const environmentDocument = () => ({
  schemaVersion: 2,
  status: 'ok',
  runTime: RUN_TIME,
  storm: { id: STORM_ID, name: 'TEST' },
  steps: [0, 12, 24].map((offsetHours, index) => ({
    step: index + 1,
    offsetHours,
    validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
    latitude: 14 + offsetHours * 0.32,
    longitude: 138 + offsetHours * 0.55,
    headingDeg: 300,
    speedKmh: 20,
  })),
  causes: [0, 12, 24].map((offsetHours, index) => ({
    step: index + 1,
    offsetHours,
    shear_state: index === 0 ? 'low' : 'moderate',
    shear_trend: 'steady',
    sst_state: 'warm',
    sst_trend: 'steady',
    moisture_state: 'ample',
    moisture_trend: 'steady',
    midlevel_state: 'not_dry',
    midlevel_trend: 'steady',
    land_state: 'at_sea',
  })),
  summary: {
    'zh-Hant': '副熱帶高壓脊位於風暴以北，風暴大致向西北移動，環境條件逐步變得中性。',
    en: 'The subtropical ridge lies north of the storm; it moves northwest as the environment becomes gradually more neutral.',
  },
  result: {
    key_steps: [
      { step: 1, role: 'start', why: 'baseline' },
      { step: 2, role: 'motion_change', why: 'ridge gap' },
      { step: 3, role: 'end', why: 'end' },
    ],
  },
  segments: [
    {
      fromStep: 1,
      toStep: 2,
      fromOffsetHours: 0,
      toOffsetHours: 12,
      heading: 'NW',
      trackFactors: ['ridge_north_of_storm'],
      intensityFactors: ['shear_low', 'sst_warm'],
      intensityEnvironment: 'favourable',
      confidence: 'high',
      textZh: '副熱帶高壓脊位於風暴以北，風暴向西北移動；風切較低，海面溫暖，環境有利維持強度。',
      textEn: 'The subtropical ridge lies north of the storm and it moves northwest; low shear and warm water favour maintaining strength.',
      timeZh: null,
      timeEn: null,
    },
    {
      fromStep: 2,
      toStep: 3,
      fromOffsetHours: 12,
      toOffsetHours: 24,
      heading: 'NW',
      trackFactors: ['ridge_gap_at_storm'],
      intensityFactors: ['shear_moderate', 'sst_warm', 'moisture_moderate'],
      intensityEnvironment: 'neutral',
      confidence: 'medium',
      textZh: '脊線在風暴附近出現弱點，風暴維持西北移動；環境條件轉為中性。',
      textEn: 'A weakness appears in the ridge near the storm while it keeps moving northwest; the environment turns neutral.',
      timeZh: null,
      timeEn: null,
    },
  ],
})

export const pointer = () => ({ manifest: `runs/${RUN_ID}/manifest.json` })

/** The coarse grid the steering document is published on. */
export const STEERING_WIDTH = 24
export const STEERING_HEIGHT = 12
export const STEERING_DEGREES = 360 / STEERING_WIDTH
export const STEERING_SCALE = 100
/** The sentinel the pipeline writes where a band has no data; no real wind quantises to it. */
export const STEERING_GAP = -32768

/**
 * The steering document: one mean wind per band per lead time, as int16 hundredths.
 *
 * A steady easterly at every cell, so the flow is uniform and traceable, which is what makes
 * the lines deterministic to assert on -- a field with structure in it would make the e2e
 * assertions about line counts and directions depend on the tracer's every decision.
 *
 * Every band is published, because a run whose model sent only some of the level winds
 * publishes only the bands it could build, and the app has to cope with that too.
 */
export const steeringDocument = () => ({
  schemaVersion: 1,
  type: 'SteeringDocument',
  runTime: RUN_TIME,
  updatedAt: RUN_TIME,
  source: 'aifs-single',
  grid: {
    width: STEERING_WIDTH,
    height: STEERING_HEIGHT,
    resolutionDegrees: STEERING_DEGREES,
    bounds: { west: -180, south: -90, east: 180, north: 90 },
    order: { array: 'rowMajorXY', longitude: 'westToEast', latitude: 'northToSouth' },
  },
  scale: STEERING_SCALE,
  bands: [
    { key: 'lo', levels: [850, 700] },
    { key: 'mid', levels: [850, 500] },
    { key: 'deep', levels: [850, 200] },
  ],
offsets: OFFSETS,
    /*
     * A fitted circulation for the selected storm, at every offset, and only on the two
     * levels the shallow band is built from.
     *
     * Deliberately incomplete in both directions at once: the shallow band is fully covered,
     * and the deep band is covered on neither of its other levels. That is what lets one
     * fixture prove both that the caveat stays away when the layer did what it says and that
     * it appears when the layer did not, and it mirrors the real gap -- a band whose fit
     * never saw a cyclone in at all.
     *
     * No other storm is fitted anywhere, which is the third case: a system the agency is
     * tracking and the model never saw a vortex in.
     */
    vortices: OFFSETS.map((offsetHours) => ({
      stormId: STORM_ID,
      offsetHours,
      levels: [850, 700].map((level) => ({
        level,
        latitude: 14 + offsetHours * 0.32,
        longitude: 138 + offsetHours * 0.55,
        peakWindMs: 38,
        radiusPeakKm: 220,
        cyclonic: true,
      })),
    })),
    fieldEncoding: {
    type: 'int16le',
    bytesPerValue: 2,
    order: [
      ['deep', 'u'], ['deep', 'v'],
      ['lo', 'u'], ['lo', 'v'],
      ['mid', 'u'], ['mid', 'v'],
    ],
    gapValue: STEERING_GAP,
  },
    leadTimes: OFFSETS.map((offsetHours) => ({
    offsetHours,
    validTime: new Date(Date.parse(RUN_TIME) + offsetHours * 3600_000).toISOString(),
    field: `steering/${String(offsetHours).padStart(3, '0')}h.bin`,
  })),
})

/**
 * One lead time's bands, as the pipeline writes them: int16 little-endian, the components
 * in the order the document states, every band in the one file.
 *
 * Returned as bytes rather than a JSON array because that is what the run now publishes. The
 * bands all carry the same field here -- the fixture cares that a band arrives and is drawn,
 * not that the three differ -- but they are written as three, because a reader that read one
 * component's worth of the file would still find plausible numbers and draw one band on top
 * of another.
 */
export const steeringFields = () => {
  const count = STEERING_WIDTH * STEERING_HEIGHT
  const values = new Int16Array(count * 6)
  for (let component = 0; component < 6; component += 1) {
    const isU = component % 2 === 0
    const start = component * count
    for (let index = 0; index < count; index += 1) {
      values[start + index] = isU ? Math.round(-8 * STEERING_SCALE) : 0
    }
  }
  return Buffer.from(values.buffer)
}

/** Where one lead time's bands live, for the harness to route. */
export const parseSteeringUrl = (url) => {
  const match = url.split('?')[0].match(/steering\/(\d{3})h\.bin$/)
  if (!match) return null
  return { offsetHours: Number(match[1]) }
}

/** Every frame request the app can make, as `name@offsetHours`. */
/** @typedef {{ name: string, offsetHours: number }} FrameRequest */

export const parseFrameUrl = (url) => {
  const match = url.split('?')[0].match(/(\d{3})h-(.+)\.bin$/)
  if (!match) return null
  return { offsetHours: Number(match[1]), name: match[2] }
}

/** @param {FrameRequest} request */
export const describeRequest = ({ name, offsetHours }) => `${name}@${offsetHours}`
