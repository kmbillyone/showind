/**
 * Split advisory prose at the terms that name a published map feature.
 *
 * The environment advisory names 脊線, 副高邊緣, 海面溫度 and related features in ordinary
 * sentences. The panel can make those words controls without turning the whole sentence into
 * one: this helper returns the text in order, with the exact matched term and the link it
 * belongs to.
 *
 * Matching is case-insensitive because the English translation is written by a model; the
 * original spelling is preserved for display. ASCII terms are matched as whole words, so
 * ``col`` does not match inside ``cold``. A term named twice may carry two links with
 * different occurrences; the occurrence-specific link is used for that mention and a link
 * without an occurrence remains the fallback for every mention.
 */
export interface AdvisoryLink {
  term: string
  layer: string
  /** Hours from the advisory base, before the panel adds its own base offset. */
  offsetHours?: number
  /** 1-based mention this link belongs to; absent means every mention. */
  occurrence?: number
  /** An observation time for an observed layer such as the satellite imagery. */
  observedAt?: string
}

export interface AdvisoryTextPiece {
  text: string
  link?: AdvisoryLink
}

const escape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Boundary guards for ASCII terms.
 *
 * Chinese needs none: the terms are already long enough to be unambiguous and `\b` is
 * defined in terms of ASCII word characters, which would behave badly at the edges of a
 * Chinese term. English short words like `col` do need them, because they otherwise match
 * inside `cold`.
 */
const termPattern = (term: string): string => {
  const left = /^[A-Za-z0-9]/.test(term) ? '\\b' : ''
  const right = /[A-Za-z0-9]$/.test(term) ? '\\b' : ''
  return `${left}${escape(term)}${right}`
}

export const splitAdvisoryLinks = (
  text: string,
  links: readonly AdvisoryLink[],
): AdvisoryTextPiece[] => {
  const useful = links.filter((link) => link.term.trim().length > 0)
  if (useful.length === 0) return [{ text }]
  // Longest first, so 副熱帶高壓脊 wins over 高壓脊 and subtropical high edge over ridge.
  const ordered = [...useful].sort((left, right) => right.term.length - left.term.length)
  const terms = [...new Set(ordered.map((link) => link.term))]
  const groups = new Map<
    string,
    { generic?: AdvisoryLink; byOccurrence: Map<number, AdvisoryLink> }
  >()
  for (const link of ordered) {
    const key = link.term.toLowerCase()
    let group = groups.get(key)
    if (!group) {
      group = { byOccurrence: new Map() }
      groups.set(key, group)
    }
    if (link.occurrence === undefined) {
      group.generic ??= link
    } else {
      group.byOccurrence.set(link.occurrence, link)
    }
  }
  const pattern = new RegExp(`(${terms.map(termPattern).join('|')})`, 'gi')
  const occurrences = new Map<string, number>()
  const pieces: AdvisoryTextPiece[] = []
  let cursor = 0
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > cursor) pieces.push({ text: text.slice(cursor, index) })
    const matched = match[0]
    const key = matched.toLowerCase()
    const count = (occurrences.get(key) ?? 0) + 1
    occurrences.set(key, count)
    const group = groups.get(key)
    const link = group?.byOccurrence.get(count) ?? group?.generic
    pieces.push({ text: matched, link })
    cursor = index + matched.length
  }
  if (cursor < text.length) pieces.push({ text: text.slice(cursor) })
  return pieces.length > 0 ? pieces : [{ text }]
}
