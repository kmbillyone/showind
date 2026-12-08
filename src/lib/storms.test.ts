import { describe, expect, it } from 'vitest'
import {
  advisoryForStorm,
  advisoryMatchesTrack,
  dedupeStormsByName,
  isHkoJmaNamed,
  isNorthwestPacificStorm,
  jtwcDesignation,
  byDistanceToHongKong,
  distanceToHongKong,
  nearestStormOffset,
  selectFocusStorm,
  stormFocusPoint,
  stormHasAdvisory,
  stormHasBaseStepCentre, stormsAtOffset, stormLabel, stormName, stormCode } from './storms'
import type { TropicalStorm } from '../types/weather'
import type { Advisory } from './advisory'

const storm = (id: string, longitude: number, latitude: number, extra: Partial<TropicalStorm> = {}): TropicalStorm => ({
  id,
  canonicalId: id,
  name: id,
  basin: 'AIFS',
  status: 'Forecast',
source: 'test',
    centreSource: 'agency',
    points: [{ offsetHours: 0, time: '2026-09-28T18:00:00Z', longitude, latitude, kind: 'forecast' as const }],
  ...extra,
})

const advisoryFor = (internationalNumber: string | null, matched = true): Advisory => ({
  status: 'ok',
  storm: { nameEn: 'SURIGAE', nameZh: '舒力基', internationalNumber, nearestKm: 34, matched },
  observationErrors: [],
  steps: [],
  text: '',
  textZh: '',
} as unknown as Advisory)

describe('distanceToHongKong', () => {
  it('is zero at Hong Kong', () => {
    expect(distanceToHongKong(114.1694, 22.3193)).toBeCloseTo(0, 3)
  })

  it('matches a known separation', () => {
    // Guangzhou to Hong Kong is about 130 km.
    expect(distanceToHongKong(113.2644, 23.1291)).toBeGreaterThan(120)
    expect(distanceToHongKong(113.2644, 23.1291)).toBeLessThan(140)
  })

  it('is a great-circle distance, so a degree of longitude shrinks with latitude', () => {
    // One degree of longitude is ~111 km at the equator and ~88 km at 40N. A
    // euclidean metric cannot tell the difference, which is what made the old
    // ranking put northern systems too far away.
    const atEquator = distanceToHongKong(115.1694, 0)
    const at40 = distanceToHongKong(115.1694, 40)
    expect(atEquator).toBeGreaterThan(at40)
  })
})

