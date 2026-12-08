import { flowLevelOfField } from './flowLayers'
import { STRIKE_PROBABILITY_KEY } from './windHeatmap'

/**
 * The flag's figure for the layer on screen, sampled at a map point.
 *
 * One rule per layer kind, and each rule samples through the same sampler its renderer
 * used, so the figure is the number the colour under the pointer was chosen from:
 * - 10 m wind reports its speed, the magnitude the particles are advected by, in km/h.
 *   Direction lives in the animation rather than in a number pretending one scalar is
 *   the whole vector -- but speed alone is what the layer is titled, and a flag without
 *   a figure answers nothing.
 * - Strike probability reports the share of the ensemble that reaches the point, in per
 *   cent. It has no manifest field -- the value comes from the tracks -- so it is
 *   sampled through the raster the layer is painted from.
 * - Every other layer with a field reports that field's value (shear reports shear,
 *   humidity reports humidity), in the palette's own units.
 * - A layer with no field to sample (steering flow, whose bands ride in their own
 *   document rather than in frames) reports nothing rather than a neighbour's number.
 *
 * Null whenever there is nothing finite to say, which is how a point with no fetched
 * frame stays quiet instead of printing a stale figure.
 */
export interface ProbeFigureInput {
  longitude: number
  latitude: number
  offsetHours: number
  layerKey: string
  field: string | null
  sampleWind: (longitude: number, latitude: number, offsetHours: number) => {
    u: number
    v: number
  }
  sampleField: (name: string, longitude: number, latitude: number, offsetHours: number) => number
  /** The strike probability at a point, in per cent. Only the probability layer has one. */
  sampleProbability?: (longitude: number, latitude: number) => number
  /** Divergence at a point, in 10^-6 s^-1. Only the outflow/inflow layers have one. */
  sampleFlow?: (longitude: number, latitude: number, offsetHours: number) => number
}

export const probeFigureForLayer = ({
  longitude,
  latitude,
  offsetHours,
  layerKey,
  field,
  sampleWind,
  sampleField,
  sampleProbability,
  sampleFlow,
}: ProbeFigureInput): number | null => {
  if (layerKey === 'wind') {
    const wind = sampleWind(longitude, latitude, offsetHours)
    const speed = Math.hypot(wind.u, wind.v) * 3.6
    return Number.isFinite(speed) ? speed : null
  }
  if (layerKey === STRIKE_PROBABILITY_KEY) {
    if (!sampleProbability) return null
    const probability = sampleProbability(longitude, latitude)
    return Number.isFinite(probability) ? probability : null
  }
  if (flowLevelOfField(layerKey) !== null) {
    if (!sampleFlow) return null
    const divergence = sampleFlow(longitude, latitude, offsetHours)
    return Number.isFinite(divergence) ? divergence : null
  }
  if (!field) return null
  const value = sampleField(field, longitude, latitude, offsetHours)
  return Number.isFinite(value) ? value : null
}
