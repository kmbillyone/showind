/**
 * The ensemble tracks the strike-probability layer is computed from.
 *
 * One document per run, published beside `tracks.json`, carrying every system the
 * ensemble develops and one series per member that develops it. A point is
 * `[offsetHours, longitude, latitude]`, the analysis first: the valid time is the run
 * time plus the offset, and repeating a timestamp on tens of thousands of points would
 * be most of the file.
 *
 * `ensembleSize` is the size of the whole ensemble, not the length of a storm's member
 * list. A system only some members develop carries only those members, and the chance
 * of it reaching a place is still out of the whole ensemble -- a storm four members
 * develop is not certain just because those four agree with each other.
 */

export type EnsemblePoint = [number, number, number]

export interface EnsembleMemberTrack {
  /** The ensemble member's own number, the same one every message uses. */
  number: number
  /** 0 and 1 are the controls, 4 a perturbed member. Kept for the tooltip, not drawn. */
  type: number
  points: EnsemblePoint[]
}

export interface EnsembleStorm {
  id: string
  /**
   * The AIFS canonical id, when this document was published by a comparison model.
   *
   * The AIFS ensemble already uses the AIFS model id, so it has no need for this.
   * IFS ENS and GEFS number storms in their own feeds, and this is the join key that
   * survives a different basin prefix or number.
   */
  canonicalId?: string
  name?: string
  /** The last lead time any member reaches, in hours from the run time. */
  maxHour: number
  members: EnsembleMemberTrack[]
}

export interface EnsembleDocument {
  schemaVersion: number
  runTime: string
  ensembleSize: number
  storms: EnsembleStorm[]
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isMemberTrack = (value: unknown): value is EnsembleMemberTrack => {
  if (!value || typeof value !== 'object') return false
  const member = value as Partial<EnsembleMemberTrack>
  return (
    Number.isInteger(member.number) &&
    (member.number ?? 0) > 0 &&
    typeof member.type === 'number' &&
    Array.isArray(member.points) &&
    member.points.every(
      (point) =>
        Array.isArray(point) &&
        point.length === 3 &&
        point.every(isFiniteNumber),
    )
  )
}

const isStorm = (value: unknown): value is EnsembleStorm => {
  if (!value || typeof value !== 'object') return false
  const storm = value as Partial<EnsembleStorm>
  return (
    typeof storm.id === 'string' &&
    storm.id.length > 0 &&
    (storm.canonicalId === undefined || typeof storm.canonicalId === 'string') &&
    (storm.name === undefined || typeof storm.name === 'string') &&
    isFiniteNumber(storm.maxHour) &&
    Array.isArray(storm.members) &&
    storm.members.every(isMemberTrack)
  )
}

/**
 * Whether a fetched document is one this app can draw.
 *
 * Deliberately shallow on the numbers: a document with a point out of range draws a
 * line to nowhere, but refusing the whole layer because one member has a stray value
 * would hide the other fifty-one. The shape is what has to be right, because that is
 * what the reader indexes into.
 */
export const isEnsembleDocument = (value: unknown): value is EnsembleDocument => {
  if (!value || typeof value !== 'object') return false
  const document = value as Partial<EnsembleDocument>
  return (
    document.schemaVersion === 1 &&
    typeof document.runTime === 'string' &&
    Number.isInteger(document.ensembleSize) &&
    (document.ensembleSize ?? 0) > 0 &&
    Array.isArray(document.storms) &&
    document.storms.every(isStorm)
  )
}

/**
 * The selected storm's series, or null when this document has none for it.
 *
 * The AIFS document is keyed by the AIFS model id. Comparison documents carry the
 * canonical id as well, because GEFS and IFS may number the same cyclone differently.
 * Both are accepted so one helper serves both kinds of document.
 */
export const ensembleStorm = (
  document: EnsembleDocument | null | undefined,
  id: string | null | undefined,
  canonicalId?: string | null,
): EnsembleStorm | null => {
  if (!document) return null
  const ids = [id, canonicalId].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  )
  if (ids.length === 0) return null
  return (
    document.storms.find(
      (storm) =>
        ids.includes(storm.id) ||
        (storm.canonicalId !== undefined && ids.includes(storm.canonicalId)),
    ) ?? null
  )
}

/**
 * The world copy an ensemble storm's tracks belong to.
 *
 * A storm that crosses the antimeridian is written as 179 and then -179. A line drawn
 * through those two raw values is a chord across the whole map, and the same sequence
 * in the probability raster would put a smear on the far side of the world. One shift
 * for the whole storm moves every negative longitude into the same window as the
 * positives, so every member line and the raster agree about which copy the storm is in.
 *
 * The shift is all-or-nothing rather than per segment: a member that never crosses the
 * seam still belongs beside the members that do, or the spaghetti would be split between
 * two copies of the world.
 */
export const ensembleLongitudeShift = (storm: EnsembleStorm): number => {
  let west = Number.POSITIVE_INFINITY
  let east = Number.NEGATIVE_INFINITY
  for (const member of storm.members) {
    for (const [, longitude] of member.points) {
      if (!Number.isFinite(longitude)) continue
      if (longitude < west) west = longitude
      if (longitude > east) east = longitude
    }
  }
  return east - west > 180 ? 360 : 0
}

export const shiftEnsembleLongitude = (longitude: number, shift: number): number =>
  shift !== 0 && longitude < 0 ? longitude + shift : longitude

/**
 * Every member's line as one GeoJSON collection, for the spaghetti layer.
 *
 * One feature per member rather than one per storm: the layer's whole point is that
 * the disagreement between members is visible as separate lines, and merging them
 * into a single path would draw the same jumble without saying how many forecasts
 * it stands for.
 *
 * The longitudes are shifted as a storm, not folded point by point. A member crossing
 * the antimeridian would otherwise draw a horizontal line from 179 to -179 across
 * nearly the whole earth -- the line is a sequence, not a set of independent places.
 */
export const ensembleMemberGeoJson = (storm: EnsembleStorm | null) => {
  const shift = storm ? ensembleLongitudeShift(storm) : 0
  return {
    type: 'FeatureCollection' as const,
    features: (storm?.members ?? [])
      .filter((member) => member.points.length >= 2)
      .map((member) => ({
        type: 'Feature' as const,
        properties: { member: member.number, ensembleType: member.type },
        geometry: {
          type: 'LineString' as const,
          coordinates: member.points.map(([, longitude, latitude]) => [
            shiftEnsembleLongitude(longitude, shift),
            latitude,
          ]),
        },
      })),
  }
}