describe('selectFocusStorm', () => {
  it('does not open on a storm the run only has a position for', () => {
    // 35W on the 2026-10-11T06Z run was a single analysis-time point, 39 km nearer Hong
    // Kong than 34W, which has the whole track. Nearest wins, so the map opened on a storm
    // with nothing to scrub to, and every step after the base one reported that one point.
    const singleton = storm('35W', 145.5, 32.3, {
      points: [{ offsetHours: 0, time: '2026-10-11T06:00:00Z', longitude: 145.5, latitude: 32.3, kind: 'analysis' as const }],
    })
    const real = storm('34W', 146.0, 32.0, {
      points: [
        { offsetHours: 0, time: '2026-10-11T06:00:00Z', longitude: 146.0, latitude: 32.0, kind: 'analysis' as const },
        { offsetHours: 6, time: '2026-10-11T12:00:00Z', longitude: 147.3, latitude: 27.0, kind: 'forecast' as const, windKmh: 81 },
      ],
    })
    expect(selectFocusStorm([singleton, real])?.id).toBe('34W')
  })

  it('still opens on a singleton when it is the only storm', () => {
    // Better a storm with one point than an empty panel.
    const singleton = storm('35W', 145.5, 32.3, {
      points: [{ offsetHours: 0, time: '2026-10-11T06:00:00Z', longitude: 145.5, latitude: 32.3, kind: 'analysis' as const }],
    })
    expect(selectFocusStorm([singleton])?.id).toBe('35W')
  })

  it('picks the system nearest Hong Kong', () => {
    const selected = selectFocusStorm([
      storm('15E', -140, 15),
      storm('32W', 116, 22),
      storm('18E', -60, 25),
    ])
    expect(selected?.id).toBe('32W')
  })

  it('prefers a system that has an advisory over a marginally closer one', () => {
    const selected = selectFocusStorm(
      [storm('06L', 130, 20), storm('32W', 133, 18, { internationalNumber: '2641' })],
      advisoryFor('2641'),
    )
    expect(selected?.id).toBe('32W')
  })

  it('opens on a named system over an unnamed one the advisory was built for', () => {
    // The 2026-10-13T18Z run warned about 71W, an unnamed basin, while Koguma -- named,
    // nearer Hong Kong -- had no advisory. Opening on the warning put an unnamed system
    // on screen while the typhoon with a record sat beside it. The record outranks the
    // warning now; the packet is being extended to the named systems, at which point the
    // two agree.
    const advisory = {
      ...advisoryFor(null),
      storm: { id: '71W', nameEn: '', nameZh: '', internationalNumber: null, matched: false },
    }
    const selected = selectFocusStorm(
      [
        storm('71W', 161, 9),
        storm('34W', 157, 38, { name: 'Koguma', nameZh: '小熊' }),
      ],
      advisory as unknown as Advisory,
    )
    expect(selected?.id).toBe('34W')
  })

  it('prefers the nearer named storm when the packet covers both', () => {
    // The 2026-10-14T06Z packet warns about 36W/TWENTYNINE first and covers Koguma too.
    // Both are named, so the advisory tiebreak cannot separate them -- and ranking on the
    // primary alone would keep preferring TWENTYNINE, whichever storm that happened to be
    // built about first. Nearest among the warned wins, which is Koguma.
    const primary = (id: string) =>
      ({ status: 'ok', storm: { id, nameEn: id, matched: true }, steps: [] }) as unknown as Advisory
    const selected = selectFocusStorm(
      [
        storm('36W', 161.1, 8.7, { name: 'TWENTYNINE' }),
        storm('27W', 159.0, 39.0, { name: 'Koguma' }),
      ],
      primary('36W'),
      null,
      [primary('36W'), primary('27W')],
    )
    expect(selected?.id).toBe('27W')
  })

  it('falls back to distance when no system has an advisory', () => {
    // Neither system named, so the record tier cannot separate them and it comes down
    // to distance. (The international number lives on the advisory test above, where it
    // is what the join is tested against -- here it would promote 32W out of the tier
    // this test is about.)
    const selected = selectFocusStorm(
      [storm('06L', 130, 20), storm('32W', 133, 18)],
      advisoryFor(null),
    )
    expect(selected?.id).toBe('06L')
  })

  it('returns null rather than a placeholder when there are no tracks', () => {
    expect(selectFocusStorm([], advisoryFor('2641'))).toBeNull()
  })

  it('ignores a system with no usable position', () => {
    const broken = { ...storm('06L', 0, 0), points: [] }
    expect(selectFocusStorm([broken, storm('32W', 133, 18)])?.id).toBe('32W')
  })
})

describe('advisoryForStorm', () => {
  const primary = (id: string) =>
    ({ status: 'ok', storm: { id, canonicalId: id, nameEn: id, matched: true }, steps: [] }) as unknown as Advisory

  it('matches the selected storm out of the list, not the primary', () => {
    // The packet was built about 71W, but the reader is looking at Koguma, which the run
    // also covered. Showing the primary's text would describe the wrong storm; showing
    // nothing would hide an advisory that exists.
    const koguma = storm('34W', 157, 38, { name: 'Koguma' })
    const found = advisoryForStorm(
      [primary('71W'), primary('34W')], primary('71W'), koguma, null,
    )
    expect(found?.storm.id).toBe('34W')
  })

  it('falls back to the primary when the list does not cover the storm', () => {
    // Old packets have no list, and a storm nobody built about has no entry. Either way
    // the primary still matches when it matches, exactly as before.
    const koguma = storm('34W', 157, 38, { name: 'Koguma' })
    expect(advisoryForStorm([], primary('34W'), koguma, null)?.storm.id).toBe('34W')
    expect(advisoryForStorm([], primary('71W'), koguma, null)).toBeNull()
    expect(advisoryForStorm([primary('71W')], primary('71W'), koguma, null)).toBeNull()
  })

  it('returns null with no storm selected', () => {
    expect(advisoryForStorm([primary('34W')], primary('34W'), null, null)).toBeNull()
  })
})

