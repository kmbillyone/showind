import type { Language } from './i18n'
import type { Advisory } from './advisory'
import type { TropicalStorm } from '../types/weather'
import { stormPointAtOffset } from './forecast'

/**
 * Choosing and labelling the cyclone the reader is looking at.
 *
 * Naming is not a formatting concern. A decoded AIFS track is an identifier and a set
 * of points, so a reader choosing between systems was choosing between 06L and 32W,
 * and the pipeline only knows a name for a basin while an agency is still tracking it.
 * So the code is always shown and a name, when one exists, is placed in front of it
 * rather than used instead of it.
 */

/** Hong Kong, the reference the opening view is framed on. */
const HONG_KONG = { longitude: 114.1694, latitude: 22.3193 }

/**
 * The scale every storm is looked at once the reader has picked one.
 *
 * A constant, not whatever the reader last had. Moving between cyclones is a comparison,
 * and a comparison needs the same ruler on both: inheriting the previous storm's zoom
 * meant a storm picked from a zoomed-out basin arrived at basin scale, where its
 * circulation is a dozen pixels, and the same storm picked again after a zoom in arrived
 * as a different size.
 *
 * Six is the level where the circulation is readable -- roughly 90 pixels to the degree,
 * so a 300km storm's disc is around 270px across -- and it is the same on a phone as on a
 * desktop, because a storm that changes size with the window is the same problem again.
 * The opening flight and the six-hour steps keep the reader's own scale; this applies only
 * where the reader has asked to go and look at a different storm.
 */
export const STORM_SELECT_ZOOM = 6

/**
 * The scale the recenter control returns to, as a closest-in bound.
 *
 * One full step wider than selection. The control is for finding the storm again after
 * the reader has moved the map, and the reader reaching for it is usually looking too
 * closely at the centre to see the track the storm is following. Five doubles the visible
 * area of the selection scale while keeping the circulation readable; a reader already
 * looking at a wider chart keeps that view instead of being zoomed in.
 */
export const STORM_RECENTER_ZOOM = STORM_SELECT_ZOOM - 1

const EARTH_RADIUS_KM = 6371.0088
const toRadians = (degrees: number) => (degrees * Math.PI) / 180

export const distanceToHongKong = (longitude: number, latitude: number): number => {
  const dLat = toRadians(latitude - HONG_KONG.latitude)
  const dLon = toRadians(longitude - HONG_KONG.longitude)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(HONG_KONG.latitude)) * Math.cos(toRadians(latitude)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)))
}

const firstPosition = (storm: Pick<TropicalStorm, 'points'>): { longitude: number; latitude: number } | null => {
  const point = storm.points.find((candidate) =>
    Number.isFinite(candidate.longitude) && Number.isFinite(candidate.latitude),
  )
  return point ? { longitude: point.longitude, latitude: point.latitude } : null
}

/** Basin letters that are definitely not the western North Pacific. */
const NON_WESTERN_PACIFIC = new Set(['E', 'L', 'S', 'P'])

/**
 * Whether this track belongs to the basin the advisory is written for.
 *
 * The advisory quotes HKO and JMA and is written for Hong Kong. A run can carry a named
 * East Pacific or Atlantic storm, but that storm gets a forecast and a track, not this
 * bulletin. The tracker's basin letter is authoritative when there is one; an HKO/JMA
 * number or a model-only track has none, so its first position decides against the same
 * broad western Pacific box the map uses.
 *
 * This guard is on the client as well as in the pipeline: an older packet may still carry
 * an advisory for a non-western-Pacific storm, and the reader should not be shown it.
 */
export const isNorthwestPacificStorm = (
  storm: Pick<TropicalStorm, 'id' | 'points'>,
): boolean => {
  const suffix = storm.id.trim().slice(-1).toUpperCase()
  const position = firstPosition(storm)
  if (position) {
    // Position first: a decoded track's basin letter is a hint, and a fixture or a
    // relabelled system can carry the wrong one while its centre is plainly in the
    // western Pacific. A `W` code still wins at the dateline, where the longitude box
    // stops at 180.
    if (
      position.latitude >= 0 &&
      position.latitude <= 45 &&
      position.longitude >= 100 &&
      position.longitude <= 180
    ) {
      return true
    }
    return suffix === 'W'
  }
  if (suffix === 'W') return true
  return !NON_WESTERN_PACIFIC.has(suffix)
}

/**
 * Where the camera should go for a storm at an hour.
 *
 * Exact or interpolated through `stormPointAtOffset`, and null when the track has
 * nothing there. In particular there is no fallback to the first point: focusing the
 * base step while the panel describes a later hour would put the camera somewhere
 * the storm is not.
 */
