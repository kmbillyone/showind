import type { WindVector } from '../types/weather'
import {
  buildHeightPalette,
  HEIGHT_COOL_RAMP,
  HEIGHT_LEVELS,
  HEIGHT_WARM_RAMP,
} from './heightLayers'
import {
  alignedSampleCoordinates,
  type WindAlignment,
} from './windAlignment'

// One sample per AIFS Single grid cell (0.25 deg, 1440 x 721) so the raster adds
// no resampling of its own. The previous 512 x 256 was ~0.7 deg per pixel, which
// left a 700 km cyclone only nine pixels across, and the eyewall read as a solid
// red patch. Raster size is independent of the source grid: the field is sampled
// by longitude and latitude, so a differently sized grid resamples rather than
// breaks. Override at runtime with ?heatres=<width>x<height>.
export const HEATMAP_WIDTH = 1440
export const HEATMAP_HEIGHT = 721
export const HEATMAP_LATITUDE_LIMIT = 85.051129

const KMH_PER_METER_PER_SECOND = 3.6
export const HEATMAP_RAMP_START_KMH = 15
// The wind and steering layers share this ceiling so one colour means one speed on
// both. It stops at HKO's severe-typhoon threshold rather than at hurricane force,
// leaving the 118-150 km/h band a colour of its own instead of clamping every
// hurricane-force wind to the same pixel.
export const HEATMAP_MAX_SPEED_KMH = 150

export const HKO_WIND_THRESHOLDS_KMH = {
  no3: 41,
  no8: 63,
  storm: 88,
  hurricane: 118,
} as const

export interface PaletteStop {
  /**
   * The palette's value axis: km/h for the wind ramps, per cent for a probability.
   *
   * One field rather than one per quantity because the renderer, the legend and the
   * colour lookup table only ever ask "where on the ramp is this value"; the unit lives
   * on the palette, where the reader is told it.
   */
  value: number
  color: [number, number, number]
}

export interface WindColorScale {
  id: string
  labelKey: string
  /**
   * Stops in km/h. Every scale here puts its red at HKO's fresh-gale boundary, so
   * that "red means the wind is now severe" holds whichever scale is in use and a
   * reader who has learned one can read another. That is enforced by a test rather
   * than by convention, because a scale edited to be prettier can quietly move it.
   */
  stops: PaletteStop[]
}

const SCALE_NO8 = HKO_WIND_THRESHOLDS_KMH.no8
const SCALE_STORM = HKO_WIND_THRESHOLDS_KMH.storm
const SCALE_HURRICANE = HKO_WIND_THRESHOLDS_KMH.hurricane
const SCALE_SEVERE_TYPHOON = 150

// The reference scale. Kept first because it is the one the HKO thresholds describe,
// so anything measured against the legend was measured against this.
const HKO_STOPS: PaletteStop[] = [
  { value: 0, color: [33, 102, 209] },
  { value: 20, color: [63, 191, 99] },
  { value: HKO_WIND_THRESHOLDS_KMH.no3, color: [232, 197, 71] },
  // Orange at 55 sits between the yellow and the red, so a value a few km/h below
  // 63 still reads as amber rather than as red. The boundary that has to hold is
  // the red stop itself: 63 is the first speed the map paints red.
  { value: 55, color: [239, 139, 50] },
  { value: SCALE_NO8, color: [223, 63, 67] },
  // Hold red just past the gale line, then spend the rest of the 63-88 band moving
  // through purple to violet. This keeps 63 (and the first few km/h above it) red,
  // while the storm band itself is visibly different from the gale band.
  { value: 70, color: [223, 63, 67] },
  { value: 80, color: [162, 53, 199] },
  { value: SCALE_STORM, color: [124, 58, 237] },
  // The 88-118 band deepens from violet into indigo; the hurricane threshold then
  // opens into a pale severe-typhoon cap so the strongest core does not disappear
  // into the same purple as the storm band.
  { value: 105, color: [91, 44, 158] },
  { value: SCALE_HURRICANE, color: [45, 28, 96] },
  { value: SCALE_SEVERE_TYPHOON, color: [232, 213, 255] },
]

// The NWS-style progression, which spends more of its range on hues between blue
// and red than the HKO scale does. Same red threshold, so the two are comparable.
const NOAA_STOPS: PaletteStop[] = [
  { value: 0, color: [5, 48, 97] },
  { value: 20, color: [33, 102, 172] },
  { value: 32, color: [67, 147, 195] },
  { value: 44, color: [146, 197, 222] },
  { value: 52, color: [33, 145, 140] },
  // Red proper starts at the threshold, not the orange above it. The step before
  // this one is the teal; there is no amber in between, so the yellow and orange of
  // the HKO scale are given up to keep "red means severe" true here as well.
  { value: SCALE_NO8, color: [240, 90, 80] },
  { value: 78, color: [215, 60, 55] },
  { value: 96, color: [198, 30, 45] },
  { value: SCALE_HURRICANE, color: [165, 0, 38] },
  { value: 135, color: [120, 0, 30] },
  { value: SCALE_SEVERE_TYPHOON, color: [70, 0, 20] },
]

// Fewer, further-apart steps, for reading the broad shape of a field rather than
// the exact value. The intermediate hues are dropped, not the red threshold.
const CONTRAST_STOPS: PaletteStop[] = [
  { value: 0, color: [26, 82, 118] },
  { value: SCALE_NO8, color: [223, 63, 67] },
  { value: SCALE_HURRICANE, color: [122, 4, 3] },
  { value: SCALE_SEVERE_TYPHOON, color: [55, 0, 0] },
]

// Turbo, anchored to HKO's threshold rather than used as published. Turbo's red
// sits near the top of its native range; placed there it would put red at hurricane
// force and leave 63-118 in the yellows. So the sub-63 half takes the cool end and
// the rest takes red through yellow. It is an adaptation, not stock Turbo, and the
// label says so.
const TURBO_HKO_STOPS: PaletteStop[] = [
  { value: 0, color: [48, 18, 59] },
  { value: 24, color: [70, 107, 227] },
  { value: 44, color: [42, 204, 187] },
  { value: 54, color: [163, 232, 52] },
  { value: SCALE_NO8, color: [232, 60, 48] },
  { value: 76, color: [214, 32, 42] },
  { value: 92, color: [186, 12, 40] },
  { value: SCALE_HURRICANE, color: [122, 4, 3] },
  { value: SCALE_SEVERE_TYPHOON, color: [50, 0, 0] },
]

// Inferno, anchored the same way. Inferno is perceptually uniform, which is most
// of why it is worth offering, but uniformity only survives the part of the ramp
// that is left intact: the cool half below 63 is a narrow dark band, and above it
// the ramp opens out through red and orange into yellow.
const INFERNO_HKO_STOPS: PaletteStop[] = [
  { value: 0, color: [0, 0, 4] },
  { value: 30, color: [40, 11, 84] },
  { value: 50, color: [101, 21, 110] },
  // Inferno's own red sits at hue 331, which reads as magenta rather than as the
  // severe band, so the stop at the threshold is pulled to a true red. Above it the
  // ramp continues through red into orange and yellow as intended.
  { value: SCALE_NO8, color: [208, 45, 58] },
  { value: 80, color: [224, 78, 56] },
  { value: 100, color: [245, 125, 21] },
  { value: SCALE_HURRICANE, color: [250, 193, 39] },
  { value: SCALE_SEVERE_TYPHOON, color: [255, 255, 224] },
]

// Magma, anchored the same way, and lighter overall than inferno. Over a pale
// basemap the black end of inferno reads as absence of data rather than as calm.
const MAGMA_HKO_STOPS: PaletteStop[] = [
  { value: 0, color: [0, 0, 4] },
  { value: 30, color: [45, 17, 95] },
  { value: 50, color: [96, 28, 114] },
  { value: SCALE_NO8, color: [206, 52, 72] },
  { value: 80, color: [224, 92, 84] },
  { value: 100, color: [249, 148, 121] },
  { value: SCALE_HURRICANE, color: [252, 253, 191] },
  { value: SCALE_SEVERE_TYPHOON, color: [255, 255, 240] },
]

export const WIND_COLOR_SCALES: WindColorScale[] = [
  { id: 'hko', labelKey: 'scale.hko', stops: HKO_STOPS },
  { id: 'noaa', labelKey: 'scale.noaa', stops: NOAA_STOPS },
  { id: 'contrast', labelKey: 'scale.contrast', stops: CONTRAST_STOPS },
  { id: 'turbo-hko', labelKey: 'scale.turboHko', stops: TURBO_HKO_STOPS },
  { id: 'inferno-hko', labelKey: 'scale.infernoHko', stops: INFERNO_HKO_STOPS },
  { id: 'magma-hko', labelKey: 'scale.magmaHko', stops: MAGMA_HKO_STOPS },
]

