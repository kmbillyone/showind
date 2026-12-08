/**
 * Field-model discovery and per-layer capability rules.
 *
 * The map shows one field model at a time. A model is offered only when it publishes
 * every canonical field the selected layer needs; tracks and the advisory remain tied to
 * the primary AIFS run. The rules for synthetic layers live here because they have no
 * single manifest field: wind is `10u`+`10v`, steering needs level winds, and the strike
 * probability depends on ensemble tracks rather than on the field model.
 */

import { flowLevelOfField } from './flowLayers'
import { fieldPalette, STRIKE_PROBABILITY_KEY } from './windHeatmap'
import {
  fieldModelPreviewAvailable,
  manifestUrl,
  previewFieldManifestUrl,
} from './forecast'

export const MODELS_URL =
  import.meta.env.VITE_MODELS_URL ||
  (import.meta.env.DEV
    ? '/models.json'
    : 'https://winddata.littleai.space/models.json')

export const SURFACE_FIELDS = ['msl', '10u', '10v', '2t', 'tp', 'tp6h'] as const

/**
 * Fields the AIFS publisher carries. The production index reports this list; the local
 * fallback needs it too, otherwise layers introduced only by the AIGFS trial would look
 * available for AIFS simply because the fallback used to mean "every known field".
 */
export const AIFS_FIELDS = [
  ...SURFACE_FIELDS,
  'sst', 'cp', 'cp6h', '2d', 'tcw', 'tcc', 'lcc', 'mcc', 'hcc',
  'gh850', 'gh700', 'gh500', 'gh300', 'gh250',
  't925', 't850', 't700', 'q925', 'q700', 'q500',
  'w850', 'w500', 'w300', 'w700', 'wind100',
] as const

/** AIGFS pressure levels that have a palette and a layer in the map. */
export const PRESSURE_FIELDS = [
  'gh925', 'gh850', 'gh700', 'gh500', 'gh300', 'gh250',
  't925', 't850', 't700', 't500', 't300', 't250', 't200', 't150', 't100',
  'q925', 'q700', 'q500',
  'u925', 'u850', 'u700', 'u500', 'u300', 'u250', 'u200',
  'v925', 'v850', 'v700', 'v500', 'v300', 'v250', 'v200',
  'w925', 'w850', 'w700', 'w500', 'w300',
] as const

export const AIGFS_FULL_FIELDS = [...SURFACE_FIELDS, ...PRESSURE_FIELDS] as const

/** Derived products the AIGFS trial will publish once its deterministic track is attached. */
export const AIGFS_DERIVED_LAYERS = [
  'shear200to850',
  'shear200to500',
  'shear850to925',
  'steer_lo',
  'steer_mid',
  'steer_deep',
  'ridges',
  'troughs',
  'contours',
] as const

export interface FieldModel {
  id: string
  name: string
  shortLabel: string
  provider: string
  fieldsLatest: string
  /** Canonical fields; null means the primary model supports every known layer. */
  fields: readonly string[] | null
  /** Derived layers; null means every derived product is available. */
  derived: readonly string[] | null
  runTime?: string
  /** When the model's latest field index was published. */
  updatedAt?: string
  hasFields: boolean
}

const shortLabel = (id: string, name: string): string => {
  if (id === 'aifs') return 'AIFS'
  if (id === 'aigfs') return 'AIGFS'
  return name.replace(/^ECMWF\s+/i, '').replace(/^NOAA\s+/i, '').slice(0, 9)
}

export const fallbackFieldModels = (): FieldModel[] => {
  const models: FieldModel[] = [
    {
      id: 'aifs',
      name: 'ECMWF AIFS Single',
      shortLabel: 'AIFS',
      provider: 'ECMWF',
      fieldsLatest: manifestUrl(),
      fields: AIFS_FIELDS,
      derived: null,
      hasFields: true,
    },
  ]
  const trial = previewFieldManifestUrl('aigfs')
  if (fieldModelPreviewAvailable() && trial) {
    models.push({
      id: 'aigfs',
      name: 'NOAA AIGFS',
      shortLabel: 'AIGFS',
      provider: 'NOAA/NCEP',
      fieldsLatest: trial,
      fields: AIGFS_FULL_FIELDS,
      derived: AIGFS_DERIVED_LAYERS,
      hasFields: true,
    })
  }
  return models
}

