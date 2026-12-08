/**
 * The points in time an advisory names in its prose.
 *
 * The advisory is written as sentences, not as a list of timestamps, so the time a clause
 * is talking about has to be read back out of the sentence before it can become a control.
 * Only phrases that name a point are recognised: "3小時後" and "in 6 hours" are points,
 * while "過去12小時", "未來27小時" and "22 km/h" are durations or speeds and stay text.
 *
 * The patterns are deliberately small and literal. The pipeline writes this prose, so its
 * vocabulary is known; a general natural-language date parser would guess at sentences that
 * are already unambiguous.
 */
export interface AdvisoryTimeSegment {
  text: string
  /** The lead time the phrase names, in hours, or absent for ordinary prose. */
  offsetHours?: number
}

const TIME_LINK_SOURCE = [
  // Chinese: 約3小時後 / 3 小時後. The 約 is part of the phrase the reader clicks.
  String.raw`(?:約\s*)?(\d+(?:\.\d+)?)\s*小時\s*後`,
  // English: by about +3 h / +3 hours.
  String.raw`\+(\d+(?:\.\d+)?)\s*h(?:ours?)?\b`,
  // English: In 6 hours / in about 36 hours.
  String.raw`in\s+(?:about\s+)?(\d+(?:\.\d+)?)\s+hours?\b`,
  // English: 3 hours later.
  String.raw`(\d+(?:\.\d+)?)\s+hours?\s+later\b`,
].join('|')

const timeLinkPattern = () => new RegExp(TIME_LINK_SOURCE, 'gi')

/**
 * The hours between the advisory's base and the model run.
 *
 * The advisory is anchored to the latest agency analysis, which need not coincide with
 * the model run: a run issued at 06Z can quote a 15Z analysis. A phrase such as "3 hours
 * later" is measured from that analysis, so the timeline target is this offset plus 3.
 * Returns 0 when either time is missing or unparseable, which leaves the phrase's own
 * hours as the target rather than inventing a shift.
 */
export const advisoryBaseOffsetHours = (
  issuedIso: string | undefined,
  runTime: string | null | undefined,
): number => {
  if (!issuedIso || !runTime) return 0
  const issued = Date.parse(issuedIso)
  const run = Date.parse(runTime)
  if (!Number.isFinite(issued) || !Number.isFinite(run)) return 0
  return (issued - run) / 3_600_000
}

/** Split prose into plain runs and the time phrases that can be made clickable. */
export const splitAdvisoryTimeLinks = (text: string): AdvisoryTimeSegment[] => {
  const segments: AdvisoryTimeSegment[] = []
  let cursor = 0
  for (const match of text.matchAll(timeLinkPattern())) {
    const index = match.index ?? 0
    if (index > cursor) segments.push({ text: text.slice(cursor, index) })
    const hours = Number(match[1] ?? match[2] ?? match[3] ?? match[4])
    segments.push(
      Number.isFinite(hours)
        ? { text: match[0], offsetHours: hours }
        : { text: match[0] },
    )
    cursor = index + match[0].length
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) })
  return segments
}