export const DEFAULT_WIND_COLOR_SCALE = 'hko'

// Legacy starting point for the mask controls. The five known height layers now use
// anomaly shading and have no mask; these remain for an unrecognised height field that
// falls back to the single-hue ribbon ramp.
export const GEOPOTENTIAL_MASK_GPM = 5905
export const GEOPOTENTIAL_MASK_BAND_GPM = 25
// How far either side of a field's published threshold the threshold slider may
// travel, in ramp widths. Measured from the threshold rather than from the top of
// the range, because a mask can sit anywhere: a geopotential ribbon is thresholded
// near its maximum, rain or cloud near its minimum.
export const MASK_WINDOW_BANDS = 2
// How sharply alpha rises on a `power` field.
//
// 0.2 rather than the wind ramp's 0.35, and lower than it was for these fields, because
// the curve is spent entirely on the bottom of a long tail. Measured on the 2026-09-30
// run, where a six-hour block has a median of 0.10mm and a p99.9 of 19.4mm:
//
//   value     0.35   0.2
//   1.75mm     70    122   p90
//   7.4mm     117    172   p99
//   19.4mm    163    202   p99.9
//
// At 0.35 the median sat at zero and the ordinary rain in most of the map was drawn at
// a quarter strength over a blue sea, which is what made the layer look absent rather
// than faint. Cloud cover uses the same exponent for the same reason: most of the globe
// is clear.
export const ALPHA_POWER = 0.2
// One hue for the whole ribbon. Alpha alone carries the signal, so the colour has
// no scale left to encode, and adding a second hue would only give the reader a
// second thing to interpret.
export const RIDGE_ORANGE: [number, number, number] = [233, 145, 66]
// A lighter tint for the dashed boundary line, so it reads as part of the ridge
// annotation while staying distinct from the field underneath.
export const RIDGE_AXIS_TINT: [number, number, number] = [255, 214, 140]

/**
 * The steering flow lines.
 *
 * Cool where the ridge boundary is warm, so the two overlays never read as the same kind of
 * thing: the ridge line marks a boundary and the steering lines mark the flow that steers
 * around it, and the reader meets them on the same map at the same time.
 */
export const STEERING_TINT: [number, number, number] = [126, 214, 223]

/** MapLibre style properties take a colour string rather than components. */
export const cssColor = ([red, green, blue]: [number, number, number]) =>
  `rgb(${red}, ${green}, ${blue})`

export interface FieldPalette {
  key: string
  /** Field name in the manifest, or the synthetic name used by the wind layer. */
  field: string | null
  labelKey: string
  units: string
  /**
   * Unit the legend prints when it differs from the probe's unit.
   *
   * The height layers are the case: the probe samples an absolute height in gpm, while
   * the colour is the anomaly in Δgpm. One number, one scale, two honest unit labels.
   */
  legendUnits?: string
  /**
   * Optional i18n keys for the two ends of a signed ramp.
   *
   * The divergence layers use them to print "convergence" beside the cool end and
   * "divergence" beside the warm end. They are keys rather than text so the palette
   * stays language-neutral and the legend reads in the page's language.
   */
  legendLowKey?: string
  legendHighKey?: string
  /**
   * A factor applied to values for display only, in the legend and the probe.
   *
   * The palette's own numbers stay in the field's published units, because the map's
   * colour lookup and the alpha ramp read them. Specific humidity is the case: it is
   * published in kg/kg and read in g/kg, a factor of 1000, so the legend labels are
   * `0.0127` and `5.7` rather than `0.0000127` and `0.0057`.
   */
  displayScale?: number
  min: number
  max: number
  stops: PaletteStop[]
  /**
   * Wind deliberately fades out below its ramp start so calm water shows the
   * basemap. Geopotential height is meaningful everywhere, so its layer is drawn
   * fully opaque instead, and reusing the wind alpha would leave the map mostly
   * empty.
   */
  transparentBelow: number | null
  ticks: number[]
  /**
   * Where the numbers behind this palette come from, when there is no manifest field.
   *
   * `field: null` already means "synthetic", and the wind layer is the only thing that meant
   * until the steering layers joined it. Rather than give the steering bands a made-up field name
   * that the manifest would one day resolve, they say so here: the heatmap behind a steering layer
   * is read out of the steering document's own u and v for that band, not out of a height file.
   *
   * `height` is the one source that also has a manifest field: it marks the palette as anomaly
   * shading, so the raster renderer subtracts each row's zonal mean before painting.
   */
  source?: 'wind' | 'steering' | 'ensemble' | 'height' | 'flow'
  /**
   * Values at or below this are fully transparent, fading to opaque over
   * `maskBand` above it. The 500 hPa field uses it to recede the tropical belt
   * so the subtropical ridge stands out as a warm ribbon; wind leaves it null.
   */
  maskBelow: number | null
  maskBand: number
  /**
   * How alpha rises from `maskBelow` to the top of `maskBand`. `smooth` is the
   * ribbon curve and the default. `power` suits a field whose values cluster near
   * the bottom of a wide band, where a smoothstep leaves almost the whole map
   * transparent.
   */
  alphaCurve: 'smooth' | 'power'
  /**
   * Centre of a transparent band in the alpha ramp, for a signed anomaly palette.
   *
   * Absent or null keeps the one-sided wind fade and ribbon mask behaviour. A height
   * anomaly sets it to zero, so the ordinary height for the latitude shows the basemap
   * while ridges and troughs keep their colour.
   */
  alphaCenter?: number | null
  /** Fully transparent within this distance of `alphaCenter`. */
  alphaInner?: number
  /**
   * Distance beyond `alphaInner` over which alpha rises to full. `alphaFade` is the
   * symmetric form; a palette with a longer trough side sets the two directional widths.
   */
  alphaFade?: number
  alphaFadeLow?: number
  alphaFadeHigh?: number
  /**
   * Identifies which ramp produced these stops. The palette `key` identifies the
   * field, and a field can have more than one ramp: wind has a selectable scale. So
   * the two are separate, and the colour lookup cache is keyed on both, or switching
   * scale would keep serving the previous scale's table.
   */
  rampKey: string
  /**
   * Set when the layer is one hue at varying opacity rather than a multi-hue ramp.
   * The fallback ribbon for an unrecognised height field is the only remaining case.
   */
  solidColor: [number, number, number] | null
}

const clampNumber = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value))

const interpolateChannel = (from: number, to: number, alpha: number) =>
  Math.round(from + (to - from) * alpha)

export const latitudeToWorldY = (latitude: number) => {
  const sine = Math.sin((clampNumber(latitude, -HEATMAP_LATITUDE_LIMIT, HEATMAP_LATITUDE_LIMIT) * Math.PI) / 180)
  return 0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)
}

export const worldYToLatitude = (worldY: number) =>
  (Math.atan(Math.sinh(Math.PI * (1 - 2 * worldY))) * 180) / Math.PI

export const windSpeedToKmh = (wind: WindVector) =>
  Math.sqrt(wind.u * wind.u + wind.v * wind.v) * KMH_PER_METER_PER_SECOND

const WIND_PALETTE: FieldPalette = {
  key: 'wind',
  field: null,
  labelKey: 'field.wind',
  units: 'km/h',
  min: 0,
  max: HEATMAP_MAX_SPEED_KMH,
  stops: HKO_STOPS,
  transparentBelow: HEATMAP_RAMP_START_KMH,
  // The numbers a reader can act on: the two light bands, then HKO's strong wind,
  // gale, storm and hurricane lines. 150 extends the same scale into severe-typhoon
  // territory instead of clamping every hurricane-force wind to the last colour.
  ticks: [15, 30, 41, 63, 88, 118, 150],
  maskBelow: null,
  maskBand: 0,
  // Unused: wind fades through `transparentBelow`, not through a mask, so this is
  // never read for the wind palette. Stated because the type requires it.
  alphaCurve: 'smooth',
  rampKey: DEFAULT_WIND_COLOR_SCALE,
  solidColor: null,
}

/** Per-level display metadata as published in the manifest. */
/**
 * How a manifest unit code is shown.
 *
 * The manifest carries the model's own code, which is accurate but unreadable:
 * "m s-1" and "m". Geopotential height is metres of geopotential, so it reads as
 * gpm; a wind or shear magnitude reads as m/s. Translating here rather than in the
 * manifest keeps the data's units honest.
 */
const DISPLAY_UNITS: Record<string, string> = {
  'm s-1': 'm/s',
  m: 'gpm',
  K: 'K',
  degC: '°C',
  'kg m-2': 'mm',
  'Pa s-1': 'Pa/s',
}