describe('the northwest Pacific advisory gate', () => {
  it('rejects a named east Pacific track', () => {
    // The 2026-10-23T06Z run published VANCE as 22E with a full forecast. It is a real
    // storm, but this advisory is an HKO/JMA product for the western North Pacific.
    const vance = storm('22E', -101.8, 10.8, { name: 'VANCE' })
    const advisory = advisoryFor(null)
    advisory.storm.id = '22E'
    advisory.storm.nameEn = 'VANCE'
    expect(isNorthwestPacificStorm(vance)).toBe(false)
    expect(advisoryMatchesTrack(vance, advisory, null)).toBe(false)
    expect(advisoryForStorm([advisory], advisory, vance, null)).toBeNull()
  })

  it('keeps a western Pacific track, including one with no basin letter', () => {
    expect(isNorthwestPacificStorm(storm('36W', 130, 20))).toBe(true)
    expect(isNorthwestPacificStorm(storm('2641', 130, 20))).toBe(true)
    expect(isNorthwestPacificStorm(storm('2641', -130, 20))).toBe(false)
  })
})

describe('storm names and designations', () => {
  it('decodes a JTWC spelled-out number with the basin code', () => {
    expect(jtwcDesignation('TWENTYNINE', '36W')).toBe('29W')
    // Padded, because ATCF writes the season's first storm 08L and the track is called
    // 07L: an unpadded 8L is a code matching neither the bulletin nor the track.
    expect(jtwcDesignation('EIGHT', '07L')).toBe('08L')
    expect(jtwcDesignation('TWENTY', '20E')).toBe('20E')
  })

  it('refuses anything that is not strictly a spelled-out number', () => {
    expect(jtwcDesignation('Koguma', '34W')).toBeNull()
    expect(jtwcDesignation('SIMON', '20E')).toBeNull()
    expect(jtwcDesignation('34W', '34W')).toBeNull()
    expect(jtwcDesignation('', '34W')).toBeNull()
    expect(jtwcDesignation('TWENTYNINE', '34')).toBeNull()
    expect(jtwcDesignation('TWENTY NINE', '36W')).toBeNull()
  })

  it('counts an international number or a Chinese name as an HKO/JMA record', () => {
    expect(isHkoJmaNamed({ internationalNumber: '2629' })).toBe(true)
    expect(isHkoJmaNamed({ nameZh: '小熊' })).toBe(true)
    expect(isHkoJmaNamed({})).toBe(false)
  })

  it('prefers an HKO/JMA storm over a JTWC-only one, nearer or not', () => {
    // TWENTYNINE at Guam against Koguma off Honshu: the depression is nearer Hong Kong,
    // but the typhoon with an international identity outranks a numbered designation.
    const selected = selectFocusStorm(
      [
        storm('36W', 161.1, 8.7, { name: 'TWENTYNINE' }),
        storm('27W', 159.0, 39.0, { name: 'Koguma', nameZh: '小熊' }),
      ],
      advisoryFor(null),
    )
    expect(selected?.id).toBe('27W')
  })
})

describe('stormFocusPoint', () => {
  it('returns the storm position at the requested hour', () => {
    const target = storm('32W', 133, 18, {
      points: [
        { offsetHours: 0, time: '2026-09-28T18:00:00Z', longitude: 133, latitude: 18, kind: 'forecast' as const },
        { offsetHours: 6, time: '2026-09-29T00:00:00Z', longitude: 134, latitude: 19, kind: 'forecast' as const },
      ],
    })
    expect(stormFocusPoint(target, 6)).toEqual({ longitude: 134, latitude: 19 })
  })

  it('returns nothing when the track has no point there, rather than the base step', () => {
    // A flight to the first point while the panel describes a later hour would centre a
    // place the storm has left. The caller treats null as "do not move the camera".
    const target = storm('35W', 145.5, 32.3)
    expect(stormFocusPoint(target, 6)).toBeNull()
    expect(stormFocusPoint(null, 6)).toBeNull()
  })
})

