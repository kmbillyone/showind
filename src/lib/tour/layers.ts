import type { Language } from '../i18n'
import { translate } from '../i18n'
import { fieldDisplayName } from '../fieldGroups'
import { fieldPalette, STRIKE_PROBABILITY_KEY } from '../windHeatmap'
import type { TourLayerId, TourLayerRequest } from './types'

/**
 * The bridge between the tour's concept layers and the map the app actually has.
 *
 * The reference design names layers by what they mean ("wind", "rain", "steering").
 * The app has one primary field at a time plus several overlays, so the registry
 * chooses the first available field in the slide's requested order and treats the rest
 * as chips or unavailable entries. Keeping that choice here means the generator never
 * has to know a manifest field key, and a future renderer can widen the same contract.
 */
interface TourLayerDefinition {
  id: TourLayerId
  kind: 'field' | 'overlay' | 'satellite' | 'annotation'
  fieldKey?: string
  satelliteProductId?: string
  labelKey?: string
}

const LAYERS: Record<TourLayerId, TourLayerDefinition> = {
  wind10m: { id: 'wind10m', kind: 'field', fieldKey: 'wind' },
  rain6h: { id: 'rain6h', kind: 'field', fieldKey: 'tp6h' },
  rainTotal: { id: 'rainTotal', kind: 'field', fieldKey: 'tp' },
  steering500: { id: 'steering500', kind: 'field', fieldKey: 'steer_mid' },
  height500: { id: 'height500', kind: 'field', fieldKey: 'gh500' },
  outflowHigh: { id: 'outflowHigh', kind: 'field', fieldKey: 'div200' },
  inflowLow: { id: 'inflowLow', kind: 'field', fieldKey: 'div850' },
  shear: { id: 'shear', kind: 'field', fieldKey: 'shear200to850' },
  sst: { id: 'sst', kind: 'field', fieldKey: 'sst' },
  humidity: { id: 'humidity', kind: 'field', fieldKey: 'q925' },
  pressure: { id: 'pressure', kind: 'field', fieldKey: 'msl' },
  probability: {
    id: 'probability',
    kind: 'field',
    fieldKey: STRIKE_PROBABILITY_KEY,
  },
  satelliteIR: {
    id: 'satelliteIR',
    kind: 'satellite',
    satelliteProductId: 'himawari-ir',
    labelKey: 'tour.layer.satellite',
  },
  track: { id: 'track', kind: 'overlay', labelKey: 'tour.layer.track' },
  memberTracks: {
    id: 'memberTracks',
    kind: 'overlay',
    labelKey: 'tour.layer.memberTracks',
  },
  hkDistance: {
    id: 'hkDistance',
    kind: 'annotation',
    labelKey: 'tour.layer.hkDistance',
  },
}

export interface TourChip {
  id: TourLayerId
  label: string
  active: boolean
  disabled: boolean
  reason?: string
}

export interface ResolvedTourScene {
  primaryField: string | null
  satelliteProductId: string | null
  showTrack: boolean
  showMemberTracks: boolean
  showHkDistance: boolean
  chips: TourChip[]
  unavailable: TourLayerId[]
}

const fieldAvailable = (
  fieldKey: string,
  availableFields: readonly string[],
  hasEnsemble: boolean,
): boolean => {
  if (fieldKey === STRIKE_PROBABILITY_KEY) return hasEnsemble
  if (fieldKey === 'wind') return true
  if (availableFields.includes(fieldKey)) return true
  const field = fieldPalette(fieldKey).field
  return field !== null && availableFields.includes(field)
}

const labelFor = (id: TourLayerId, language: Language): string => {
  const definition = LAYERS[id]
  if (definition.fieldKey) {
    const t = (key: string, params?: Record<string, string | number>) =>
      translate(language, key, params)
    const palette = fieldPalette(definition.fieldKey)
    // A run without a field never registers its palette. The fallback palette is wind,
    // which would label a missing rain chip as "10 m wind"; use the field's own name in
    // that case instead of a group-aware name built from the wrong group.
    return palette.key === definition.fieldKey
      ? fieldDisplayName(definition.fieldKey, t)
      : translate(language, `field.${definition.fieldKey}`)
  }
  return definition.labelKey ? translate(language, definition.labelKey) : id
}