/**
 * Units whose published numbers are too small to read on a 36px bar.
 *
 * Specific humidity is published in kg/kg, so a legend label is 0.0000127 or 0.0057164
 * -- seven characters or a row of zeros in a 36px column. The same quantity in g/kg is
 * 0.0127 or 5.716: one conversion, and the label fits. The palette's own min, max, ticks
 * and stops stay in the published units, because the map's colour lookup and the alpha
 * ramp sample the field as it arrives; only the legend and the probe multiply for display.
 */
const SCALED_UNITS: Record<string, string> = {
  'kg kg-1': 'g/kg',
  'kg m-2': 'mm',
}

const DISPLAY_SCALES: Record<string, number> = {
  'kg kg-1': 1000,
}

const displayUnits = (units: string | undefined, fallback: string) =>
  (units && DISPLAY_UNITS[units]) || fallback

export interface FieldDisplay {
  min: number
  max: number
  ticks?: number[]
  /** Absent for a field drawn everywhere, which is what selects the ramp. */
  maskBelow?: number
  maskBand?: number
  units?: string
  /** Published ramp kind. Falls back to the ridge ramp when absent. */
  ramp?: string
  /**
   * Published alpha curve. Absent means the ribbon smoothstep, which is what a run
   * published before this existed used.
   */
  alphaCurve?: 'smooth' | 'power'
}

const buildGeopotentialPalette = (key: string, display: FieldDisplay): FieldPalette => {
  const threshold = display.maskBelow ?? display.min
  const top = threshold + (display.maskBand ?? 0)
  return {
    key,
    field: key,
    labelKey: `field.${key}`,
    units: displayUnits(display.units, 'gpm'),
    // The palette's own min and max still describe the whole field, because the
    // threshold and fade controls derive their range from them. Only the ramp
    // uses the narrow window.
    min: display.min,
    max: display.max,
    // Two identical stops so fieldColor, which interpolates between them, returns
    // the one colour everywhere. The legend and the alpha ramp read solidColor.
    stops: [
      { value: display.min, color: RIDGE_ORANGE },
      { value: display.max, color: RIDGE_ORANGE },
    ],
    transparentBelow: null,
    ticks:
      display.ticks?.length
        ? display.ticks
        : [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(threshold + (top - threshold) * f)),
    maskBelow: display.maskBelow ?? null,
    maskBand: display.maskBand ?? GEOPOTENTIAL_MASK_BAND_GPM,
    alphaCurve: display.alphaCurve ?? 'smooth',
    // Always 'ridge' and not display.ramp, because this builder is also the
    // fallthrough for a ramp name this build does not know. Echoing the unknown name
    // here would put a value in the palette that no switch case matches, so the legend
    // and the layer would disagree about which ramp they are showing.
    rampKey: 'ridge',
    solidColor: RIDGE_ORANGE,
  }
}

/**
 * Every ramp here is the same shape: some stops, spread over a range, plus the mask
 * the manifest published. They are written once and the differences are the stops and
 * the units, so a new field is a stop list and not a fourth copy of this literal.
 */
const buildScaledPalette = (
  key: string,
  display: FieldDisplay,
  stops: readonly [number, [number, number, number]][],
  units: string,
  rampKey: string,
): FieldPalette => {
  const min = display.min
  const max = display.max
  const span = Math.max(1e-6, max - min)
  const displayScale = DISPLAY_SCALES[units] ?? 1
  const palette: FieldPalette = {
    key,
    field: key,
    labelKey: `field.${key}`,
    units: SCALED_UNITS[units] ?? units,
    displayScale,
    min,
    max,
    stops: stops
      .map(([fraction, color]) => ({ value: min + span * fraction, color }))
      .sort((a, b) => a.value - b.value),
    transparentBelow: null,
    // A scaled field can be thresholded. It is not a ribbon picked out of a height
    // field, but it still wants its quiet end cleared, so the mask travels with it
    // rather than being assumed away.
    maskBelow: display.maskBelow ?? null,
    maskBand: display.maskBand ?? 0,
    alphaCurve: display.alphaCurve ?? 'smooth',
    rampKey: display.ramp ?? rampKey,
    // Not a solid colour: the ramp carries a hue that the alpha scales, so the legend
    // and the layer both need the full gradient.
    solidColor: null,
    ticks: display.ticks?.length
      ? display.ticks
      : [0, 0.25, 0.5, 0.75, 1].map((f) => min + span * f),
  }
  // Environmental shear is a "more is worse" field: zero is the favourable, quiet
  // environment and should not paint the map. Fade it in over the first quarter of the
  // ramp instead of hiding it behind a hard threshold; the 7.7 m/s Dvorak mark is then
  // already near full strength.
  if (key.startsWith('shear')) {
    palette.alphaCenter = 0
    palette.alphaInner = 0
    palette.alphaFadeLow = span * 0.25
    palette.alphaFadeHigh = span * 0.25
  }
  return palette
}

// Warm sequential ramp. The first attempt was a blue-to-teal ramp, which turned out
// to compete with the sea: the basemap water is rgb(24,66,149) and a pale blue field
// over it read as a change in water rather than a different quantity. Warm separates
// from both the sea and the land, and yellow-to-red is the scale already used to
// mean "too strong for a cyclone", which is what strong shear is.
const SEQUENTIAL_STOPS: [number, [number, number, number]][] = [
  [0.0, [255, 247, 214]],
  [0.25, [254, 217, 118]],
  [0.5, [253, 141, 60]],
  [0.75, [217, 72, 1]],
  [1.0, [140, 0, 0]],
]

// Cool to warm, for temperature at and near the surface. A second cool-to-warm ramp
// alongside the wind one is acceptable because they never share a view, and the
// temperature convention is familiar enough to read without a legend.
const THERMAL_STOPS: [number, [number, number, number]][] = [
  [0.0, [8, 48, 107]],
  [0.25, [33, 113, 181]],
  [0.5, [103, 190, 199]],
  [0.68, [254, 224, 139]],
  [0.85, [244, 109, 67]],
  [1.0, [165, 0, 38]],
]

// Pressure, for mean sea level pressure. Deep low to pale high, on purpose inverted
// from every other ramp here: the feature of the field is the low, so the low takes
// the strong end of the scale and the high is spent on the part that says nothing.
//
// Purple rather than a second warm ramp, because the sequential ramp is already yellow
// through dark red and a cyclone centre sits inside the sheared environment, so a
// warm low would read as severe shear. Saturated purple also holds its own against
// the basemap's rgb(24,66,149) water, where a dark ramp would disappear into it.
const PRESSURE_STOPS: [number, [number, number, number]][] = [
  [0.0, [68, 36, 132]],
  [0.2, [57, 91, 183]],
  [0.45, [80, 151, 210]],
  [0.62, [170, 212, 232]],
  [0.72, [246, 246, 242]],
  [0.86, [247, 199, 92]],
  [1.0, [190, 60, 48]],
]

// Humidity, diverging. Dry is the anomaly worth spotting, a dry intrusion cutting
// into a tropical airmass, and a wet end is the unremarkable one, so dry takes the
// strong brown end and wet the quiet end. Reusing the thermal ramp inverted would
// have made dry read as cold, which is a different claim about the atmosphere.
const MOISTURE_STOPS: [number, [number, number, number]][] = [
  [0.0, [102, 37, 6]],
  [0.35, [166, 74, 24]],
  [0.5, [247, 247, 247]],
  [0.75, [107, 174, 214]],
  [1.0, [8, 69, 148]],
]

// Vertical motion, diverging, and the only ramp here where neither end is neutral.
// Rising air is convection and sinking air is its absence, so the ramp is signed:
// warm for ascent, cool for descent, pale at rest. A sequential ramp would have made
// strong descent the most alarming colour on the map, which is backwards.
const MOTION_STOPS: [number, [number, number, number]][] = [
  [0.0, [5, 48, 97]],
  [0.25, [33, 113, 181]],
  [0.5, [247, 247, 247]],
  [0.75, [203, 24, 29]],
  [1.0, [128, 0, 38]],
]

type ScaledRamp = {
  stops: readonly [number, [number, number, number]][]
  units: string
}

// Keyed by the published ramp name, so a manifest that names one of these is a lookup
// and a manifest that names an unknown one falls through to the ridge ramp rather than
// drawing nothing. The Python side rejects an unknown ramp at validation time.
const SCALED_RAMPS: Record<string, ScaledRamp> = {
  sequential: { stops: SEQUENTIAL_STOPS, units: 'm/s' },
  thermal: { stops: THERMAL_STOPS, units: '°C' },
  pressure: { stops: PRESSURE_STOPS, units: 'hPa' },
  moisture: { stops: MOISTURE_STOPS, units: 'kg/m²' },
  motion: { stops: MOTION_STOPS, units: 'Pa/s' },
}