describe('stormsAtOffset', () => {
  const spaced = (id: string, offsets: number[]) =>
    storm(id, 130, 15, {
      points: offsets.map((offsetHours) => ({
        offsetHours,
        time: '2026-09-28T18:00:00Z',
        longitude: 130,
        latitude: 15,
        kind: 'forecast' as const,
      })),
    })

  it('keeps a storm between its first and last point', () => {
    // Coverage rather than an exact point, because the map draws an interpolated marker for
    // every hour in between.
    expect(stormsAtOffset([spaced('a', [6, 12, 66])], 0)).toEqual([])
    expect(stormsAtOffset([spaced('a', [6, 12, 66])], 6).map((s) => s.id)).toEqual(['a'])
    expect(stormsAtOffset([spaced('a', [6, 12, 66])], 39).map((s) => s.id)).toEqual(['a'])
    expect(stormsAtOffset([spaced('a', [6, 12, 66])], 66).map((s) => s.id)).toEqual(['a'])
    expect(stormsAtOffset([spaced('a', [6, 12, 66])], 72)).toEqual([])
  })

  it('drops the storms that have not started and the ones that have stopped', () => {
    // At +9h a lone +0h seeded centre has already stopped and 70S has not begun, so only the
    // storm still running can be offered or clicked.
    const lone = storm('lone', 130, 15)
    const late = spaced('late', [72, 78])
    const running = spaced('running', [0, 6, 12])
    expect(stormsAtOffset([lone, late, running], 9).map((s) => s.id)).toEqual(['running'])
  })

  it('agrees with the hit test, so a storm that cannot be seen cannot be tapped', () => {
    // The picker lists these and the map clicks them, from the same list. When the two were
    // computed separately a storm whose track had ended stayed clickable hours later, and
    // selecting it sent the camera back to where that storm used to be.
    const ended = spaced('ended', [0, 6, 12])
    expect(stormsAtOffset([ended], 48)).toEqual([])
  })
})

describe('stormHasAdvisory', () => {
  it('joins on the international number, not the basin code', () => {
    const target = storm('32W', 133, 18, { internationalNumber: '2641' })
    expect(stormHasAdvisory(target, advisoryFor('2641'))).toBe(true)
    expect(stormHasAdvisory(target, advisoryFor('2601'))).toBe(false)
  })

  it('joins on the persistent canonical id, which survives every lead time', () => {
    // The packet is written for one storm, and its steps are the approach to Hong Kong, so its
    // centre is 48 hours on from the track's own first position. The canonical id is what both
    // sides agree on, without comparing two forecast positions.
    const advisory = advisoryFor(null)
    advisory.storm.canonicalId = 'wp-2026-2631'
    const centre = { longitude: 131.25, latitude: 40.5 }
    expect(advisoryMatchesTrack(storm('35W', 145.5, 32.3, {
      canonicalId: 'wp-2026-2631',
    }), advisory, centre)).toBe(true)
    expect(advisoryMatchesTrack(storm('34W', 146, 32, {
      canonicalId: 'wp-2026-2630',
    }), advisory, centre)).toBe(false)
  })

  it('refuses an advisory when the only shared value is the tracker id', () => {
    // The model's id is local to this run. Two runs can reuse it, and an advisory with no
    // authority identity must not be attached by position or by that local label.
    const advisory = advisoryFor(null, false)
    advisory.storm.id = '35W'
    expect(advisoryMatchesTrack(storm('35W', 145.5, 32.3, {
      canonicalId: undefined,
    }), advisory, null)).toBe(false)
  })

  it('is false for an unmatched advisory and for an unnamed system', () => {
    expect(stormHasAdvisory(storm('32W', 133, 18, { internationalNumber: '2641' }), advisoryFor('2641', false))).toBe(false)
    expect(stormHasAdvisory(storm('32W', 133, 18), advisoryFor('2641'))).toBe(false)
    expect(stormHasAdvisory(storm('32W', 133, 18, { internationalNumber: '2641' }), null)).toBe(false)
  })
})