export const stormFocusPoint = (
  storm: TropicalStorm | null,
  offsetHours: number,
): { longitude: number; latitude: number } | null => {
  if (!storm) return null
  const point = stormPointAtOffset(storm, offsetHours)
  if (!point) return null
  return { longitude: point.longitude, latitude: point.latitude }
}

/** Whether the run's advisory was built about this basin. */
/**
 * Whether a track carries a centre at the base step at all.
 *
 * The panel will not claim a centre it cannot point at. An agency track starts at +6h, and a
 * run with neither an agency nor a detection has nothing at hour zero -- so labelling that
 * centre "located by the model" would be naming something that does not exist, which is the
 * same confident falsehood the label was added to prevent.
 */
export const stormHasBaseStepCentre = (storm: Pick<TropicalStorm, 'points'>): boolean =>
  storm.points.some((point) => point.offsetHours === 0)

/** Whether there is anything to scrub to: a point past the analysis hour. */
const hasForecastSteps = (storm: Pick<TropicalStorm, 'points'>): boolean =>
  storm.points.some((point) => point.offsetHours > 0)

/**
 * The storms that exist at an hour, which is what a reader can be offered or shown.
 *
 * A run's track list is the whole forecast, so it carries systems that have not started and
 * systems that have stopped: 70S began at +72h, and one track in the 2026-10-17T00Z run was
 * a single seeded centre at +0h and nothing after it. Coverage rather than an exact point,
 * because the map interpolates a position for every hour between a track's first and last
 * point and draws it.
 *
 * One definition for both ways in. The picker uses it to decide what to list, and the map
 * uses it to decide what a click can land on, so a system the reader cannot see on the map
 * is not one they can select off it. When the two disagreed, a storm whose track had ended
 * was still clickable hours later, and selecting it moved the playhead and the camera back
 * to its last position -- so a tap that looked like it was centring the storm sent the view
 * to wherever that storm used to be.
 */
export const stormsAtOffset = (
  storms: readonly TropicalStorm[],
  offsetHours: number,
): TropicalStorm[] => storms.filter((storm) => stormPointAtOffset(storm, offsetHours) !== undefined)

export const stormHasAdvisory = (storm: TropicalStorm, advisory: Advisory | null): boolean =>
  isNorthwestPacificStorm(storm) && advisoryMatchesTrack(storm, advisory)

/**
 * The part of the world whose cyclones can reach Hong Kong.
 *
 * AIFS publishes every basin, so ranking purely by distance put a Bay of Bengal
 * system in the opening panel, because the Bay of Bengal genuinely is closer to Hong
 * Kong than Okinawa is, and a cyclone there will never affect Hong Kong. Distance
 * answers "which is nearest", which is not the question. The question is "which of
 * these could matter here".
 */
const HK_REACH: { west: number; east: number; south: number; north: number } = {
  west: 95,
  east: 165,
  south: 0,
  north: 45,
}

const inHongKongReach = (longitude: number, latitude: number): boolean =>
  longitude >= HK_REACH.west &&
  longitude <= HK_REACH.east &&
  latitude >= HK_REACH.south &&
  latitude <= HK_REACH.north

/** Distance between two positions, great-circle, in km. */
export const separationKm = (
  from: { longitude: number; latitude: number },
  to: { longitude: number; latitude: number },
): number => {
  const dLat = toRadians(to.latitude - from.latitude)
  const dLon = toRadians(to.longitude - from.longitude)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(from.latitude)) * Math.cos(toRadians(to.latitude)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)))
}

/**
 * The advisory for one storm out of a run that covers several.
 *
 * Matched from the list first, so a selected storm shows its own advisory instead of none
 * when the packet was not built about it. Falls back to the singular primary when it
 * matches, which is every old packet and every run that only warned about one system --
 * so a run that predates the list behaves exactly as it always did.
 */
export const advisoryForStorm = (
  advisories: Advisory[],
  primary: Advisory | null,
  storm: TropicalStorm | null,
  _detectedCentre: { longitude: number; latitude: number } | null = null,
): Advisory | null => {
  if (!storm) return null
  for (const candidate of advisories) {
    if (advisoryMatchesTrack(storm, candidate)) return candidate
  }
  return primary && advisoryMatchesTrack(storm, primary) ? primary : null
}