/**
 * Temperature labels at the colour boundaries, not at a fixed count.
 *
 * The thermal ramp changes hue at six places; putting the labels there lets a reader
 * match a colour to a number without guessing where the blue becomes cyan or the
 * yellow becomes orange. The old three labels left most of the ramp unlabelled.
 */
const THERMAL_TICK_FRACTIONS = [0, 0.25, 0.5, 0.68, 0.85, 1] as const
const thermalTicks = (min: number, max: number): number[] =>
  THERMAL_TICK_FRACTIONS.map((fraction) => Math.round(min + (max - min) * fraction))

/** The rain breaks the legend is built around, in millimetres. */
const RAIN_STOPS: [number, [number, number, number]][] = [
  [1, [255, 247, 214]],
  [5, [254, 217, 118]],
  [10, [253, 141, 60]],
  [25, [230, 90, 40]],
  [50, [203, 45, 55]],
  [100, [150, 30, 120]],
  [200, [105, 20, 150]],
  [300, [58, 8, 96]],
]

const buildRainPalette = (key: string): FieldPalette => {
  // Six-hour totals are capped near 100 mm; the since-run accumulation gets the full
  // 300 mm range so an extreme multi-day event does not saturate the whole map.
  const max = key === 'tp' || key === 'cp' ? 300 : 100
  return {
    key,
    field: key,
    labelKey: `field.${key}`,
    units: 'mm',
    min: 0,
    max,
    stops: RAIN_STOPS.filter(([value]) => value <= max).map(([value, color]) => ({ value, color })),
    transparentBelow: null,
    ticks: [1, 5, 10, 25, 50, 100, ...(max >= 200 ? [200, 300] : [])],
    // The mask is a visibility floor, not the ramp's range: the legend still spans the
    // whole accumulation, and the power curve lifts the first millimetres enough to see.
    maskBelow: 0.5,
    maskBand: max - 0.5,
    alphaCurve: 'power',
    rampKey: 'rain',
    solidColor: null,
  }
}

/**
 * Mean sea level pressure: a fixed 930-1040 hPa scale.
 *
 * The neutral colour sits around 1013 hPa, the ordinary tropical pressure, rather than
 * at 980. The old scale turned almost the whole western Pacific yellow because the
 * subtropical highs sit on the warm half; moving the warm stops to 1024 and above lets
 * ordinary pressure read as pale blue/white while the cyclone's deep low still takes the
 * blue-purple end. The ends are deliberately not a second wind ramp.
 */
const buildPressurePalette = (key: string): FieldPalette => ({
  key,
  field: key,
  labelKey: `field.${key}`,
  units: 'hPa',
  min: 930,
  max: 1040,
  stops: [
    { value: 930, color: [68, 36, 132] },
    { value: 960, color: [57, 91, 183] },
    { value: 990, color: [80, 151, 210] },
    { value: 1008, color: [170, 212, 232] },
    { value: 1016, color: [246, 246, 242] },
    { value: 1024, color: [247, 199, 92] },
    { value: 1040, color: [190, 60, 48] },
  ],
  transparentBelow: null,
  ticks: [930, 960, 990, 1010, 1030],
  maskBelow: null,
  maskBand: 0,
  alphaCurve: 'smooth',
  rampKey: 'pressure',
  solidColor: null,
})

/** Vertical motion: symmetric per level, with the zero exactly white. */
const MOTION_RANGES: Record<string, number> = { w850: 2, w700: 3, w500: 3, w300: 2 }

const buildMotionPalette = (key: string, range: number): FieldPalette => ({
  key,
  field: key,
  labelKey: `field.${key}`,
  units: 'Pa/s',
  min: -range,
  max: range,
  stops: [
    { value: -range, color: [5, 48, 97] },
    { value: -range / 2, color: [33, 113, 181] },
    { value: 0, color: [247, 247, 247] },
    { value: range / 2, color: [203, 24, 29] },
    { value: range, color: [128, 0, 38] },
  ],
  transparentBelow: null,
  // Include the two values the hover labels name, even on the 3 Pa/s levels.
  ticks: [-range, -1, 0, 1, range],
  maskBelow: null,
  maskBand: 0,
  alphaCurve: 'smooth',
  // The white zero is an absence of motion, not a white field painted over the map.
  // Fade it out on both sides so the basemap and coastlines remain visible in calm air.
  alphaCenter: 0,
  alphaInner: 0,
  alphaFadeLow: range * 0.3,
  alphaFadeHigh: range * 0.3,
  rampKey: 'motion',
  solidColor: null,
})

/** Cloud cover: a neutral grey-blue to dark grey, deliberately unlike every other layer. */
const CLOUD_STOPS: [number, [number, number, number]][] = [
  [0, [205, 218, 226]],
  [0.25, [152, 171, 186]],
  [0.5, [104, 124, 140]],
  [0.75, [62, 77, 92]],
  [1, [30, 38, 48]],
]

const buildCloudPalette = (key: string): FieldPalette => ({
  key,
  field: key,
  labelKey: `field.${key}`,
  units: '%',
  min: 0,
  max: 100,
  stops: CLOUD_STOPS.map(([fraction, color]) => ({ value: fraction * 100, color })),
  transparentBelow: null,
  ticks: [10, 25, 50, 75, 100],
  maskBelow: 10,
  maskBand: 90,
  alphaCurve: 'power',
  rampKey: 'cloud',
  solidColor: null,
})

const fixedPaletteFor = (key: string): FieldPalette | null => {
  if (key === 'msl') return buildPressurePalette(key)
  if (/^(?:tp|cp|tp6h|cp6h)$/.test(key)) return buildRainPalette(key)
  if (/^(?:tcc|lcc|mcc|hcc)$/.test(key)) return buildCloudPalette(key)
  const range = MOTION_RANGES[key]
  if (range !== undefined) return buildMotionPalette(key, range)
  return null
}

/**
 * The steering composites: a height ribbon with the steering flow drawn over it.
 *
 * Each one shades the geopotential height of the level its band is anchored on -- 700 for
 * the low band, 500 for the middle, 300 for the deep -- and the reader gets the flow that
 * steers the storm as lines on top. Two things in one layer, because they are one reading:
 * the ridge is the boundary and the flow is what goes round it.
 *
 * `field` is the manifest field the shading samples, so these need no raster of their own;
 * `key` and `labelKey` are their own, so the picker and the article can name them for what
 * they are rather than for the height underneath.
 *
 * The thresholds are the published 500 hPa ones rather than ones tuned per level. A reader
 * comparing two steering layers is comparing two heights of the same atmosphere, and giving
 * each its own threshold would make the ribbons incomparable -- the deep band would look
 * more structured for having been scaled to itself.
 */
/**
 * The top of the ramp the steering bands are drawn against, in km/h.
 *
 * The same range the 10 m wind uses, so one colour means one speed everywhere in the app and the
 * reader can put the two side by side without translating. Measured on the real Ragasa run at
 * +24 h: the layer means run faster than the wind at the surface under it -- median 31 against 23
 * km/h for the middle band -- and the deep band reaches 207 km/h, which clips at this top. That
 * is one constant and a deliberate choice: a shared scale is worth a saturated core in the deep
 * band, because a per-band scale would make the same colour mean different speeds on different
 * layers and the comparison would stop meaning anything.
 */
export const STEERING_SPEED_MAX_KMH = HEATMAP_MAX_SPEED_KMH

/** The steering bands drawn as wind speed rather than as a height ridge. */
const steeringSpeedPalette = (key: string, maxKmh: number): FieldPalette => ({
  key,
  field: null,
  source: 'steering',
  labelKey: `field.${key}`,
  units: 'km/h',
  min: 0,
  max: maxKmh,
  stops: HKO_STOPS,
  // Faded at the bottom rather than masked, for the reason the wind layer is: a steering mean
  // below a few km/h is slack water, and the map underneath is worth seeing there.
  transparentBelow: HEATMAP_RAMP_START_KMH,
  ticks: [15, 30, 41, 63, 88, 118, 150].filter((tick) => tick <= maxKmh),
  maskBelow: null,
  maskBand: 0,
  alphaCurve: 'smooth',
  rampKey: DEFAULT_WIND_COLOR_SCALE,
  solidColor: null,
})

/** In the registry rather than beside it: the picker groups whatever `fieldPalettes` returns. */
const steeringSpeedPaletteFor = (key: string): FieldPalette =>
  steeringSpeedPalette(key, STEERING_SPEED_MAX_KMH)

/**
 * The key the strike-probability layer is selected by.
 *
 * A layer like any other in the picker, not an overlay. Two ramps on one picture cannot
 * both say what a colour means, which is what the first attempt -- a single-hue wash over
 * the selected field -- ran into.
 */
export const STRIKE_PROBABILITY_KEY = 'storm-probability'