describe('stormName and stormCode', () => {
  it('separates the name from the code for the panel header', () => {
    const target = storm('33W', 145, 16, {
      name: 'CHOI-WAN', nameZh: '彩雲', internationalNumber: '2626', jtwcNumber: '26',
    })
    expect(stormName(target, 'zh-Hant')).toBe('彩雲')
    expect(stormName(target, 'en')).toBe('CHOI-WAN')
    expect(stormCode(target)).toBe('T2626 / 26W')
    expect(stormLabel(target, 'en')).toBe('CHOI-WAN (T2626 / 26W)')
  })

  it('uses the code as the name when there is no name', () => {
    const target = storm('70B', -120, 15)
    expect(stormName(target, 'en')).toBe('70B')
    expect(stormCode(target)).toBe('70B')
    expect(stormLabel(target, 'en')).toBe('70B')
  })
})

describe('stormLabel', () => {
  it('puts the name in the reader\'s language and always keeps the code', () => {
    const target = storm('32W', 133, 18, { name: 'SURIGAE', nameZh: '舒力基' })
    expect(stormLabel(target, 'en')).toBe('SURIGAE (32W)')
    expect(stormLabel(target, 'zh-Hant')).toBe('舒力基 (32W)')
  })

  it('falls back to the other language rather than showing nothing', () => {
    expect(stormLabel(storm('32W', 133, 18, { name: 'SURIGAE' }), 'zh-Hant')).toBe('SURIGAE (32W)')
    expect(stormLabel(storm('32W', 133, 18, { name: 'SURIGAE', nameZh: '舒力基' }), 'en')).toBe('SURIGAE (32W)')
  })

  it('shows the bare code for an unnamed system', () => {
    expect(stormLabel(storm('70B', -120, 15), 'en')).toBe('70B')
    expect(stormLabel(storm('70B', -120, 15), 'zh-Hant')).toBe('70B')
  })

  it('reads a spelled-out JTWC number as the code, not as a name', () => {
    expect(stormLabel(storm('36W', 133, 18, { name: 'TWENTYNINE' }), 'en')).toBe('29W')
  })

  it('keeps the code when the name is real but there is no number', () => {
    // An eastern Pacific storm the model identifies by its ATCF code, which NHC and
    // JTWC both write as 21E. A name with no code cannot be cross-checked.
    expect(stormLabel(storm('21E', -106, 18, { name: 'TRUDY' }), 'en')).toBe('TRUDY (21E)')
    expect(stormLabel(storm('21E', -106, 18, { name: 'TRUDY', nameZh: '特魯迪' }), 'zh-Hant')).toBe('特魯迪 (21E)')
  })

  it('shows both the international number and JTWC\'s own code', () => {
    // Choi-wan: the BUFR calls it 33W, JMA numbers it T2626 and every JTWC bulletin
    // calls it 26W. They are two numbering systems rather than two spellings of one, so
    // a reader cross-checking either source is given that source's code.
    const target = storm('33W', 145, 16, {
      name: 'CHOI-WAN', internationalNumber: '2626', jtwcNumber: '26',
    })
    expect(stormLabel(target, 'en')).toBe('CHOI-WAN (T2626 / 26W)')
  })

  it('shows JTWC\'s number for a storm nothing has named', () => {
    // Identity, not naming: JTWC is tracking it as 29W even before anyone names it.
    expect(stormLabel(storm('36W', 157, 11, { jtwcNumber: '29' }), 'en')).toBe('29W')
  })

  it('prefers the matched JTWC number to the one decoded from the name', () => {
    // A b-deck number is an identity; the spelled-out name is a guess at the same thing.
    const target = storm('36W', 157, 11, { name: 'TWENTYNINE', jtwcNumber: '29' })
    expect(stormLabel(target, 'en')).toBe('29W')
  })

  it('pads a single-digit JTWC number to the width ATCF writes it', () => {
    // Wati, the South Pacific's first system: the b-deck number is 1 and the track is
    // called 01P. "1P" would be a code matching neither the bulletin nor the track.
    const target = storm('01P', 170, -15, { name: 'WATI', jtwcNumber: '1' })
    expect(stormLabel(target, 'en')).toBe('WATI (01P)')
  })
})

