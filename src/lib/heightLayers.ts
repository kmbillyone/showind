import type { FieldPalette, PaletteStop } from './windHeatmap'

/**
 * The geopotential height layers' fixed anomaly colour scales.
 *
 * The absolute contour ranges, intervals and the 5880 gpm ridge reference are published by
 * `pipeline/contours.py`; the map draws that geometry directly. This module owns the colour
 * scale, which is a presentation of the same field: `z - zonal_mean(z)` on a fixed per-level
 * range. A trough is teal, a ridge is red, and the ordinary height for the latitude is
 * transparent. The zonal mean is what separates the subtropical ridge from the tropical belt;
 * a fixed absolute neutral would paint the whole tropics red and hide the ridge. Teal rather
 * than blue keeps the troughs distinct from the navy sea underneath them.
 *
 * The probe still reports an absolute height. The colour is the departure from the latitude's
 * mean, not the height itself.
 */
export interface HeightAnomalySpec {
  /** Bottom of the colour scale, in geopotential metres anomaly. */
  min: number
  /** Top of the colour scale, in geopotential metres anomaly. */
  max: number
  /** The values the legend prints. */
  ticks: number[]
  /** Fully transparent within this distance of zero, in geopotential metres. */
  neutral: number
  /**
   * Distance below zero over which alpha rises to full. The trough side is normally
   * wider than the ridge side because a trough is deeper than a ridge is high.
   */
  fadeLow: number
  /** Distance above zero over which alpha rises to full. */
  fadeHigh: number
}

export interface HeightLevelSpec {
  /** The fixed colour scale for the height anomaly. */
  anomaly: HeightAnomalySpec
}

/**
 * The fixed anomaly scales for the height layers.
 *
 * The absolute contour ranges, intervals and the 5880 gpm ridge reference live in
 * `pipeline/contours.py`, which publishes the geometry the map draws. The colours are a
 * presentation of the same field and are computed in the browser.
 */
export const HEIGHT_LEVELS: Record<string, HeightLevelSpec> = {
  gh850: {
    anomaly: {
      min: -220,
      max: 120,
      ticks: [-220, -110, 0, 60, 120],
      neutral: 10,
      fadeLow: 210,
      fadeHigh: 90,
    },
  },
  gh700: {
    anomaly: {
      min: -250,
      max: 100,
      ticks: [-250, -125, 0, 50, 100],
      neutral: 10,
      fadeLow: 240,
      fadeHigh: 90,
    },
  },
  gh500: {
    anomaly: {
      // The trough side is much wider than the ridge side: on the 2026-10-26 run the
      // western Pacific trough reached -350 gpm while the subtropical ridge was +50.
      min: -300,
      max: 120,
      ticks: [-300, -150, 0, 60, 120],
      neutral: 5,
      fadeLow: 295,
      fadeHigh: 75,
    },
  },
  gh300: {
    anomaly: {
      min: -450,
      max: 180,
      ticks: [-450, -225, 0, 90, 180],
      neutral: 10,
      fadeLow: 440,
      fadeHigh: 170,
    },
  },
  gh250: {
    anomaly: {
      min: -450,
      max: 200,
      ticks: [-450, -225, 0, 100, 200],
      neutral: 10,
      fadeLow: 440,
      fadeHigh: 190,
    },
  },
}

/**
 * Teal for a trough, red for a ridge, pale in the middle. Each side has six steps from
 * the transparent centre to a dark extreme, so a broad trough or ridge is a graded field
 * rather than one flat block of colour. The lightness progression also keeps the ramp
 * readable in greyscale; the middle is fully transparent on the map, so the white stop
 * exists mainly for the legend.
 *
 * The fractions are distances from zero toward the end of that side. The two sides do not
 * share a scale: a trough is normally deeper than a ridge is high, and forcing both into
 * the same range was what flattened the trough half of the map.
 *
 * Teal rather than the conventional blue is deliberate. The basemap's sea is a dark navy,
 * so a blue trough disappears into it exactly when the reader is looking for a trough over
 * open water. The teal keeps the cool end of the scale while separating it from the sea.
 */
export const HEIGHT_COOL_RAMP: [number, [number, number, number]][] = [
  // Pale near the zonal mean, then a bright turquoise that separates from the sea, then a
  // deep teal at the strongest troughs.
  [0, [247, 247, 247]],
  [0.2, [210, 245, 242]],
  [0.4, [130, 220, 215]],
  [0.6, [45, 180, 180]],
  [0.8, [0, 135, 145]],
  [1, [0, 80, 95]],
]

export const HEIGHT_WARM_RAMP: [number, [number, number, number]][] = [
  [0, [247, 247, 247]],
  [0.2, [250, 200, 190]],
  [0.4, [240, 140, 125]],
  [0.6, [210, 65, 60]],
  [0.8, [170, 25, 40]],
  [1, [110, 10, 25]],
]

export const buildHeightPalette = (
  key: string,
  spec: HeightLevelSpec,
): FieldPalette => {
  const cool: PaletteStop[] = HEIGHT_COOL_RAMP.map(([fraction, color]) => ({
    // `min * 0` is -0, which is not the same value as 0 to a strict comparison and
    // would make the centre stop and the ticks disagree about where zero is.
    value: fraction === 0 ? 0 : spec.anomaly.min * fraction,
    color,
  })).reverse()
  const warm: PaletteStop[] = HEIGHT_WARM_RAMP.slice(1).map(([fraction, color]) => ({
    value: spec.anomaly.max * fraction,
    color,
  }))
  const stops = [...cool, ...warm]
  return {
    key,
    field: key,
    labelKey: `field.${key}`,
    // The field and the probe are absolute height; only the colour is an anomaly. Keeping
    // `units` absolute is what lets the probe label the number it samples, while the
    // legend prints the delta through `legendUnits`.
    units: 'gpm',
    legendUnits: 'Δgpm',
    source: 'height',
    min: spec.anomaly.min,
    max: spec.anomaly.max,
    stops,
    // The colour is meaningful everywhere, but it fades to nothing at the zonal mean
    // rather than at the bottom of the field. `alphaCenter` carries that band.
    transparentBelow: null,
    ticks: spec.anomaly.ticks,
    maskBelow: null,
    maskBand: 0,
    alphaCurve: 'smooth',
    alphaCenter: 0,
    alphaInner: spec.anomaly.neutral,
    alphaFadeLow: spec.anomaly.fadeLow,
    alphaFadeHigh: spec.anomaly.fadeHigh,
    rampKey: 'height-anomaly',
    solidColor: null,
  }
}
