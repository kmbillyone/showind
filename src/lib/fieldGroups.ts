import {
  FLOW_LAYER_ORDER,
  flowLevelOfField,
} from './flowLayers'
import { fieldPalette, fieldPalettes, type FieldPalette } from './windHeatmap'

/**
 * How the selectable fields are grouped in the layer picker.
 *
 * A flat list of eight similar labels did not say what kind of quantity each was,
 * and "850 hPa" reads as a height in one entry and a depth in the other. The groups
 * are derived from the field name rather than listed, so adding a level needs no
 * change here.
 */
export interface FieldGroup {
  key: string
  labelKey: string
  /**
   * Groups that share a column in the picker.
   *
   * The upper- and low-level flow layers are two families but one narrow column:
   * listing them side by side made the popup wider without making either easier
   * to read, and their short pressure labels fit under one heading stack.
   */
  column?: string
  members: (palettes: FieldPalette[]) => FieldPalette[]
  /**
   * Sort key. Without it the order is whatever the manifest and the built-in
   * fallbacks happen to register in, which listed the heights as 500, 850, 700,
   * 300, 250.
   */
  rank?: (palette: FieldPalette) => number
  /**
   * The group holds one field that already names itself.
   *
   * The picker still draws the group heading -- a list of one is still a group, and
   * the headings are what make the surface layers read as their own sections -- but
   * the selected name is the item alone rather than "Pressure (Mean sea level
   * pressure)". The probability is deliberately not one of these: its item now names
   * the ensemble product, but the group is still what says it is a track product.
   */
  standalone?: boolean
}

/**
 * Pressure level a palette name refers to, or undefined if it has none.
 *
 * Environmental shear is written upper-to-lower, `shear200to850`, so its case is
 * matched first; a leading-letter pattern would read the 200 as the level and sort
 * every shear product above every pressure field.
 */
const levelOf = (key: string): number | undefined => {
  const shear = /^shear\d+to(\d+)$/.exec(key)
  if (shear) return Number(shear[1])
  // gh500, t925, q500, w300, and any other level named after its parameter.
  const levelled = /^([a-z]+)(\d+)$/.exec(key)
  return levelled ? Number(levelled[2]) : undefined
}

/** Deepest level first, which is the order these are conventionally listed in. */
const deepestFirst = (palette: FieldPalette) => -(levelOf(palette.key) ?? 0)

const isWind = (palette: FieldPalette) =>
    // A speed palette carries no manifest field, which is exactly what told the groups it was
    // synthetic wind. Without this the steering bands appear under wind as well as under
    // steering, and a reader finds the same layer in two places. The ensemble probability is
    // synthetic too and is not a wind layer; it has its own group.
    palette.field === null &&
    palette.source !== 'steering' &&
    palette.source !== 'ensemble' &&
    palette.source !== 'flow'
  // The three steering composites. Named by key rather than by the height they shade,
  // because `isHeight` already claims anything matching gh<digits> and these shade a
  // height while being something else.
  const isSteering = (palette: FieldPalette) => palette.key.startsWith('steer_')
const isEnsemble = (palette: FieldPalette) => palette.source === 'ensemble'
const isHeight = (palette: FieldPalette) => /^gh\d+$/.test(palette.key)
const isShear = (palette: FieldPalette) => palette.key.startsWith('shear')
// Environmental shear is the only shear family. The order is primary, secondary,
// then low-level: the reader choosing a strength tool meets the conventional deep
// layer first.
const SHEAR_ORDER: Record<string, number> = {
  shear200to850: 0,
  shear200to500: 1,
  shear850to925: 2,
}
const byShearOrder = (a: FieldPalette, b: FieldPalette) =>
  (SHEAR_ORDER[a.key] ?? 9) - (SHEAR_ORDER[b.key] ?? 9) || byDepth(a, b)
