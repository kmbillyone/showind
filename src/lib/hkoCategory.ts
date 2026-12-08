import type { Language } from './i18n'

/**
 * The category, on HKO's published scale.
 *
 * HKO's own names, because they are the names a Hong Kong reader will have seen. The scale
 * steps at 63, 88, 118, 150 and 185 km/h on a 10-minute mean; a storm reported at 88.5 km/h
 * is a strong tropical storm, and rounding it the other way puts a category between two
 * numbers HKO prints on the same page.
 */
const BANDS: { from: number; en: string; zh: string }[] = [
  { from: 185, en: 'Super Typhoon', zh: '超強颱風' },
  { from: 150, en: 'Severe Typhoon', zh: '強颱風' },
  { from: 118, en: 'Typhoon', zh: '颱風' },
  { from: 88, en: 'Strong Tropical Storm', zh: '強烈熱帶風暴' },
  { from: 63, en: 'Tropical Storm', zh: '熱帶風暴' },
  { from: 0, en: 'Tropical Depression', zh: '熱帶低氣壓' },
]

export const hkoCategory = (kmh: number, language: Language): string => {
  if (!Number.isFinite(kmh)) return ''
  const band = BANDS.find((candidate) => kmh >= candidate.from)
  if (!band) return ''
  return language === 'zh-Hant' ? band.zh : band.en
}

/**
 * A category key from the pipeline, in the reader's language.
 *
 * The key names the scale a basin uses: HKO's for the western North Pacific, JTWC's
 * for everywhere else. Keeping the label here means the panel and the map read one
 * table, and a key the reader does not know is dropped rather than shown raw.
 */
const CATEGORY_LABELS: Record<string, { en: string; zh: string }> = {
  tropical_depression: { en: 'Tropical Depression', zh: '熱帶低氣壓' },
  tropical_storm: { en: 'Tropical Storm', zh: '熱帶風暴' },
  strong_tropical_storm: { en: 'Strong Tropical Storm', zh: '強烈熱帶風暴' },
  typhoon: { en: 'Typhoon', zh: '颱風' },
  severe_typhoon: { en: 'Severe Typhoon', zh: '強颱風' },
  super_typhoon: { en: 'Super Typhoon', zh: '超強颱風' },
  extratropical: { en: 'Extratropical Cyclone', zh: '溫帶氣旋' },
}

export const categoryLabel = (key: string | undefined, language: Language): string => {
  if (!key) return ''
  const label = CATEGORY_LABELS[key]
  return label ? (language === 'zh-Hant' ? label.zh : label.en) : ''
}