/**
 * Whether the advisory and the track are the same system.
 *
 * Identity only. The forecast position is never a join: two systems can pass within a
 * few hundred kilometres, and attaching one storm's bulletin to the other is worse than
 * showing no bulletin. Agency numbers are tried in authority order; the persistent
 * canonical id is the final shared key. When neither side has a common identity this is
 * false, even if the positions agree.
 */
export const advisoryMatchesTrack = (
  storm: TropicalStorm,
  advisory: Advisory | null,
  _detectedCentre: { longitude: number; latitude: number } | null = null,
): boolean => {
  if (!advisory) return false
  // An unmatched advisory is an identity that has not been resolved. It is not a
  // depression, and it must not be attached to a track by proximity.
  if (!advisory.storm.matched) return false
  // No advisory for a storm outside the western North Pacific, however old the packet.
  if (!isNorthwestPacificStorm(storm)) return false
  const identities: Array<[string | null | undefined, string | null | undefined]> = [
    [storm.internationalNumber, advisory.storm.internationalNumber],
    [storm.jtwcNumber, advisory.storm.jtwcNumber],
    [storm.hkoTrackId, advisory.storm.hkoTrackId],
    [storm.canonicalId, advisory.storm.canonicalId],
  ]
  for (const [trackValue, advisoryValue] of identities) {
    if (!trackValue || !advisoryValue) continue
    // A shared identity field is decisive even when it disagrees: these are different
    // systems (or a known bad record), and the other fields must not paper over it.
    return trackValue === advisoryValue
  }
  return false
}

/**
 * The system to show on open: the one nearest Hong Kong among those that could
 * reach it, preferring one the run has an advisory for.
 */
/** Whether an agency is tracking this system under a name, as opposed to a bare tracker id.
 *
 * The decoder falls back to the id when the run carries no name, so a name that differs
 * from the id is an agency record -- HKO or JMA naming the basin -- while a bare id is a
 * tracker detection the agencies never picked up, frequently a single point and frequently
 * noise. "Major" for the purpose of choosing what to open on means this: the nearest
 * system with a record, not the nearest detection.
 */
export const hasAgencyName = (storm: Pick<TropicalStorm, 'id' | 'name'>): boolean =>
  storm.name !== storm.id

/**
 * One entry per named storm: tracker ids are per-run model labels, so two of them can
 * name the same system -- 20E and 70E both called SIMON from points fifteen kilometres
 * apart. Listing both offers the same cyclone twice, draws two markers on one spot, and
 * can split the default from the advisory. Unnamed tracks pass through untouched: without
 * a name there is nothing to join on, and two bare ids are two detections until proven
 * otherwise.
 *
 * Keeps the advisory-linked id where one exists, else the longest track -- a stub with
 * one point never beats the forecast beside it. Order is stable: the survivor keeps the
 * first occurrence's place, so the list does not reshuffle under the reader.
 */
export const dedupeStormsByName = (
  storms: TropicalStorm[],
  advisoryIds: ReadonlySet<string> = new Set(),
): TropicalStorm[] => {
  const best = new Map<string, TropicalStorm>()
  const order: string[] = []
  for (const storm of storms) {
    if (!hasAgencyName(storm)) continue
    const key = storm.name
    if (!order.includes(key)) order.push(key)
    const current = best.get(key)
    if (!current) {
      best.set(key, storm)
      continue
    }
    const currentLinked = advisoryIds.has(current.id)
    const nextLinked = advisoryIds.has(storm.id)
    if (nextLinked && !currentLinked) {
      best.set(key, storm)
    } else if (nextLinked === currentLinked && storm.points.length > current.points.length) {
      best.set(key, storm)
    }
  }
  const keep = new Set(best.values())
  return storms.filter((storm) => !hasAgencyName(storm) || keep.has(storm))
}

/**
 * The storm's nearest forecast hour to the one asked for, or null when it has no points
 * at all. Selecting a system that starts later (or ended earlier) moves the playhead
 * there instead of showing an empty panel at an hour it never existed -- which reads as
 * the selection doing nothing.
 */
export const nearestStormOffset = (
  storm: TropicalStorm | null,
  offsetHours: number,
): number | null => {
  if (!storm || storm.points.length === 0) return null
  let best = storm.points[0].offsetHours
  for (const point of storm.points) {
    if (Math.abs(point.offsetHours - offsetHours) < Math.abs(best - offsetHours)) {
      best = point.offsetHours
    }
  }
  return best
}