const isSst = (palette: FieldPalette) => palette.key === 'sst'
const isPressure = (palette: FieldPalette) => palette.key === 'msl'
// The 6-hour windows count as rain alongside the totals: they are the same quantity
// over a shorter interval, and a group that split them would put a layer in the picker
// that no group listed.
const isRain = (palette: FieldPalette) =>
  palette.key === 'tp' || palette.key === 'cp' ||
  palette.key === 'tp6h' || palette.key === 'cp6h'
const isTemperature = (palette: FieldPalette) =>
  /^t\d+$/.test(palette.key) || palette.key === '2t' || palette.key === '2d' || isSst(palette)
const isHumidity = (palette: FieldPalette) =>
  /^q\d+$/.test(palette.key) || palette.key === 'tcw'
const isCloud = (palette: FieldPalette) =>
  palette.key === 'tcc' || palette.key === 'lcc' || palette.key === 'mcc' || palette.key === 'hcc'
const isVerticalMotion = (palette: FieldPalette) => /^w\d+$/.test(palette.key)

// Rank is what orders the groups, so the order within the rain group is set by the
// sort on its members rather than by this.
const RAIN_ORDER: Record<string, number> = { tp6h: 0, cp6h: 1, tp: 2, cp: 3 }

// Total first, then the layers from the bottom up. Without an order the cloud fields
// arrived in whatever order the manifest registered them, which put High before Low and
// made the shortened items look shuffled.
const CLOUD_ORDER: Record<string, number> = { tcc: 0, lcc: 1, mcc: 2, hcc: 3 }

const STEERING_ORDER: Record<string, number> = { steer_lo: 0, steer_mid: 1, steer_deep: 2 }

const byFlowOrder = (a: FieldPalette, b: FieldPalette) =>
  (FLOW_LAYER_ORDER[a.key] ?? 9) - (FLOW_LAYER_ORDER[b.key] ?? 9)

const byRainOrder = (a: FieldPalette, b: FieldPalette) =>
  (RAIN_ORDER[a.key] ?? 9) - (RAIN_ORDER[b.key] ?? 9)

const byDepth = (a: FieldPalette, b: FieldPalette) => -(levelOf(a.key) ?? 0) + (levelOf(b.key) ?? 0)