/**
 * The probability ramp: cool where the ensemble almost never goes, warm where it almost
 * always does.
 *
 * Blue to red rather than the wind ramp, because a scale that looked like the wind's
 * would be read as a wind speed by anyone switching between the two. The first stop is a
 * colour the map shows only once a strike is possible: below two per cent the palette
 * fades out entirely, so the legend's zero is honest without painting a halo around every
 * member that wandered.
 */
const STRIKE_PROBABILITY_PALETTE: FieldPalette = {
  key: STRIKE_PROBABILITY_KEY,
  field: null,
  source: 'ensemble',
  labelKey: 'field.strikeProbability',
  units: '%',
  min: 0,
  max: 100,
  stops: [
    { value: 0, color: [42, 74, 155] },
    { value: 10, color: [40, 132, 184] },
    { value: 25, color: [66, 176, 166] },
    { value: 50, color: [233, 202, 77] },
    { value: 75, color: [235, 138, 52] },
    { value: 100, color: [191, 39, 63] },
  ],
  transparentBelow: 2,
  ticks: [0, 25, 50, 75, 100],
  maskBelow: null,
  maskBand: 0,
  alphaCurve: 'smooth',
  rampKey: 'probability',
  solidColor: null,
}

/**
 * Divergence at the four outflow/inflow levels.
 *
 * Signed and transparent at zero: the map is showing where air leaves the storm
 * aloft and where it converges into it below, not a speed. Teal is convergence
 * (negative divergence, the low-level inflow side) and red is divergence (the
 * upper-level outflow side). The scale is fixed rather than fitted to each run,
 * so two hours and two storms can be compared without translating colours.
 *
 * The upper levels use +/-120. The first +/-30 scale saturated the active
 * tropics, and the +/-60 replacement still painted the strongest jet and outflow
 * cores as one flat block of deep red: on the preview run the 200 hPa field
 * reaches about 170, so the reader could see that something was strong but not
 * where it was strongest. Doubling the ceiling and keeping six steps on each
 * side gives the cores room to separate while ordinary +/-20-40 signals stay in
 * the pale middle of the ramp.
 *
 * 850 hPa keeps +/-60. Its convergence ring is weaker than an upper-level jet
 * (the same run's tropical 95th percentile is about 37 against 57 at 200 hPa),
 * so the upper-level ceiling would wash the low-level inflow out almost
 * completely. The scale is still fixed per level, which is what lets two hours
 * or two storms be compared without translating colours.
 *
 * The colours are the height layers' teal/red anomaly ramps rather than a fresh
 * blue-to-orange pair. The basemap's sea is a dark navy, and the old deep blue
 * cool end disappeared into it over open water; the height ramp was already
 * chosen to keep a cool trough visible against exactly that background.
 */
const DIVERGENCE_LIMITS: Record<string, number> = {
  div150: 120,
  div200: 120,
  div250: 120,
  div850: 60,
}

const DIVERGENCE_TICKS: Record<string, number[]> = {
  div150: [-120, -60, -30, 0, 30, 60, 120],
  div200: [-120, -60, -30, 0, 30, 60, 120],
  div250: [-120, -60, -30, 0, 30, 60, 120],
  div850: [-60, -30, -12, 0, 12, 30, 60],
}

const buildDivergencePalette = (key: string): FieldPalette => {
  const limit = DIVERGENCE_LIMITS[key] ?? 120
  const cool = HEIGHT_COOL_RAMP.map(([fraction, color]) => ({
    value: fraction === 0 ? 0 : -limit * fraction,
    color,
  })).reverse()
  const warm = HEIGHT_WARM_RAMP.slice(1).map(([fraction, color]) => ({
    value: limit * fraction,
    color,
  }))
  const fade = key === 'div850' ? 14 : 24
  return {
    key,
    field: null,
    source: 'flow',
    labelKey: `field.${key}`,
    units: '10\u207b\u2076 s\u207b\u00b9',
    // The vertical bar is only 36px wide, so the full unit was clipped to
    // "10^-6 ...". The slash form is the same quantity in less width.
    legendUnits: '10\u207b\u2076/s',
    min: -limit,
    max: limit,
    stops: [...cool, ...warm],
    transparentBelow: null,
    ticks: DIVERGENCE_TICKS[key] ?? [-120, -60, -30, 0, 30, 60, 120],
    maskBelow: null,
    maskBand: 0,
    alphaCurve: 'smooth',
    // Transparent around zero, then rising with distance from it. The wider
    // upper-level ramp needs a wider band, or its pale near-zero colours would
    // be opaque and wash out the map; 850 keeps the tighter band that made its
    // weaker ring visible in the first place.
    alphaCenter: 0,
    alphaInner: 1.5,
    alphaFadeLow: fade,
    alphaFadeHigh: fade,
    legendLowKey: 'divergence.convergence',
    legendHighKey: 'divergence.divergence',
    rampKey: 'divergence',
    solidColor: null,
  }
}

const FIELD_PALETTES: Record<string, FieldPalette> = {
  wind: WIND_PALETTE,
  [STRIKE_PROBABILITY_KEY]: STRIKE_PROBABILITY_PALETTE,
  // 500 hPa is present before a manifest arrives so the picker has its first height
  // layer. It is the same anomaly palette the registered level gets; this is a starting
  // state, not a second scale.
  gh500: buildHeightPalette('gh500', HEIGHT_LEVELS.gh500),
    steer_lo: steeringSpeedPaletteFor('steer_lo'),
    steer_mid: steeringSpeedPaletteFor('steer_mid'),
    steer_deep: steeringSpeedPaletteFor('steer_deep'),
    div150: buildDivergencePalette('div150'),
    div200: buildDivergencePalette('div200'),
    div250: buildDivergencePalette('div250'),
    div850: buildDivergencePalette('div850'),
  }

// Keys whose palette came from a run manifest. The built-in 500 hPa palette is a
// fallback for a run published before the manifest carried display metadata, and
// must lose to real data when that data arrives.
const MANIFEST_PALETTES = new Set<string>()

/** Drop palettes registered from a previous manifest before registering the next one. */
export const resetManifestPalettes = (): void => {
  for (const key of MANIFEST_PALETTES) delete FIELD_PALETTES[key]
  MANIFEST_PALETTES.clear()
}

/**
 * Register a published level, scaling its ramp from the manifest's own range.
 *
 * This overwrites a built-in fallback but not an earlier registration. Skipping any
 * key already present looked harmless and was not: it meant the hand-written 500 hPa
 * palette silently outranked the published one forever, so 500 hPa kept a stale
 * threshold, band and tick set that no longer matched its own run.
 */
export const registerFieldDisplay = (key: string, display: FieldDisplay): void => {
  if (MANIFEST_PALETTES.has(key)) return
  // The height layers are the product's fixed scales, not the run's current extent. The
  // manifest publishes a narrow ridge ribbon for these fields; the layer is now a fixed
  // height-anomaly colour scale, so the reader can compare one hour with the next. The
  // published display is ignored for the five levels the
  // product defines; an unlisted height still falls through to the manifest's own ramp.
  const height = HEIGHT_LEVELS[key]
  if (height) {
    FIELD_PALETTES[key] = buildHeightPalette(key, height)
    MANIFEST_PALETTES.add(key)
    return
  }
  // The product's fixed scales for pressure, rain, cloud and vertical motion. They
  // are not the run's current extent: a scale that moved with each run would make two
  // frames impossible to compare, which is the whole point of an animation.
  const fixed = fixedPaletteFor(key)
  if (fixed) {
    FIELD_PALETTES[key] = fixed
    MANIFEST_PALETTES.add(key)
    return
  }
  // Dispatch on the published ramp kind, not on whether a threshold is present.
  // Inferring the ramp from the mask handed a thresholded field the orange ridge
  // ramp the moment it was given one, regardless of what quantity it measured.
  const ramp = display.ramp ? SCALED_RAMPS[display.ramp] : undefined
  // The published units, not the ramp's. A ramp is a set of colours and its own units
  // are only ever a guess about what kind of quantity it was drawn for, so preferring
  // them had rain reading in m/s, temperature in °C and both total water and specific
  // humidity in kg/m2. Two different quantities cannot share a unit label and still be
  // told apart by the reader.
  const units = display.units ?? ramp?.units ?? ''
  if (ramp) {
    const palette = buildScaledPalette(key, display, ramp.stops, units, display.ramp!)
    // Temperature gets a label at every colour boundary; the published three-label
    // set left most of the thermal ramp unlabelled.
    if (display.ramp === 'thermal') {
      palette.ticks = thermalTicks(display.min, display.max)
    }
    FIELD_PALETTES[key] = palette
  } else {
    FIELD_PALETTES[key] = buildGeopotentialPalette(key, display)
  }
  MANIFEST_PALETTES.add(key)
}