/**
 * Whether the record is an HKO/JMA-classified storm, as opposed to any other naming.
 *
 * An international number or a Chinese catalogue name both mean a properly classified
 * system with an international identity -- the kind of storm bulletins are written about.
 * A bare English name without either can be a JTWC depression designation (TWENTYNINE),
 * which is a real record but not a named storm in the same sense, or a name from another
 * basin's agency. The default opens on the nearest of these first, and only then on the
 * rest.
 */
export const isHkoJmaNamed = (storm: Pick<TropicalStorm, 'internationalNumber' | 'nameZh'>): boolean =>
  Boolean(storm.internationalNumber || storm.nameZh)

/**
 * A JTWC depression designation decoded from its spelled-out name, with the basin code
 * from the track id -- "TWENTYNINE" + "36W" reads as the "29W" JTWC bulletins use.
 *
 * Strict on purpose: the whole name must be a spelled-out number from one to ninety-nine
 * in JTWC's single-word uppercase convention, and the id must end in a basin letter.
 * Anything else returns null rather than a guess, because a wrong official-looking code
 * is worse than none. Real storm names never take this form, so it cannot misfire on one.
 */
const SPELLED_ONES: Record<string, number> = {
  ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6, SEVEN: 7, EIGHT: 8, NINE: 9,
  TEN: 10, ELEVEN: 11, TWELVE: 12, THIRTEEN: 13, FOURTEEN: 14, FIFTEEN: 15,
  SIXTEEN: 16, SEVENTEEN: 17, EIGHTEEN: 18, NINETEEN: 19,
}
const SPELLED_TENS: Record<string, number> = {
  TWENTY: 20, THIRTY: 30, FORTY: 40, FIFTY: 50,
  SIXTY: 60, SEVENTY: 70, EIGHTY: 80, NINETY: 90,
}

/** The basin letter a tracker id ends in, or '' when it ends in something else. */
const basinCode = (id: string): string => {
  const basin = id.slice(-1).toUpperCase()
  return /^[A-Z]$/.test(basin) ? basin : ''
}

/**
 * A JTWC designation: the number padded to the two digits ATCF writes it in, then the basin.
 *
 * The padding is not cosmetic. JTWC and ATCF number the first storm of a season 01W, not 1W,
 * and the model's own identifier is written the same way, so an unpadded 1P beside a track
 * called 01P is a code matching neither the bulletin nor the track it is printed against. The
 * number arrives from a b-deck at full width already ("29") and from a spelled-out name as a
 * plain integer, so both are padded to the same two digits and the two paths end up identical.
 */
const jtwcCode = (number: string, basin: string): string => `${number.padStart(2, '0')}${basin}`

export const jtwcDesignation = (
  name: string | undefined, id: string,
): string | null => {
  if (!name) return null
  const words = name.toUpperCase()
  let number: number | null = null
  if (words in SPELLED_ONES) {
    number = SPELLED_ONES[words]
  } else {
    for (const [tens, value] of Object.entries(SPELLED_TENS)) {
      if (words === tens) {
        number = value
        break
      }
      if (words.startsWith(tens)) {
        const rest = words.slice(tens.length)
        if (rest in SPELLED_ONES) {
          number = value + SPELLED_ONES[rest]
          break
        }
      }
    }
  }
  if (number === null || number < 1 || number > 99) return null
  const basin = basinCode(id)
  return basin ? jtwcCode(String(number), basin) : null
}