const resolveAgainst = (value: string, base: string): string => {
  try {
    return new URL(value, new URL(base, window.location.href)).toString()
  } catch {
    return value
  }
}

const toFieldModel = (value: unknown, modelsUrl: string): FieldModel | null => {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>
  if (typeof entry.id !== 'string' || typeof entry.name !== 'string') return null
  if (entry.hasFields !== true || typeof entry.fieldsLatest !== 'string') return null
  const capabilities = entry.capabilities
  const fields =
    capabilities && typeof capabilities === 'object' &&
    Array.isArray((capabilities as { fields?: unknown }).fields) &&
    (capabilities as { fields: unknown[] }).fields.every((field) => typeof field === 'string')
      ? ((capabilities as { fields: string[] }).fields.length > 0
          ? (capabilities as { fields: string[] }).fields
          : null)
      : null
  const derivedValue =
    capabilities && typeof capabilities === 'object'
      ? (capabilities as { derived?: unknown }).derived
      : undefined
  const derived =
    Array.isArray(derivedValue) && derivedValue.every((layer) => typeof layer === 'string')
      ? (derivedValue as string[])
      : null
  return {
    id: entry.id,
    name: entry.name,
    shortLabel: shortLabel(entry.id, entry.name),
    provider: typeof entry.provider === 'string' ? entry.provider : 'Unknown provider',
    fieldsLatest: resolveAgainst(entry.fieldsLatest, modelsUrl),
    fields,
    derived,
    runTime: typeof entry.fieldsRunTime === 'string' ? entry.fieldsRunTime : undefined,
    updatedAt: typeof entry.fieldsUpdatedAt === 'string' ? entry.fieldsUpdatedAt : undefined,
    hasFields: true,
  }
}

/**
 * Load the public model index, then merge the local AIGFS trial in development.
 *
 * The trial is not in the production index until it is promoted, so merging it here is
 * what lets the preview use the same visible selector as a production model. A production
 * build without an explicit trial URL has no trial entry.
 */
export const loadFieldModels = async (): Promise<FieldModel[]> => {
  const fallback = fallbackFieldModels()
  try {
    const response = await fetch(MODELS_URL)
    if (!response.ok) return fallback
    const value = await response.json()
    const entries = value && typeof value === 'object' && Array.isArray((value as { models?: unknown }).models)
      ? ((value as { models: unknown[] }).models)
      : []
    const models = entries
      .map((entry) => toFieldModel(entry, MODELS_URL))
      .filter((entry): entry is FieldModel => entry !== null)
    const trial = previewFieldManifestUrl('aigfs')
    if (fieldModelPreviewAvailable() && trial) {
      const index = models.findIndex((model) => model.id === 'aigfs')
      const trialModel: FieldModel = {
        id: 'aigfs',
        name: 'NOAA AIGFS',
        shortLabel: 'AIGFS',
        provider: 'NOAA/NCEP',
        fieldsLatest: trial,
        fields: AIGFS_FULL_FIELDS,
        derived: AIGFS_DERIVED_LAYERS,
        hasFields: true,
      }
      if (index >= 0) models[index] = trialModel
      else models.push(trialModel)
    }
    if (!models.some((model) => model.id === 'aifs')) {
      models.unshift(fallback[0])
    }
    if (models.length === 0) return fallback
    return models
  } catch {
    return fallback
  }
}

/** Layers with no field-model dependency. */
export const isModelAgnosticLayer = (key: string): boolean =>
  key === STRIKE_PROBABILITY_KEY ||
  key === 'strikeProbability' ||
  key === 'ensemble' ||
  key === 'forecastTracks'

const SYNTHETIC_REQUIREMENTS: Record<string, readonly string[]> = {
  wind: ['10u', '10v'],
  steer_lo: ['u925', 'v925', 'u850', 'v850', 'u700', 'v700'],
  steer_mid: ['u850', 'v850', 'u700', 'v700', 'u500', 'v500'],
  steer_deep: ['u850', 'v850', 'u500', 'v500', 'u300', 'v300', 'u200', 'v200'],
  shear200to850: ['u200', 'v200', 'u850', 'v850'],
  shear200to500: ['u200', 'v200', 'u500', 'v500'],
  shear850to925: ['u925', 'v925', 'u850', 'v850'],
}