/**
 * The palette for a steering layer: the speed of the band the lines are drawn from.
 *
 * The layer used to shade geopotential height behind contours while its travelling dashes came from
 * the wind, which is two quantities in one picture with nothing saying so. It draws one field now,
 * so the shading is that field too and a colour means a speed.
 */
export const steeringPalette = (key: string): FieldPalette => fieldPalette(key)

export const fieldPalettes = (): FieldPalette[] => Object.values(FIELD_PALETTES)

export const fieldPalette = (key: string): FieldPalette =>
  FIELD_PALETTES[key] ?? WIND_PALETTE

/** Apply a runtime mask override, leaving a palette without a mask untouched. */
export const fieldPaletteWithMask = (
  key: string,
  maskBelow: number | null,
  maskBand: number,
): FieldPalette => {
  const base = fieldPalette(key)
  if (maskBelow === null || base.maskBelow === null) return base
  if (maskBelow === base.maskBelow && maskBand === base.maskBand) return base
  return { ...base, maskBelow, maskBand }
}

export const paletteSupportsMask = (key: string) => fieldPalette(key).maskBelow !== null

export const isWindColorScale = (id: string): boolean =>
  WIND_COLOR_SCALES.some((scale) => scale.id === id)

/**
 * The same wind palette on a different colour scale.
 *
 * Only wind has a selectable scale, so an unknown id or a non-wind key returns the
 * palette untouched rather than throwing: a stale value in localStorage should cost
 * the reader their chosen scale, not the map.
 */
export const withWindColorScale = (spec: FieldPalette, scaleId: string): FieldPalette => {
  // Anything measured in kilometres an hour, which is now both the wind and the steering bands.
  if (spec.key !== 'wind' && spec.source !== 'steering') return spec
  const scale = WIND_COLOR_SCALES.find((candidate) => candidate.id === scaleId)
  if (!scale || scale.id === spec.rampKey) return spec
  return { ...spec, stops: scale.stops, rampKey: scale.id }
}

const smoothstep = (t: number) => {
  const c = Math.min(1, Math.max(0, t))
  return c * c * (3 - 2 * c)
}

export const fieldColor = (spec: FieldPalette, value: number): [number, number, number] => {
  const bounded = clampNumber(value, spec.min, spec.max)
  let lower = spec.stops[0]
  let upper = spec.stops[spec.stops.length - 1]
  for (let index = 0; index < spec.stops.length - 1; index += 1) {
    if (bounded <= spec.stops[index + 1].value) {
      lower = spec.stops[index]
      upper = spec.stops[index + 1]
      break
    }
  }
  const span = upper.value - lower.value
  const alpha = span === 0 ? 0 : (bounded - lower.value) / span
  return [
    interpolateChannel(lower.color[0], upper.color[0], alpha),
    interpolateChannel(lower.color[1], upper.color[1], alpha),
    interpolateChannel(lower.color[2], upper.color[2], alpha),
  ]
}

export const fieldAlpha = (spec: FieldPalette, value: number) => {
  if (!Number.isFinite(value)) return 0
  if (spec.alphaCenter !== undefined && spec.alphaCenter !== null) {
    // A signed anomaly: transparent around the ordinary value, then rising with distance
    // from it. The band is where the reader has no feature to see, and clearing it is what
    // lets a ridge and a trough stand out from the field between them.
    const inner = Math.max(0, spec.alphaInner ?? 0)
    const fade = Math.max(
      1e-6,
      value < spec.alphaCenter
        ? spec.alphaFadeLow ?? spec.alphaFade ?? 1
        : spec.alphaFadeHigh ?? spec.alphaFade ?? 1,
    )
    const distance = Math.abs(value - spec.alphaCenter)
    return Math.round(smoothstep((distance - inner) / fade) * 255)
  }
  if (spec.transparentBelow !== null) {
    if (value <= spec.transparentBelow) return 0
    const span = spec.max - spec.transparentBelow
    const normalized = clampNumber((value - spec.transparentBelow) / span, 0, 1)
    // 0.35, not a square root.
    //
    // A square root is severe on the light ocean basemap: 20 km/h lands at 0.36 alpha,
    // so four tenths of the pixel is still the sea and the ramp colour is only a wash
    // on it. Measured against that sea, everything from 10 to 41 km/h sat within 14 to
    // 23 luminance units of the background — present, but not readable. A flatter curve
    // lifts every band: 32/31/26/17/50/97/114 for the same seven speeds.
    //
    // The cost is that light wind is no longer nearly transparent, so the bathymetry
    // under a calm sea shows through less than it did. The two are easy to trade off
    // against because they are both about the same pixels.
    return Math.round(normalized ** 0.35 * 255)
  }
  if (spec.maskBelow !== null) {
    const band = Math.max(1e-6, spec.maskBand)
    const position = (value - spec.maskBelow) / band
    return Math.round(
      (spec.alphaCurve === 'power' ? clampNumber(position, 0, 1) ** ALPHA_POWER
                                   : smoothstep(position)) * 255,
    )
  }
  return 255
}

export interface LegendTick {
  value: number
  /** Percentage from the low end of the gradient to the high end. */
  position: number
  /** True for the live ridge mask threshold, which outranks a palette tick. */
  isThreshold: boolean
}

/** One label's height in the 11px legend type, including its line box. */
const LEGEND_LABEL_HEIGHT_PX = 13
/** Breathing room so two labels do not touch, in pixels. */
const LEGEND_LABEL_GAP_PX = 2

/**
 * Place labels by value down a vertical gradient, low at the top and high at the bottom.
 *
 * The bar is the axis. A label's centre is its value's position, then clamped by half a
 * label height so the first and last numbers sit on the colour rather than overhanging the
 * ends. The threshold is placed first and a palette tick that would collide with it is
 * dropped, because the threshold reflects what is on screen right now while the palette
 * tick is static.
 */
export const layoutVerticalLegendTicks = (
  values: readonly number[],
  min: number,
  max: number,
  barHeightPx: number,
  thresholdValue: number | null,
): LegendTick[] => {
  const span = Math.max(1e-6, max - min)
  const position = (value: number) => ((value - min) / span) * 100
  // Half a label plus a pixel, so the text box itself rather than only its centre stays
  // inside the colour at the two ends.
  const halfHeight = LEGEND_LABEL_HEIGHT_PX / 2 + 1
  // Without a measured bar there is nothing to clamp or collide against, so every tick is
  // kept and positioned purely by value.
  const measurable = barHeightPx > 0
  const kept: LegendTick[] = []

  const placeable = (value: number, isThreshold: boolean) => {
    const centrePercent = position(value)
    if (measurable) {
      const collides = kept.some((other) => {
        const centreGap = (Math.abs(other.position - centrePercent) / 100) * barHeightPx
        return centreGap < LEGEND_LABEL_HEIGHT_PX + LEGEND_LABEL_GAP_PX
      })
      if (collides) return
    }
    const top =
      measurable
        ? (Math.min(
            Math.max((centrePercent / 100) * barHeightPx, halfHeight),
            Math.max(halfHeight, barHeightPx - halfHeight),
          ) /
            barHeightPx) *
          100
        : centrePercent
    kept.push({ value, position: top, isThreshold })
  }

  // Order is the priority order. The threshold reflects what is on screen now and the two
  // ends define the scale, so a colliding mid-scale tick is what gives way.
  if (thresholdValue !== null && values.includes(thresholdValue)) {
    placeable(thresholdValue, true)
  }
  for (const value of values) {
    if (value === thresholdValue) continue
    if (value === min) placeable(value, false)
  }
  for (const value of values) {
    if (value === thresholdValue || value === min) continue
    if (value === max) placeable(value, false)
  }
  for (const value of values) {
    if (value === thresholdValue || value === min || value === max) continue
    placeable(value, false)
  }
  return kept.sort((a, b) => a.position - b.position)
}

/**
 * Whether the gradient's low end is drawn fully transparent.
 *
 * A single-hue ramp masked at the bottom is an opacity ramp: the colour is the same all
 * the way up and only the alpha changes. The legend's unit header is filled with the low
 * end of that gradient, so it has to be transparent too -- and the legend needs to know,
 * because a transparent block has no edge of its own to draw against the map.
 */
export const fieldGradientStartsTransparent = (
  spec: FieldPalette,
): spec is FieldPalette & { solidColor: [number, number, number]; maskBelow: number } =>
  spec.solidColor !== null && spec.maskBelow !== null

/**
 * Whether the gradient is transparent around a middle value rather than only at its low
 * end. The height anomalies use this so the legend shows the same empty band the map does.
 */
export const fieldGradientHasTransparentMiddle = (spec: FieldPalette): boolean =>
  spec.alphaCenter !== undefined && spec.alphaCenter !== null

