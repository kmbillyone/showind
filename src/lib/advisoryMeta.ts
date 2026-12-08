import type { Advisory } from './advisory'
import { advisoryReport } from './advisory'
import { DISPLAY_TIME_ZONE, zonedParts } from './timeline'

/**
 * The moment the advisory panel calls "issued".
 *
 * The paragraph can quote a later authority analysis while the satellite worker has a
 * newer image, and the run's manifest may have been republished again after either. The
 * reader wants the newest of those clocks rather than the authority's alone, so the panel
 * takes the latest valid instant it has.
 */
export const latestAdvisoryTimestamp = (
  advisory: Advisory | null,
  satelliteObservedAt?: string | null,
  modelUpdatedAt?: string | null,
): string | null => {
  const report = advisory ? advisoryReport(advisory, 'zh-Hant') : null
  const candidates = [
    advisory?.current?.time,
    report?.issuedIso,
    satelliteObservedAt,
    modelUpdatedAt,
  ]
  let best: string | null = null
  let bestAt = Number.NEGATIVE_INFINITY
  for (const candidate of candidates) {
    if (!candidate) continue
    const at = Date.parse(candidate)
    if (!Number.isFinite(at)) continue
    if (at > bestAt) {
      best = candidate
      bestAt = at
    }
  }
  return best
}

const pad = (value: number): string => String(value).padStart(2, '0')

/**
 * The panel's update stamp in Hong Kong time.
 *
 * The date is only spoken when it differs from the reader's Hong Kong day; otherwise the
 * clock alone is enough. The mobile sentence asks for the clock without the date in every
 * case, because the header has no room for both.
 */
export const formatAdvisoryUpdateTime = (
  iso: string | null | undefined,
  language: 'en' | 'zh-Hant',
  options: { includeDate?: boolean; now?: Date } = {},
): string => {
  if (!iso) return ''
  const instant = new Date(iso)
  if (Number.isNaN(instant.getTime())) return ''
  const parts = zonedParts(instant)
  const clock = `${pad(parts.hour)}:${pad(parts.minute)}`
  if (options.includeDate === false) return clock
  const today = zonedParts(options.now ?? new Date())
  if (parts.dayIndex === today.dayIndex) return clock
  if (language === 'zh-Hant') {
    return `${parts.day}/${parts.month} ${clock}`
  }
  const month = new Intl.DateTimeFormat('en-GB', {
    timeZone: DISPLAY_TIME_ZONE,
    month: 'short',
  }).format(instant)
  return `${parts.day} ${month} ${clock}`
}
