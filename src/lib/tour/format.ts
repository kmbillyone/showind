import type { Language } from '../i18n'
import { DISPLAY_TIME_ZONE, zonedParts } from '../timeline'
import type { TourText } from './types'

const localeFor = (language: Language): string =>
  language === 'zh-Hant' ? 'zh-HK' : 'en-GB'

const timeFormat = (language: Language, timeZone: string): Intl.DateTimeFormat =>
  new Intl.DateTimeFormat(localeFor(language), {
    timeZone,
    month: language === 'zh-Hant' ? 'long' : 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })

/** A forecast moment as the slide header and the source line print it. */
export const formatTourMoment = (
  iso: string,
  language: Language,
): { local: string; utc: string } => {
  const instant = new Date(iso)
  if (!Number.isFinite(instant.getTime())) return { local: '—', utc: '—' }
  return {
    local: `${timeFormat(language, DISPLAY_TIME_ZONE).format(instant)} HKT`,
    utc: `${timeFormat(language, 'UTC').format(instant)} UTC`,
  }
}

/** The short clock used on progress nodes. */
export const formatTourNodeTime = (iso: string, language: Language): string => {
  const instant = new Date(iso)
  if (!Number.isFinite(instant.getTime())) return '—'
  return new Intl.DateTimeFormat(localeFor(language), {
    timeZone: DISPLAY_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(instant)
}

/**
 * Hero date/time with a relative day name in Hong Kong time.
 *
 * The tour is a briefing, so "今日 20:00" is more useful at a glance than a full
 * timestamp. The absolute value stays available in the valid-time row beneath it.
 */
export const formatTourHeroTime = (
  iso: string,
  language: Language,
  now: Date = new Date(),
): { day: string; clock: string; zone: string } => {
  const instant = new Date(iso)
  if (!Number.isFinite(instant.getTime())) {
    return { day: '—', clock: '—', zone: 'HKT' }
  }
  const parts = zonedParts(instant)
  const today = zonedParts(now)
  const difference = parts.dayIndex - today.dayIndex
  const relative =
    language === 'zh-Hant'
      ? difference === 0
        ? '今日'
        : difference === 1
          ? '明日'
          : difference === 2
            ? '後日'
            : difference === -1
              ? '昨日'
              : `${parts.month}月${parts.day}日`
      : difference === 0
        ? 'Today'
        : difference === 1
          ? 'Tomorrow'
          : difference === 2
            ? 'Day after tomorrow'
            : difference === -1
              ? 'Yesterday'
              : new Intl.DateTimeFormat('en-GB', {
                  timeZone: DISPLAY_TIME_ZONE,
                  day: 'numeric',
                  month: 'short',
                }).format(instant)
  return {
    day: relative,
    clock: `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`,
    zone: 'HKT',
  }
}

/** A run's issue time, in UTC, for the provenance strip. */
export const formatTourIssued = (iso: string): string => {
  const instant = new Date(iso)
  if (!Number.isFinite(instant.getTime())) return '—'
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant)
  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? ''
  return `${value('year')}-${value('month')}-${value('day')} ${value('hour')}:${value('minute')} UTC`
}

// Same convention as pipeline/advisory/values.py: the intercardinal is the base
// and the adjacent cardinal is the qualifier, so NNE is 東北偏北 rather than 北北東.
const COMPASS_ZH = [
  '北', '東北偏北', '東北', '東北偏東',
  '東', '東南偏東', '東南', '東南偏南',
  '南', '西南偏南', '西南', '西南偏西',
  '西', '西北偏西', '西北', '西北偏北',
]

const COMPASS_EN = [
  'N', 'NNE', 'NE', 'ENE',
  'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW',
  'W', 'WNW', 'NW', 'NNW',
]

/** The 16-point compass name of a bearing. */
export const compassName = (bearing: number, language: Language): string => {
  const normalised = ((bearing % 360) + 360) % 360
  const index = Math.round(normalised / 22.5) % 16
  return language === 'zh-Hant' ? COMPASS_ZH[index] : COMPASS_EN[index]
}

/** A compact, localised "1,240 km". */
export const formatKilometres = (km: number, language: Language): string => {
  if (!Number.isFinite(km)) return '—'
  return `${new Intl.NumberFormat(localeFor(language), {
    maximumFractionDigits: km < 100 ? 1 : 0,
  }).format(km)} km`
}

/** Model winds are stored in km/h; the reference brief speaks in knots. */
export const kmhToKnots = (kmh: number | undefined): number | undefined =>
  Number.isFinite(kmh) ? Math.round((kmh as number) / 1.852) : undefined

export const formatKnots = (knots: number | undefined): string =>
  knots === undefined ? '—' : `${knots} kt`

export const formatPressure = (pressure: number | undefined): string =>
  pressure === undefined ? '—' : `${Math.round(pressure)} hPa`

/** The sentence a slide prints when its data is unavailable. Nothing is invented. */
export const copyFor = (
  text: TourText,
  language: Language,
): string => (language === 'en' ? text.en ?? text.zh : text.zh)