export const fieldGradientCss = (
  spec: FieldPalette,
  minValue: number = spec.min,
  maxValue: number = spec.max,
) => {
  const min = Math.min(minValue, maxValue)
  const max = Math.max(minValue, maxValue)
  // A single-hue layer has no colour ramp to draw. Its bar is the opacity ramp,
  // so the legend shows what the layer actually varies: transparent at the
  // threshold, opaque at the top of the band.
  if (fieldGradientStartsTransparent(spec)) {
    const [red, green, blue] = spec.solidColor
    return `linear-gradient(180deg, rgba(${red}, ${green}, ${blue}, 0) 0%, rgba(${red}, ${green}, ${blue}, 1) 100%)`
  }
  if (fieldGradientHasTransparentMiddle(spec)) {
    // Sample the same colour and alpha functions the raster uses. Drawing only the palette
    // stops would show an opaque middle, because the transparency is a separate function
    // of the value; the bar's whole job here is to show that band.
    const steps = 24
    const range = Math.max(1e-6, max - min)
    const values = new Set<number>()
    for (let index = 0; index <= steps; index += 1) {
      values.add(min + (range * index) / steps)
    }
    // The transparent band can sit anywhere on an asymmetric scale, and a 24-step sample
    // can miss its exact centre. Add the centre and both edges so the bar has the same
    // empty band as the map.
    const centre = spec.alphaCenter ?? 0
    const inner = Math.max(0, spec.alphaInner ?? 0)
    values.add(centre)
    values.add(centre - inner)
    values.add(centre + inner)
    const cssStops = [...values]
      .filter((value) => value >= min && value <= max)
      .sort((left, right) => left - right)
      .map((value) => {
        const [red, green, blue] = fieldColor(spec, value)
        const alpha = fieldAlpha(spec, value) / 255
        const position = ((value - min) / range) * 100
        return `rgba(${red}, ${green}, ${blue}, ${alpha.toFixed(3)}) ${position.toFixed(2)}%`
      })
    return `linear-gradient(180deg, ${cssStops.join(', ')})`
  }
  const span = Math.max(1e-6, max - min)
  const stops = spec.stops
    .filter((stop) => stop.value >= min && stop.value <= max)
    .map((stop) => ({ value: stop.value, color: stop.color }))
  // Give both ends a colour even when the published stops do not reach the range. The
  // unit header uses the low-end colour, so the two must be the same pixel.
  if (stops.length === 0 || stops[0].value > min) {
    stops.unshift({ value: min, color: fieldColor(spec, min) })
  }
  if (stops[stops.length - 1].value < max) {
    stops.push({ value: max, color: fieldColor(spec, max) })
  }
  const cssStops = stops.map(({ value, color }) => {
    const position = ((value - min) / span) * 100
    return `rgb(${color[0]}, ${color[1]}, ${color[2]}) ${position.toFixed(2)}%`
  })
  return `linear-gradient(180deg, ${cssStops.join(', ')})`
}

// windSpeedColor, paletteCss and windSpeedAlpha used to sit here as a second,
// hand-rolled copy of the ramp lookup, a third of the gradient builder and the wind
// alpha curve. None of them had a caller: fieldColor, fieldGradientCss and
// fieldAlpha do the same work from the palette. They went when the wind ramp became
// selectable, because a copy that reads a fixed set of stops would have kept drawing
// the original HKO scale no matter which scale the reader had chosen, and the legend
// would have quietly disagreed with the map.


export interface HeatmapPixels {
  width: number
  height: number
  data: Uint8ClampedArray
}

// Colour lookup table, built once. Mapping speed to RGBA per pixel per frame is
// the expensive part of the heatmap; doing it through a table keeps a full
// 512x256 repaint at roughly 1ms, which is what makes it affordable to rebuild
// the heatmap on every animation frame instead of cross-fading two images.
const LUT_STEPS = 4096

/**
 * The value range the lookup table is sampled over.
 *
 * For a masked palette this is the ramp, not the field. The 500 hPa field spans
 * 4587-5943 gpm while its ramp is 5904-5932, so sampling the whole field would
 * spend all but 4% of the table on values the layer never draws and leave about
 * 170 steps for the part that is visible, which bands at native resolution. Wind
 * has no mask and keeps its own domain.
 */
export const rampDomain = (spec: FieldPalette): [number, number] => {
  if (spec.maskBelow === null) return [spec.min, spec.max]
  return [spec.maskBelow, spec.maskBelow + Math.max(1e-6, spec.maskBand)]
}

const buildColorLut = (spec: FieldPalette) => {
  const table = new Uint8ClampedArray(LUT_STEPS * 4)
  const [domainMin, domainMax] = rampDomain(spec)
  for (let index = 0; index < LUT_STEPS; index += 1) {
    const value = domainMin + (index / (LUT_STEPS - 1)) * (domainMax - domainMin)
    const [red, green, blue] = fieldColor(spec, value)
    const at = index * 4
    table[at] = red
    table[at + 1] = green
    table[at + 2] = blue
    table[at + 3] = fieldAlpha(spec, value)
  }
  return table
}

// Everything the baked table depends on is part of the lookup key. The mask is in it
// because otherwise moving the threshold slider would keep serving a table built for
// the previous one, and the ramp is in it for the same reason: a field can have more
// than one ramp, and serving the previous scale's table after a switch would leave
// the map showing one scale while the legend shows another.
//
// The alpha curve belongs in it for the same reason and was left out: the table bakes
// alpha as well as colour, so a field whose curve changed between two runs would be
// painted with the previous run's brightness while its legend read from the new one. The
// anomaly band is in it for the same reason: it is a hole baked into the table.
export const lutKey = (spec: FieldPalette) =>
  `${spec.key}|${spec.rampKey}|${spec.alphaCurve}|${spec.maskBelow ?? 'none'}|${spec.maskBand}` +
  `|${spec.alphaCenter ?? 'none'}|${spec.alphaInner ?? 0}|${spec.alphaFade ?? 0}` +
  `|${spec.alphaFadeLow ?? 0}|${spec.alphaFadeHigh ?? 0}`
const LUT_CACHE = new Map<string, Uint8ClampedArray>()
const colorLut = (spec: FieldPalette) => {
  const key = lutKey(spec)
  const cached = LUT_CACHE.get(key)
  if (cached) return cached
  const table = buildColorLut(spec)
  LUT_CACHE.set(key, table)
  return table
}

// Scratch space for the blend, reused every frame to avoid per-tick allocation.
const blendScratch = new Float32Array(HEATMAP_WIDTH * HEATMAP_HEIGHT)

const paintField = (
  values: Float32Array,
  data: Uint8ClampedArray,
  count: number,
  spec: FieldPalette,
) => {
  const lut = colorLut(spec)
  const [domainMin, domainMax] = rampDomain(spec)
  const span = Math.max(1e-6, domainMax - domainMin)
  const scale = (LUT_STEPS - 1) / span
  for (let index = 0; index < count; index += 1) {
    const value = values[index]
    const to = index * 4
    if (!Number.isFinite(value)) {
      // Missing stays missing. Mapping it to index 0 was harmless while every field
      // was masked, because the low end of a masked ramp is transparent anyway. An
      // unmasked field has an opaque low end, so sea surface temperature drew its land
      // mask as the coldest water on the map.
      data[to] = 0
      data[to + 1] = 0
      data[to + 2] = 0
      data[to + 3] = 0
      continue
    }
    // Values outside the ramp clamp to its ends, which is what makes a crest below
    // the threshold fully transparent and one above the ramp fully opaque.
    const clamped =
      value <= domainMin
        ? 0
        : value >= domainMax
          ? LUT_STEPS - 1
          : ((value - domainMin) * scale) | 0
    const from = clamped * 4
    data[to] = lut[from]
    data[to + 1] = lut[from + 1]
    data[to + 2] = lut[from + 2]
    data[to + 3] = lut[from + 3]
  }
}

/**
 * Replace a sampled field with its departure from the zonal mean at each latitude.
 *
 * A row of the raster is one latitude and spans the full 360 degrees, so the mean of the
 * row is the zonal mean there. Missing cells are skipped, and a row with no finite values
 * stays missing. The operation is on the raster the map paints rather than on the source
 * field, so it costs one pass over the cached grid and needs no published anomaly product.
 */
export const removeZonalMean = (
  grid: Float32Array,
  width: number,
  height: number,
): void => {
  for (let row = 0; row < height; row += 1) {
    const start = row * width
    let total = 0
    let count = 0
    for (let column = 0; column < width; column += 1) {
      const value = grid[start + column]
      if (!Number.isFinite(value)) continue
      total += value
      count += 1
    }
    if (count === 0) continue
    const mean = total / count
    for (let column = 0; column < width; column += 1) {
      const index = start + column
      if (Number.isFinite(grid[index])) grid[index] -= mean
    }
  }
}