export const resolveTourScene = (
  requested: readonly TourLayerRequest[],
  availableConcepts: ReadonlySet<TourLayerId>,
  availableFields: readonly string[],
  hasEnsemble: boolean,
  language: Language,
  options: {
    hide?: readonly TourLayerId[]
    showExtra?: readonly TourLayerId[]
    satelliteProductId?: string | null
  } = {},
): ResolvedTourScene => {
  const hidden = new Set(options.hide ?? [])
  const allIds: TourLayerId[] = []
  const append = (id: TourLayerId) => {
    if (allIds.includes(id)) return
    allIds.push(id)
  }
  for (const id of options.showExtra ?? []) append(id)
  for (const request of requested) append(request.id)
  append('track')
  const ids = allIds.filter((id) => !hidden.has(id))

  const unavailable: TourLayerId[] = []
  let primaryField: string | null = null
  let satelliteProductId: string | null = null
  let primaryKind: 'field' | 'satellite' | null = null
  const conceptAvailable = (id: TourLayerId): boolean => {
    const definition = LAYERS[id]
    if (definition.kind !== 'field') return false
    // Steering and flow composites are synthetic: their palette has no manifest field,
    // and the published document is what makes them available.
    if (id === 'steering500' || id === 'outflowHigh' || id === 'inflowLow') {
      return availableConcepts.has(id)
    }
    return definition.fieldKey !== undefined
      ? fieldAvailable(definition.fieldKey, availableFields, hasEnsemble)
      : false
  }
  // The first available primary in the slide's own order wins. A satellite slide puts
  // satelliteIR first and falls through to wind only when the product is unavailable.
  for (const id of ids) {
    const definition = LAYERS[id]
    if (definition.kind === 'field' && definition.fieldKey) {
      if (conceptAvailable(id)) {
        primaryField = definition.fieldKey
        primaryKind = 'field'
        break
      }
      unavailable.push(id)
    } else if (definition.kind === 'satellite') {
      const productId = options.satelliteProductId ?? definition.satelliteProductId
      if (availableConcepts.has(id) && productId) {
        satelliteProductId = productId
        primaryKind = 'satellite'
        break
      }
      unavailable.push(id)
    }
  }

  const chips: TourChip[] = allIds.map((id) => {
    const definition = LAYERS[id]
    const available =
      definition.kind === 'field'
        ? definition.fieldKey !== undefined && conceptAvailable(id)
        : definition.kind === 'satellite'
          ? availableConcepts.has('satelliteIR')
          : availableConcepts.has(id)
    const isActive =
      (definition.kind === 'field' &&
        primaryKind === 'field' &&
        definition.fieldKey === primaryField) ||
      (definition.kind === 'overlay' &&
        ((id === 'track' && available && ids.includes('track')) ||
          (id === 'memberTracks' && available && ids.includes('memberTracks')))) ||
      (definition.kind === 'annotation' && available && ids.includes('hkDistance')) ||
      (definition.kind === 'satellite' && available && primaryKind === 'satellite')
    return {
      id,
      label: labelFor(id, language),
      active: Boolean(isActive),
      disabled: !available,
      ...(available ? {} : { reason: translate(language, 'tour.layer.unavailable') }),
    }
  })

  return {
    primaryField,
    satelliteProductId,
    showTrack: ids.includes('track'),
    showMemberTracks: ids.includes('memberTracks'),
    showHkDistance: ids.includes('hkDistance'),
    chips,
    unavailable,
  }
}

export const tourLayerLabel = (id: TourLayerId, language: Language): string =>
  labelFor(id, language)

export const tourLayerFieldKey = (id: TourLayerId): string | null =>
  LAYERS[id].fieldKey ?? null