export const FIELD_GROUPS: FieldGroup[] = [
  {
    key: 'wind',
    // The heading is the family name, but the selected layer keeps its own name.
    labelKey: 'group.wind',
    members: (palettes) => palettes.filter(isWind),
    standalone: true,
  },
  {
    // Above the heights, because a reader who opens a steering composite has usually just
    // been looking at a height and wants the same picture with the flow drawn on it.
    key: 'steering',
    labelKey: 'group.steering',
    members: (palettes) => palettes.filter(isSteering),
    // Shallow band first, then deeper. It is the order a cyclone is usually steered
    // through, and it matches the advisory's own ordering of the three.
    rank: (palette) => STEERING_ORDER[palette.key] ?? 9,
  },
  {
    key: 'height',
    labelKey: 'group.height',
    members: (palettes) => palettes.filter(isHeight).sort(byDepth),
    rank: deepestFirst,
  },
  {
    key: 'shear',
    labelKey: 'group.shear',
    members: (palettes) => palettes.filter(isShear).sort(byShearOrder),
    rank: deepestFirst,
  },
  {
    // Upper-level outflow. 200 hPa is the mainstream level; 150 and 250 are
    // advanced alternatives. The signed shading and the streamlines are one field.
    key: 'outflowHigh',
    labelKey: 'group.outflowHigh',
    column: 'outflow',
    members: (palettes) =>
      palettes
        .filter((palette) => {
          const level = flowLevelOfField(palette.key)
          return level !== null && level < 500
        })
        .sort(byFlowOrder),
    rank: (palette) => FLOW_LAYER_ORDER[palette.key] ?? 9,
  },
  {
    // Low-level inflow, the intake side of the same circuit. It shares the upper
    // group's picker column rather than opening a second wide section beside it.
    key: 'inflowLow',
    labelKey: 'group.inflowLow',
    column: 'outflow',
    members: (palettes) =>
      palettes
        .filter((palette) => {
          const level = flowLevelOfField(palette.key)
          return level !== null && level >= 500
        })
        .sort(byFlowOrder),
    rank: (palette) => FLOW_LAYER_ORDER[palette.key] ?? 9,
  },
  {
    // Mean sea level pressure. A surface field like sea surface temperature, but it
    // carries the cyclone centre rather than the fuel for one, so it sits before the
    // forecast fields. One field, listed plainly.
    key: 'pressure',
    labelKey: 'group.pressure',
    members: (palettes) => palettes.filter(isPressure),
    standalone: true,
  },
  // The twenty that arrived with the expanded model field set. Each group leads with
  // the quantity a reader opens it for: the level a tropical cyclone is shallow in
  // rather than the ones it is not, and total rather than a component of total.
  {
    key: 'rain',
    labelKey: 'group.rain',
    members: (palettes) => palettes.filter(isRain).sort(byRainOrder),
    // The window first, then the total. "How much fell in the last six hours" is what
    // a reader opens rain for; the running total is the companion view, not the
    // headline. Within each, total rain leads convective.
    rank: (palette) => RAIN_ORDER[palette.key] ?? 9,
  },
  {
    // Air temperature at pressure levels, plus the two-metre fields and the sea surface
    // temperature derived from skin temperature. The SST layer belongs here because it
    // answers the same "how warm is the environment" question as the air temperatures.
    key: 'temperature',
    labelKey: 'group.temperature',
    members: (palettes) => palettes.filter(isTemperature).sort(byDepth),
    rank: deepestFirst,
  },
  {
    key: 'humidity',
    labelKey: 'group.humidity',
    members: (palettes) => palettes.filter(isHumidity).sort(byDepth),
    rank: deepestFirst,
  },
  {
    key: 'verticalMotion',
    labelKey: 'group.verticalMotion',
    members: (palettes) => palettes.filter(isVerticalMotion).sort(byDepth),
    rank: deepestFirst,
  },
  {
    key: 'cloud',
    labelKey: 'group.cloud',
    members: (palettes) =>
      palettes
        .filter(isCloud)
        .sort((a, b) => (CLOUD_ORDER[a.key] ?? 9) - (CLOUD_ORDER[b.key] ?? 9)),
  },
  {
    // Last, because it is the layer the ensemble exists for and the one a reader
    // reaches for after choosing a storm. The App lists it only when the selected
    // storm has members; a probability with no storm is a blank map, not a layer
    // worth offering. Its one item is a radius, which needs the group around it.
    key: 'ensemble',
    labelKey: 'group.ensemble',
    members: (palettes) => palettes.filter(isEnsemble),
  },
]

/** The group a field is listed under, or null for a key no group claims. */
export const fieldGroupFor = (key: string): FieldGroup | null => {
  const palettes = fieldPalettes()
  return (
    FIELD_GROUPS.find((group) =>
      group.members(palettes).some((palette) => palette.key === key),
    ) ?? null
  )
}

/**
 * The selected layer's name, as the title and the probe show it.
 *
 * Group and item rather than one flat label: the dropdown says the group once, the
 * items are the qualifiers under it, and a reader who has chosen one is shown both --
 * "Forecast tracks (AIFS ensemble track probability)", "Steering flow (Low - 850-700
 * hPa)". A standalone field names itself and gets no parentheses.
 */
export const fieldDisplayName = (
  key: string,
  t: (key: string, params?: Record<string, string | number>) => string,
): string => {
  const palette = fieldPalette(key)
  const group = fieldGroupFor(key)
  if (!group || group.standalone) return t(palette.labelKey)
  return t('field.displayName', {
    group: t(group.labelKey),
    item: t(palette.labelKey),
  })
}
