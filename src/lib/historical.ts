import type { HistoricalReplay, HistoricalSlot } from '../types/weather'

const SLOT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/

/**
 * The public application hosts, current and legacy. Historical replay is an internal
 * tool, so it is always hidden here even if a bundle was accidentally built with the
 * internal flag on. The old host stays listed in case it is ever pointed back at the
 * Worker during a migration.
 */
const PUBLIC_APP_HOSTS = new Set([
  'showind.littleai.space',
  'www.showind.littleai.space',
  'knowind.littleai.space',
  'www.knowind.littleai.space',
])

/**
 * Whether this build may read a local historical slot.
 *
 * Historical replay is an internal tool, not a product feature. It stays off unless the
 * build deliberately sets `VITE_HISTORICAL_MODE=1`; `build:internal` does that. The public
 * host check is a second lock so a mis-built bundle still cannot expose the picker or act
 * on `?replay`.
 */
export const historicalEnabled = (
  _dev: boolean = import.meta.env.DEV,
  mode: string | undefined = import.meta.env.VITE_HISTORICAL_MODE,
  hostname: string = typeof window === 'undefined' ? '' : window.location.hostname,
): boolean => {
  if (PUBLIC_APP_HOSTS.has((hostname ?? '').trim().toLowerCase())) return false
  return mode === '1'
}

export const historicalBaseUrl = (): string =>
  (import.meta.env.VITE_HISTORICAL_BASE_URL || '/historical').replace(/\/+$/, '')

export const isHistoricalSlotId = (value: string | null | undefined): value is string =>
  Boolean(value && SLOT_ID.test(value))

export const replaySlotId = (
  search: string | undefined = typeof window === 'undefined' ? '' : window.location.search,
  enabled: boolean = historicalEnabled(),
): string | null => {
  if (!enabled) return null
  const value = new URLSearchParams(search ?? '').get('replay')
  return isHistoricalSlotId(value) ? value : null
}

/**
 * A future wall-clock session id names the storm directory under
 * `simulations/`. It is not wired to the historical replay lead slider: that
 * slider is a fixed live snapshot, not a clock.
 */
export const liveSimulationId = (
  search: string | undefined = typeof window === 'undefined' ? '' : window.location.search,
  enabled: boolean = historicalEnabled(),
): string | null => {
  if (!enabled) return null
  const value = new URLSearchParams(search ?? '').get('sim')
  return isHistoricalSlotId(value) ? value : null
}

export const liveSimulationUrl = (simulationId: string): string =>
  `${historicalBaseUrl()}/simulations/${encodeURIComponent(simulationId)}/wind-area-live.json`

export const historicalIndexUrl = (): string => `${historicalBaseUrl()}/index.json`

export const historicalManifestUrl = (slotId: string): string =>
  `${historicalBaseUrl()}/slots/${encodeURIComponent(slotId)}/aifs/latest.json`

export const historicalSlotUrl = (slotId: string): string =>
  `${historicalBaseUrl()}/slots/${encodeURIComponent(slotId)}/slot.json`

const number = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined

export const normalizeHistoricalSlot = (value: unknown): HistoricalSlot | null => {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>
  const id = text(entry.id)
  const label = text(entry.label)
  const init = text(entry.init)
  const asOf = text(entry.asOf)
  const hours = number(entry.hours)
  const opening = number(entry.openingOffsetHours)
  if (!isHistoricalSlotId(id) || !label || !init || !asOf) return null
  if (hours === undefined || opening === undefined) return null
  const components =
    entry.components && typeof entry.components === 'object'
      ? (entry.components as Record<string, unknown>)
      : undefined
  return {
    slotId: id,
    label,
    ...(text(entry.storm) ? { storm: text(entry.storm) } : {}),
    init,
    hours,
    openingOffsetHours: opening,
    asOf,
    ...(components ? { components } : {}),
    ...(number(entry.sizeBytes) === undefined ? {} : { sizeBytes: number(entry.sizeBytes) }),
    ...(text(entry.builtAt) ? { builtAt: text(entry.builtAt) } : {}),
    ...(text(entry.profile) ? { profile: text(entry.profile) } : {}),
  }
}

export const replayFromSlot = (slot: HistoricalSlot): HistoricalReplay => ({
  slotId: slot.slotId,
  label: slot.label,
  ...(slot.storm ? { storm: slot.storm } : {}),
  init: slot.init,
  hours: slot.hours,
  openingOffsetHours: slot.openingOffsetHours,
  asOf: slot.asOf,
  ...(slot.components ? { components: slot.components } : {}),
})

export const fetchHistoricalIndex = async (
  signal?: AbortSignal,
): Promise<HistoricalSlot[]> => {
  const response = await fetch(historicalIndexUrl(), { signal, cache: 'no-store' })
  if (!response.ok) throw new Error(`Historical index failed with ${response.status}`)
  const value: unknown = await response.json()
  if (!value || typeof value !== 'object') throw new Error('Historical index is malformed')
  const slots = (value as { slots?: unknown }).slots
  if (!Array.isArray(slots)) throw new Error('Historical index has no slots')
  return slots
    .map((entry) => normalizeHistoricalSlot(entry))
    .filter((entry): entry is HistoricalSlot => entry !== null)
    .sort((left, right) => left.init.localeCompare(right.init))
}

export const historicalPageUrl = (slotId: string | null): string => {
  if (typeof window === 'undefined') return '/'
  const url = new URL(window.location.href)
  if (slotId) {
    url.searchParams.set('replay', slotId)
    url.searchParams.delete('demo')
    url.searchParams.delete('field')
  } else {
    url.searchParams.delete('replay')
  }
  return url.toString()
}

export const exitHistoricalUrl = (): string => historicalPageUrl(null)

export const formatSlotSize = (bytes: number | undefined): string => {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return '—'
  if (bytes >= 2 ** 30) return `${(bytes / 2 ** 30).toFixed(1)} GiB`
  return `${Math.round(bytes / 2 ** 20)} MiB`
}
