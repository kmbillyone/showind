import type { TropicalStorm } from '../types/weather'
import { stormLabel } from './storms'

/**
 * The storm's own name, with its official code, in the reader's language.
 *
 * One implementation, not two: this used to carry its own copy of the chain and had
 * drifted from the dropdown's, so the dropdown showed "SIMON (21E)" while the panel
 * header showed a bare "SIMON" -- exactly the name a reader most needs the code beside.
 * The chain itself lives with the rest of the storm identity logic, in `stormLabel`.
 */
export const displayName = (
  storm: TropicalStorm,
  language: 'en' | 'zh-Hant',
): string => stormLabel(storm, language)

/**
 * Which sea the centre is in, from its position.
 *
 * Derived rather than read from `TropicalStorm.basin`, which carries the literal string
 * "AIFS basin" for every track the model decoded and has never named anything. A grouping
 * that puts every storm in one bucket because the field says "basin" is worse than no
 * grouping: it looks like a grouping.
 *
 * The boundaries are the basins HKO names, and they are drawn as boxes rather than as
 * nearest-region rules because the sea a centre is in is a question about where the
 * boundary is, not about which label is closest. A centre just inside the South China Sea
 * line belongs to the South China Sea even if it is nearer to the West Pacific label.
 */
const REGIONS: { key: string; label: string; labelZh: string; test: (lat: number, lon: number) => boolean }[] = [
  {
    key: 'scs',
    label: 'South China Sea',
    labelZh: '南海',
    test: (lat, lon) => lat >= 0 && lat < 25 && lon >= 105 && lon < 122,
  },
  {
    key: 'wp',
    label: 'West Pacific',
    labelZh: '西北太平洋',
    test: (lat, lon) => lat >= 0 && lat < 40 && lon >= 122 && lon <= 180,
  },
  {
    key: 'ep',
    label: 'East Pacific',
    labelZh: '東太平洋',
    test: (lat, lon) => lat >= 0 && lat < 40 && lon < -95 && lon >= -180,
  },
  {
    key: 'np',
    label: 'North Pacific',
    labelZh: '北太平洋',
    test: (lat) => lat >= 40,
  },
  {
    key: 'sp',
    label: 'South Pacific',
    labelZh: '南太平洋',
    test: (lat, lon) => lat < 0 && lon >= 120,
  },
  {
    key: 'io',
    label: 'Indian Ocean',
    labelZh: '印度洋',
    test: (lat, lon) => lat < 25 && lon >= 30 && lon < 120,
  },
]

const OTHER = { key: 'other', label: 'Other basins', labelZh: '其他海域' }

export const regionOf = (storm: TropicalStorm): { key: string; label: string; labelZh: string } => {
  const point = storm.points[0]
  if (!point) return OTHER
  const found = REGIONS.find((region) => region.test(point.latitude, point.longitude))
  if (found) return found
  return OTHER
}

/**
 * Storms bucketed by region, in the order the regions are declared.
 *
 * Declaration order rather than alphabetical, because the order is roughly where a reader
 * looking at a western Pacific forecast expects to start, and an alphabetical list puts East
 * Pacific first for no reason a reader could name.
 */
export const groupByRegion = (storms: TropicalStorm[]) => {
  const order = [...REGIONS.map((r) => r.key), OTHER.key]
  const buckets = new Map<string, TropicalStorm[]>()
  for (const storm of storms) {
    const key = regionOf(storm).key
    const list = buckets.get(key)
    if (list) list.push(storm)
    else buckets.set(key, [storm])
  }
  return order
    .filter((key) => buckets.has(key))
    .map((key) => ({ key, storms: buckets.get(key) as TropicalStorm[] }))
}
