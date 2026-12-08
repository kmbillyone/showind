import { flowLevelOfField } from './flowLayers'

/**
 * One place for how each family of map layer is drawn.
 *
 * The particle overlay and the streamline layer are independent of the painted field, so
 * their settings used to live at two call sites in `WindMap`: the opening renderer setup
 * and the effect that follows a layer change. A density changed in one place and not the
 * other is exactly how a layer ends up with particles in dev and none in production, or
 * with two different densities depending on whether the layer was the first one opened.
 *
 * This table is the contract:
 *
 * | family      | examples                  | particles | density | streamlines | arrows |
 * |-------------|---------------------------|-----------|---------|-------------|--------|
 * | field       | wind, gh500, rain, sst    | yes       | 1.00    | no          | no     |
 * | flow        | div150/200/250/850        | yes       | 0.35    | yes         | yes    |
 * | steering    | steer_lo/mid/deep         | yes       | 0.50    | yes         | yes    |
 * | observation | satellite, radar, tracks  | no        | 0.00    | no          | no     |
 *
 * The flow and steering layers keep a reduced particle field because their streamlines are
 * the primary reading; the field family keeps the reader's full particle density. The
 * densities are multipliers, not counts, so changing the particle target or the viewport
 * does not require touching this table.
 */
export type LayerFamily = 'field' | 'flow' | 'steering' | 'observation'

export interface LayerPresentation {
  family: LayerFamily
  /** Whether the 10 m wind particle overlay runs for this layer. */
  particlesVisible: boolean
  /** Multiplier on the viewport's particle target. */
  particleDensityScale: number
  /** Whether the layer draws steering/flow streamlines. */
  streamlines: boolean
  /** Whether those streamlines carry the fixed direction arrows. */
  arrows: boolean
}

const PRESENTATIONS: Record<LayerFamily, LayerPresentation> = {
  field: {
    family: 'field',
    particlesVisible: true,
    particleDensityScale: 1,
    streamlines: false,
    arrows: false,
  },
  flow: {
    family: 'flow',
    particlesVisible: true,
    particleDensityScale: 0.35,
    streamlines: true,
    arrows: true,
  },
  steering: {
    family: 'steering',
    particlesVisible: true,
    particleDensityScale: 0.5,
    streamlines: true,
    arrows: true,
  },
  observation: {
    family: 'observation',
    particlesVisible: false,
    particleDensityScale: 0,
    streamlines: false,
    arrows: false,
  },
}

/** The family a field key belongs to, without needing the map to know its field data. */
export const layerFamilyFor = (
  fieldKey: string | null | undefined,
  observationMode = false,
): LayerFamily => {
  if (!fieldKey || observationMode) return 'observation'
  if (fieldKey === 'forecast-tracks') return 'observation'
  if (fieldKey.startsWith('sat:') || fieldKey.startsWith('radar:')) return 'observation'
  if (flowLevelOfField(fieldKey) !== null) return 'flow'
  if (fieldKey.startsWith('steer_')) return 'steering'
  return 'field'
}

/** The presentation settings for a layer. */
export const layerPresentationFor = (
  fieldKey: string | null | undefined,
  observationMode = false,
): LayerPresentation => PRESENTATIONS[layerFamilyFor(fieldKey, observationMode)]

/** The table itself, for tests and for a future settings screen. */
export const LAYER_PRESENTATIONS = PRESENTATIONS