/**
 * Synthetic layers that need a precomputed product rather than a raw level field.
 * `wind` is deliberately absent: it is drawn directly from the published 10 m wind.
 */
const DERIVED_LAYERS = new Set([
  'steer_lo',
  'steer_mid',
  'steer_deep',
  'shear200to850',
  'shear200to500',
  'shear850to925',
  'ridges',
  'troughs',
  'contours',
])

/**
 * Fixed layer keys and their manifest fields.
 *
 * `fieldPalette` only knows built-in palettes until a run registers its optional levels.
 * The capability check must not depend on that registration order: an AIGFS-only load
 * would otherwise decide that MSLP or rain were unknown, exactly when the disabled-layer
 * explanation is needed.
 */
const FIXED_FIELD_KEYS: Record<string, string> = {
  msl: 'msl',
  tp: 'tp',
  tp6h: 'tp6h',
  cp: 'cp',
  cp6h: 'cp6h',
  '2t': '2t',
  '2d': '2d',
  sst: 'sst',
  skt: 'skt',
  tcw: 'tcw',
  tcc: 'tcc',
  lcc: 'lcc',
  mcc: 'mcc',
  hcc: 'hcc',
  wind100: 'wind100',
}

/** The canonical fields a layer needs, or null when the layer is model-agnostic. */
export const layerFields = (key: string): readonly string[] | null => {
  if (flowLevelOfField(key) !== null) return null
  if (isModelAgnosticLayer(key)) return null
  const synthetic = SYNTHETIC_REQUIREMENTS[key]
  if (synthetic) return synthetic
  const fixed = FIXED_FIELD_KEYS[key]
  if (fixed) return [fixed]
  // Height, temperature, humidity, vertical motion and wind levels are named after the
  // canonical field they draw.
  if (/^(?:gh|t|q|w|u|v)\d+$/.test(key)) return [key]
  const palette = fieldPalette(key)
  return palette.field ? [palette.field] : null
}

export const modelSupportsLayer = (model: FieldModel, key: string): boolean => {
  // The divergence layers are a flow-document capability, not a published
  // raster field. AIFS is the only model that writes that document for now;
  // AIGFS gets the layers when its own flow product ships.
  if (flowLevelOfField(key) !== null) return model.id === 'aifs'
  const required = layerFields(key)
  if (required === null) return false
  if (DERIVED_LAYERS.has(key)) {
    // A published derived product is its own capability. Its raw inputs are internal
    // to the pipeline and need not appear in the model's published field list.
    if (model.derived !== null) return model.derived.includes(key)
    return true
  }
  if (model.fields === null) return true
  return required.every((field) => model.fields?.includes(field))
}

export const modelsForLayer = (models: readonly FieldModel[], key: string): FieldModel[] => {
  if (isModelAgnosticLayer(key)) return []
  return models.filter((model) => modelSupportsLayer(model, key))
}

export const fieldModelById = (
  models: readonly FieldModel[],
  id: string | null | undefined,
): FieldModel | undefined => models.find((model) => model.id === id)

const readStoredModel = (): string | null => {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem('knowind.fieldModel')
  } catch {
    return null
  }
}

export const initialFieldModelId = (): string => {
  if (typeof window === 'undefined') return 'aifs'
  const params = new URLSearchParams(window.location.search)
  return (params.get('model') || params.get('field') || readStoredModel() || 'aifs').toLowerCase()
}

export const rememberFieldModel = (id: string): void => {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem('knowind.fieldModel', id)
  } catch {
    // A browser with storage disabled still gets the URL update below.
  }
  const url = new URL(window.location.href)
  if (id === 'aifs') {
    url.searchParams.delete('model')
    url.searchParams.delete('field')
  } else {
    url.searchParams.set('model', id)
    url.searchParams.delete('field')
  }
  window.history.replaceState(null, '', url.toString())
}