describe('byDistanceToHongKong', () => {
  it('orders nearest first', () => {
    const sorted = [storm('15E', -140, 15), storm('06L', 130, 20), storm('32W', 116, 22)]
      .sort(byDistanceToHongKong)
      .map((entry) => entry.id)
    expect(sorted).toEqual(['32W', '06L', '15E'])
  })
})

/**
 * Whether the panel may claim a centre exists.
 *
 * The panel labels a model-located centre so a reader can tell it from an agency's, but a
 * track that starts at +6h has no centre at all to label -- and saying where one was found
 * when none was is the confident nothing this label exists to avoid.
 */
describe('a base-step centre', () => {
  const track = (...offsets: number[]) =>
    storm('x', 130, 15, {
      points: offsets.map((offsetHours) => ({
        offsetHours,
        time: '2026-09-28T18:00:00Z',
        longitude: 130,
        latitude: 15,
        kind: 'forecast' as const,
      })),
    })

  it('is found on a track that has one', () => {
    expect(stormHasBaseStepCentre(track(0, 6, 12))).toBe(true)
  })

  it('is absent from a track that begins at six hours', () => {
    // The agency case: BUFR carries the forecast from +6h, so nothing at hour zero is a
    // normal state rather than a broken run.
    expect(stormHasBaseStepCentre(track(6, 12, 24))).toBe(false)
  })

  it('is absent from a track with no points at all', () => {
    expect(stormHasBaseStepCentre(track())).toBe(false)
  })
})

/**
 * Two cyclone IDs for one system. JTWC tags SHEM crossing 90E onto both the EPAC list
 * (20E) and the SWIO list (70E), so the run carries SIMON twice within kilometres of
 * itself and the picker shows the same name twice. The dedupe folds same-named tracks
 * into one entry, keeping the interpolation order of the combined points intact, so the
 * track and its marker render where the model put them rather than in arrival order.
 */
describe('dedupeStormsByName', () => {
  const track = (id: string, nameEn: string, offsets: number[]) =>
    storm(id, 130, 15, {
      name: nameEn,
      points: offsets.map((offsetHours, index) => ({
        offsetHours,
        time: '2026-10-16T06:00:00Z',
        longitude: 130 + index * 0.5,
        latitude: 15 + index * 0.3,
        kind: 'forecast' as const,
      })),
    })

  it('folds two SIMONs into one entry with combined hours', () => {
    const merged = dedupeStormsByName([track('20E', 'SIMON', [0, 6, 12]), track('70E', 'SIMON', [0, 6, 12])])
    expect(merged).toHaveLength(1)
    expect(merged[0].id).toBe('20E')
  })

  it('leaves differently named storms alone', () => {
    const merged = dedupeStormsByName([track('20E', 'SIMON', [0, 6]), track('36W', 'CHAMPI', [0, 6])])
    expect(merged.map((entry) => entry.id)).toEqual(['20E', '36W'])
  })

  it('returns an empty list untouched', () => {
    expect(dedupeStormsByName([])).toEqual([])
  })
})

/**
 * The hour nearest a storm's own track. Picking a storm that only starts at +36h while
 * the playhead sits at +0h must not leave the camera on empty water: the nearest hour
 * with a centre is where the storm is, so that is where the panel and the flight go.
 */
describe('nearestStormOffset', () => {
  const track = (...offsets: number[]) =>
    storm('x', 130, 15, {
      points: offsets.map((offsetHours) => ({
        offsetHours,
        time: '2026-10-16T06:00:00Z',
        longitude: 130,
        latitude: 15,
        kind: 'forecast' as const,
      })),
    })

  it('finds the nearest hour to the requested step', () => {
    expect(nearestStormOffset(track(0, 12, 24), 14)).toBe(12)
  })

  it('reaches a late-starting storm from the base step', () => {
    // The 70S case: nothing at current hours, first centre at +36h.
    expect(nearestStormOffset(track(36, 42, 48), 0)).toBe(36)
  })

  it('is null for a track with no points at all', () => {
    expect(nearestStormOffset(track(), 6)).toBeNull()
  })
})
