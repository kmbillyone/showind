/**
 * The four outflow/inflow layers and the pressure level each one reads.
 *
 * Kept in a module of its own rather than in `models.ts` or `WindMap.tsx`: the
 * picker, the model capability check, the probe and the map all need the same
 * mapping, and a second copy is how a layer ends up listed under one name and
 * drawn from another level.
 */
export const FLOW_LAYER_LEVELS: Record<string, number> = {
  div200: 200,
  div250: 250,
  div150: 150,
  div850: 850,
}

export const FLOW_LAYERS = Object.keys(FLOW_LAYER_LEVELS)

/** The pressure level a layer key draws, or null for every other layer. */
export const flowLevelOfField = (key: string | null | undefined): number | null => {
  if (!key) return null
  return FLOW_LAYER_LEVELS[key] ?? null
}

/** 200 first because it is the mainstream upper-level outflow layer. */
export const FLOW_LAYER_ORDER: Record<string, number> = {
  div200: 0,
  div250: 1,
  div150: 2,
  div850: 3,
}
