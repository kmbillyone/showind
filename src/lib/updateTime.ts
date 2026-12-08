import { zonedParts } from './timeline'

const pad2 = (value: number): string => String(value).padStart(2, '0')

const partsOf = (time: string | undefined) => {
  if (!time) return null
  const at = new Date(time)
  return Number.isNaN(at.getTime()) ? null : zonedParts(at)
}

/**
 * A date and time for the data-updates table: dd/mm HH:mm in Hong Kong time.
 *
 * The table is narrow and every row is read together, so the long weekday/year form used
 * by the track tooltips spends width without adding anything the page needs.
 */
export const formatUpdateDateTime = (time: string | undefined): string => {
  const parts = partsOf(time)
  if (!parts) return '—'
  return `${pad2(parts.day)}/${pad2(parts.month)} ${pad2(parts.hour)}:${pad2(parts.minute)}`
}

/** The HH:mm run or observation an update is based on. */
export const formatUpdateBasisTime = (time: string | undefined): string => {
  const parts = partsOf(time)
  if (!parts) return '—'
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`
}