/**
 * Per-pixel value of one palette for one forecast offset. Cached per offset.
 *
 * A height palette returns anomalies, not absolute heights: the row mean is subtracted
 * here, before the grid is cached and painted, while contours and the probe keep reading
 * the absolute field through their own sampler.
 */
/**
 * A light [1, 2, 1] smoothing pass for the noisier scalar fields.
 *
 * Humidity, rain and cloud are sampled at the native 0.25-degree grid, and their small
 * scale structure is what makes the alpha-masked raster look like a staircase when a
 * reader zooms in. One separable pass removes the single-cell spikes without erasing
 * rainbands or cloud streets. Missing values are skipped rather than treated as zero, so
 * coastlines and a field's genuine gaps stay gaps.
 */
const smoothHeatmapGrid = (
  values: Float32Array,
  width: number,
  height: number,
): Float32Array => {
  const horizontal = new Float32Array(values.length)
  for (let row = 0; row < height; row += 1) {
    const start = row * width
    for (let column = 0; column < width; column += 1) {
      let total = 0
      let weight = 0
      for (const [offset, tap] of [[-1, 1], [0, 2], [1, 1]] as const) {
        const source = start + ((column + offset + width) % width)
        const value = values[source]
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
  return smoothed
}

const SMOOTHED_HEATMAP_FIELDS = /^(?:q925|q700|q500|tcw|tp|cp|tp6h|cp6h|tcc|lcc|mcc|hcc)$/

/**
 * The flow shading arrives on a 0.5-degree grid while the raster is 1440x721,
 * about 0.25 degrees per pixel. The sampler is cubic, which removes the gradient
 * crease at a cell edge; one light pass over the raster then removes the
 * remaining stair-step without the extra blur that washed out the 850 hPa ring.
 */
const FLOW_HEATMAP_FIELDS = /^div(?:150|200|250|850)$/

export const createFieldGrid = (
  spec: FieldPalette,
  sample: (longitude: number, latitude: number, offsetHours: number) => number,
  offsetHours: number,
  width = HEATMAP_WIDTH,
  height = HEATMAP_HEIGHT,
): Float32Array => {
  const speeds = new Float32Array(width * height)
  const topWorldY = latitudeToWorldY(HEATMAP_LATITUDE_LIMIT)
  const bottomWorldY = latitudeToWorldY(-HEATMAP_LATITUDE_LIMIT)
  for (let row = 0; row < height; row += 1) {
    const worldY = topWorldY + (bottomWorldY - topWorldY) * ((row + 0.5) / height)
    const latitude = worldYToLatitude(worldY)
    for (let column = 0; column < width; column += 1) {
      const longitude = -180 + ((column + 0.5) / width) * 360
      speeds[row * width + column] = sample(longitude, latitude, offsetHours)
    }
  }
  if (spec.source === 'height') removeZonalMean(speeds, width, height)
  if (FLOW_HEATMAP_FIELDS.test(spec.key)) {
    return smoothHeatmapGrid(speeds, width, height)
  }
  return SMOOTHED_HEATMAP_FIELDS.test(spec.key)
    ? smoothHeatmapGrid(speeds, width, height)
    : speeds
}

/**
 * Blend two speed fields and colourise in one pass, into a caller-owned buffer.
 *
 * The blend happens in speed space rather than between two rendered images, so
 * the palette stays a function of the interpolated wind speed: a 50/50 mix of a
 * calm and a severe frame yields the colour of the average speed, not the
 * average of a blue and a red pixel. Rebuilding a single image per frame also
 * removes the frame-boundary handoff entirely, which is where the one-frame
 * flashes came from.
 */
export interface FieldGridWarp {
  alignment: WindAlignment
}

const sampleGridAt = (
  grid: Float32Array,
  longitude: number,
  latitude: number,
  width: number,
  height: number,
): number => {
  const topWorldY = latitudeToWorldY(HEATMAP_LATITUDE_LIMIT)
  const bottomWorldY = latitudeToWorldY(-HEATMAP_LATITUDE_LIMIT)
  const wrapped = ((longitude + 180) % 360 + 360) % 360 - 180
  const x = ((wrapped + 180) / 360) * width - 0.5
  const worldY = latitudeToWorldY(latitude)
  const y = ((worldY - topWorldY) / (bottomWorldY - topWorldY)) * height - 0.5
  const x0 = Math.floor(x)
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(y)))
  const x1 = ((x0 + 1) % width + width) % width
  const y1 = Math.min(height - 1, y0 + 1)
  const tx = x - Math.floor(x)
  const ty = y - Math.floor(y)
  const xa = ((x0 % width) + width) % width
  const corners = [
    { value: grid[y0 * width + xa], weight: (1 - tx) * (1 - ty) },
    { value: grid[y0 * width + x1], weight: tx * (1 - ty) },
    { value: grid[y1 * width + xa], weight: (1 - tx) * ty },
    { value: grid[y1 * width + x1], weight: tx * ty },
  ]
  let total = 0
  let weight = 0
  for (const corner of corners) {
    if (!Number.isFinite(corner.value)) continue
    total += corner.value * corner.weight
    weight += corner.weight
  }
  return weight > 0 ? total / weight : Number.NaN
}

/**
 * Blend two speed fields and colourise in one pass, into a caller-owned buffer.
 *
 * The blend happens in speed space rather than between two rendered images, so
 * the palette stays a function of the interpolated wind speed: a 50/50 mix of a
 * calm and a severe frame yields the colour of the average speed, not the
 * average of a blue and a red pixel. Rebuilding a single image per frame also
 * removes the frame-boundary handoff entirely, which is where the one-frame
 * flashes came from.
 *
 * `warp` aligns the selected storm's vortex before the blend. Without it, a storm
 * moving farther than its eyewall in six hours appears twice, once from each frame.
 */
export const blendFieldGrids = (
  from: Float32Array,
  to: Float32Array,
  mix: number,
  width: number,
  height: number,
  data: Uint8ClampedArray,
  spec: FieldPalette,
  warp: FieldGridWarp | null = null,
): HeatmapPixels => {
  const count = width * height
  const scratch = count <= blendScratch.length ? blendScratch : new Float32Array(count)
  const topWorldY = latitudeToWorldY(HEATMAP_LATITUDE_LIMIT)
  const bottomWorldY = latitudeToWorldY(-HEATMAP_LATITUDE_LIMIT)
  const activeWarp = warp && mix > 0 && mix < 1
  const centreLatitude = activeWarp && warp
    ? warp.alignment.lower.latitude +
      (warp.alignment.upper.latitude - warp.alignment.lower.latitude) * mix
    : 0
  const centreLongitude = activeWarp && warp
    ? ((warp.alignment.lower.longitude +
        ((((warp.alignment.upper.longitude - warp.alignment.lower.longitude + 540) % 360) - 180) * mix) +
        540) %
        360) -
      180
    : 0
  const outerLatitudeDegrees = activeWarp && warp
    ? warp.alignment.outerRadiusKm / 111.32
    : 0
  const longitudeScale = Math.max(0.2, Math.cos((centreLatitude * Math.PI) / 180))
  const outerLongitudeDegrees = activeWarp && warp
    ? warp.alignment.outerRadiusKm / (111.32 * longitudeScale)
    : 0
  for (let index = 0; index < count; index += 1) {
    let fromValue = from[index]
    let toValue = to[index]
    if (activeWarp && warp) {
      const row = Math.floor(index / width)
      const column = index - row * width
      const worldY = topWorldY + (bottomWorldY - topWorldY) * ((row + 0.5) / height)
      const latitude = worldYToLatitude(worldY)
      const longitude = -180 + ((column + 0.5) / width) * 360
      const deltaLongitude = ((longitude - centreLongitude + 540) % 360) - 180
      if (
        Math.abs(latitude - centreLatitude) <= outerLatitudeDegrees &&
        Math.abs(deltaLongitude) <= outerLongitudeDegrees
      ) {
        const coordinates = alignedSampleCoordinates(
          warp.alignment,
          longitude,
          latitude,
          mix,
        )
        if (coordinates.weight > 0) {
          fromValue = sampleGridAt(from, coordinates.from.longitude, coordinates.from.latitude, width, height)
          toValue = sampleGridAt(to, coordinates.to.longitude, coordinates.to.latitude, width, height)
        }
      }
    }
    scratch[index] = Number.isFinite(fromValue) && Number.isFinite(toValue)
      ? fromValue + (toValue - fromValue) * mix
      : Number.isFinite(fromValue)
        ? fromValue
        : toValue
  }
  paintField(scratch, data, count, spec)
  return { width, height, data }
}