export const selectFocusStorm = (
  storms: TropicalStorm[],
  advisory: Advisory | null = null,
  detectedCentre: { longitude: number; latitude: number } | null = null,
  advisories: Advisory[] = [],
): TropicalStorm | null => {
  const candidates = storms
    .map((storm) => {
      const position = firstPosition(storm)
      return position
        ? { storm, km: distanceToHongKong(position.longitude, position.latitude), relevant: inHongKongReach(position.longitude, position.latitude) }
        : null
    })
    .filter((entry): entry is { storm: TropicalStorm; km: number; relevant: boolean } => entry !== null)

  // A run with nothing in reach falls back to everything rather than showing nothing.
  const relevant = candidates.filter((entry) => entry.relevant)
  const pool = relevant.length > 0 ? relevant : candidates

  // A system the run only has a position for is not a forecast the reader can scrub. It can
  // be a few kilometres nearer Hong Kong than the cyclone beside it and still be the wrong
  // thing to open on: the panel falls back to its single point for every later step, so the
  // header describes the base step whatever the reader is looking at.
  const scrubable = pool.filter((entry) => hasForecastSteps(entry.storm))
  const rankedPool = scrubable.length > 0 ? scrubable : pool

  // A storm counts as warned if any advisory covers it, not just the primary: the packet
  // now carries one per named storm, and ranking on the primary alone would keep preferring
  // whichever system that happened to be built about over a nearer named one it also covers.
  const warned = (storm: TropicalStorm): boolean => {
    if (advisoryMatchesTrack(storm, advisory, detectedCentre)) return true
    return advisories.some((candidate) => advisoryMatchesTrack(storm, candidate, detectedCentre))
  }
  const ranked = rankedPool.sort((left, right) => {
    // An HKO/JMA record first -- a properly classified storm with an international
    // identity -- then any other agency record, then the rest. A JTWC depression
    // designation is a real record but not a named storm in the same sense, so it sits
    // below a T-numbered typhoon and above a bare tracker id. Nearest wins within each
    // tier, which is what "the nearest one with a record" means.
    const rankOf = (storm: TropicalStorm): number => {
      if (isHkoJmaNamed(storm)) return 0
      if (hasAgencyName(storm)) return 1
      return 2
    }
    const leftTier = rankOf(left.storm)
    const rightTier = rankOf(right.storm)
    if (leftTier !== rightTier) return leftTier - rightTier
    const leftHas = warned(left.storm) ? 0 : 1
    const rightHas = warned(right.storm) ? 0 : 1
    if (leftHas !== rightHas) return leftHas - rightHas
    if (left.relevant !== right.relevant) return left.relevant ? -1 : 1
    return left.km - right.km
  })
  return ranked[0]?.storm ?? null
}

/**
 * The dropdown label: a name in the reader's language when there is one, then the
 * agency code in brackets, which is always present.
 *
 * The code is never dropped. A name is a convenience and a code is an identity, and a
 * reader who sees 舒力基 with no 32W cannot cross-check it against a bulletin.
 */
/**
 * The name alone, in the reader's language, falling back to the code for an unnamed
 * system. The panel puts the code on its own line, so this must not repeat it.
 */
export const stormName = (storm: TropicalStorm, language: Language): string => {
  // A name equal to the id is not a name, and a spelled-out number is a designation
  // wearing a name's clothes: TWENTYNINE is how JTWC writes 29W, so it has to read as the
  // code rather than be shown as a name beside one.
  const usable = (candidate: string | undefined) =>
    candidate && candidate !== storm.id && !jtwcDesignation(candidate, storm.id) ? candidate : ''
  const name = language === 'zh-Hant'
    ? usable(storm.nameZh) || usable(storm.name)
    : usable(storm.name) || usable(storm.nameZh)
  return name || stormCode(storm)
}

/**
 * The agency code alone.
 *
 * The code is never dropped. A name is a convenience and a code is an identity, and a
 * reader who sees 舒力基 with no T-number or basin code cannot cross-check it against a
 * bulletin. Both are shown when both are known, because they are two numbering systems
 * rather than two spellings of one: ECMWF's BUFR calls Choi-wan 33W where JMA numbers it
 * T2626 and every JTWC bulletin calls it 26W, and a reader checking one of the three
 * needs the code that source uses. The international number leads because it is what
 * advisories are written under; JTWC's own number follows, taken from the b-deck when the
 * pipeline matched one and otherwise decoded from the spelled-out name a depression is
 * carried under; and a storm with neither falls back to the tracker's id, which for an
 * eastern Pacific system is the ATCF code NHC and JTWC both use.
 */
export const stormCode = (storm: TropicalStorm): string => {
  const codes: string[] = []
  if (storm.internationalNumber) codes.push(`T${storm.internationalNumber}`)
  const jtwc = storm.jtwcNumber
    ? jtwcCode(storm.jtwcNumber, basinCode(storm.id))
    : jtwcDesignation(storm.name, storm.id)
  if (jtwc && !codes.includes(jtwc)) codes.push(jtwc)
  return codes.length > 0 ? codes.join(' / ') : storm.id
}

/** The dropdown label: name and code together, for places that have one line. */
export const stormLabel = (storm: TropicalStorm, language: Language): string => {
  const name = stormName(storm, language)
  const code = stormCode(storm)
  return name === code ? code : `${name} (${code})`
}

/** Sort key for the dropdown: nearest Hong Kong first, so the list is itself ordered by relevance. */
export const byDistanceToHongKong = (left: TropicalStorm, right: TropicalStorm): number => {
  const a = firstPosition(left)
  const b = firstPosition(right)
  if (!a || !b) return a ? -1 : b ? 1 : 0
  return distanceToHongKong(a.longitude, a.latitude) - distanceToHongKong(b.longitude, b.latitude)
}
