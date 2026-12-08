/**
 * What the timeline says, and when.
 *
 * Three things here were wrong before and are now stated once, here:
 *
 * - The zone. Every label used the browser's timezone, so "today" and the midnight a day
 *   is divided at depended on where the reader happened to be. This is a Hong Kong
 *   product quoting a Hong Kong warning, so the day boundary is Asia/Hong_Kong whatever
 *   the browser thinks.
 * - What step zero is. It is the run's initialisation time, which is an analysis and can
 *   be many hours in the past. It was labelled "Now", which is a false claim about both
 *   the clock and the nature of the data.
 * - Where the playhead starts. The newest run is always hours old, so the playhead opens
 *   at the current time, between published steps, rather than at the analysis or at the
 *   latest step. The wind layer blends the frames either side of it.
 */

/** The one zone the app's labels and day boundaries are expressed in. */
export const DISPLAY_TIME_ZONE = 'Asia/Hong_Kong'

export interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  weekday: string
  dayIndex: number
}

export const zonedParts = (instant: Date): ZonedParts => {
  const raw = new Intl.DateTimeFormat('en-US', {
    timeZone: DISPLAY_TIME_ZONE,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  }).formatToParts(instant)
  const value = (type: string) => raw.find((part) => part.type === type)?.value ?? ''
  const year = Number(value('year'))
  const month = Number(value('month'))
  const day = Number(value('day'))
  const hour = Number(value('hour')) % 24
  const minute = Number(value('minute'))
  return {
    year,
    month,
    day,
    hour,
    minute,
    weekday: value('weekday'),
    dayIndex: Math.floor(Date.UTC(year, month - 1, day) / 86400000),
  }
}

/** A stable key for the local calendar day an instant falls in. */
export const localDay = (instant: Date): number => zonedParts(instant).dayIndex

export interface TimelineTick {
  offsetHours: number
  validTime: string
  /** Position along the track, 0 to 100. */
  left: number
  /** The short label, e.g. "Sep 30" or "14:00". */
  label: string
  /** The day and narrow weekday, e.g. "30 W" or "30 三", for the day labels. */
  dayLabel: string
  /** True on the first step of a local day, which is where the date belongs. */
  startsDay: boolean
  /**
   * Position of the local midnight that opens this day, on the same axis as `left`.
   *
   * The first step of a Hong Kong day is 02:00 because a six-hourly UTC grid lands on
   * even UTC hours; the day boundary itself is two hours earlier. The separator is drawn
   * here rather than at the midpoint between labels, so pointing at it reads 00:00.
   * Absent for the first day (its midnight is before the run) and for non-day-start
   * ticks.
   */
  dayBoundaryLeft?: number
  /** True for the first and last step, which are always labelled. */
  edge: boolean
}

/** Hong Kong's fixed UTC offset; the territory has no daylight saving time. */
const HONG_KONG_OFFSET_MS = 8 * 60 * 60 * 1000

/** The instant of local midnight for the Hong Kong day containing `instant`. */
const localMidnightMs = (instant: Date): number => {
  const parts = zonedParts(instant)
  return Date.UTC(parts.year, parts.month - 1, parts.day) - HONG_KONG_OFFSET_MS
}

/**
 * The steps worth labelling along the track.
 *
 * A five-day run is 25 steps and there is room for about five labels, so the rule is one
 * per local day plus the two ends, with the date on the step that opens each day and the
 * time on the others. Labelling every day is what lets a reader place "Sep 30" in the run
 * without counting ticks, and labelling the ends keeps the span of the forecast readable
 * even when it is shorter than a day.
 */
export const timelineTicks = (
  frames: { offsetHours: number; validTime: string }[],
  locale: string,
): TimelineTick[] => {
  if (frames.length === 0) return []
  const first = frames[0].offsetHours
  const last = frames[frames.length - 1].offsetHours
  const span = Math.max(1e-6, last - first)
  const firstMs = new Date(frames[0].validTime).getTime()
  const lastMs = new Date(frames[frames.length - 1].validTime).getTime()
  const timeSpan = lastMs - firstMs
  // A multi-week satellite range needs month/day labels; a short forecast run is
  // clearer with the day number and weekday it already uses.
  const longSpan = span > 7 * 24
  const seenDays = new Set<number>()
  return frames.map((frame, index) => {
    const at = new Date(frame.validTime)
    const parts = zonedParts(at)
    const startsDay = !seenDays.has(parts.dayIndex)
    seenDays.add(parts.dayIndex)
    const edge = index === 0 || index === frames.length - 1
    const midnight = localMidnightMs(at)
    const dayBoundaryLeft =
      startsDay &&
      Number.isFinite(midnight) &&
      Number.isFinite(firstMs) &&
      Number.isFinite(lastMs) &&
      timeSpan > 0 &&
      midnight > firstMs &&
      midnight <= lastMs
        ? ((midnight - firstMs) / timeSpan) * 100
        : undefined
    const day = new Intl.DateTimeFormat(locale, {
      timeZone: DISPLAY_TIME_ZONE,
      ...(longSpan ? { year: 'numeric' as const } : {}),
      month: 'numeric',
      day: 'numeric',
    }).format(at)
    const dayNumber = new Intl.DateTimeFormat(locale, {
      timeZone: DISPLAY_TIME_ZONE,
      day: 'numeric',
    })
      .formatToParts(at)
      .find((part) => part.type === 'day')?.value ?? String(zonedParts(at).day)
    const weekday = new Intl.DateTimeFormat(locale, {
      timeZone: DISPLAY_TIME_ZONE,
      weekday: 'narrow',
    }).format(at)
    const time = new Intl.DateTimeFormat(locale, {
      timeZone: DISPLAY_TIME_ZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(at)
    return {
      offsetHours: frame.offsetHours,
      validTime: frame.validTime,
      left: ((frame.offsetHours - first) / span) * 100,
      label: startsDay || edge ? day : time,
      dayLabel: longSpan ? day : `${dayNumber} ${weekday}`,
      startsDay,
      ...(dayBoundaryLeft === undefined ? {} : { dayBoundaryLeft }),
      edge,
    }
  })
}

/**
 * Where the playhead opens: the current time, on the track's continuous axis.
 *
 * The playhead is not a published step. The newest run is always hours old, so anchoring it
 * to one put the reader either hours behind the clock, on the analysis, or at a forecast
 * step ahead of it. The offset is interpolated from the frames' own valid times -- the same
 * mapping `validTimeAt` uses -- and clamped to the run when the clock is outside it.
 */
export const openingPlayheadOffset = (
  frames: { offsetHours: number; validTime: string }[],
  now: Date = new Date(),
): number => {
  if (frames.length === 0) return 0
  const first = frames[0]
  const last = frames[frames.length - 1]
  const firstMs = new Date(first.validTime).getTime()
  const lastMs = new Date(last.validTime).getTime()
  const nowMs = now.getTime()
  if (!Number.isFinite(firstMs) || !Number.isFinite(lastMs) || lastMs <= firstMs) {
    return first.offsetHours
  }
  if (!Number.isFinite(nowMs) || nowMs <= firstMs) return first.offsetHours
  if (nowMs >= lastMs) return last.offsetHours
  const fraction = (nowMs - firstMs) / (lastMs - firstMs)
  return first.offsetHours + fraction * (last.offsetHours - first.offsetHours)
}

/**
 * The published step the opening fetch should use.
 *
 * The playhead itself opens at the clock (`openingPlayheadOffset`), but `loadFieldAt` only
 * accepts a published offset, so the first fetch still needs a step. The last step at or
 * before now is the most recent thing the model has actually said, and it is usually the
 * left edge of the band the playhead sits in. Two details matter and both were found by
 * looking at the clock rather than at the code:
 *
 * - For a short window after each new run is issued, the latest step at or before now is
 *   the analysis. It is hours old and it is empty for anything accumulated, so the first
 *   fetch would land on a blank frame. The next step is taken instead.
 * - If now is outside the run entirely, the nearest end is used rather than a step that
 *   does not exist.
 */
export const openingOffset = (
  frames: { offsetHours: number; validTime: string }[],
  now: Date = new Date(),
  runTime?: string,
): number => {
  if (frames.length === 0) return 0
  const nowMs = now.getTime()
  // A step is compared on its own valid time, because an offset is relative to a run
  // whose base time the caller may not be carrying, and the two disagree by up to a day
  // in local terms.
  const atOrBefore = frames.filter((frame) => new Date(frame.validTime).getTime() <= nowMs)
  const latest = atOrBefore.length > 0 ? atOrBefore[atOrBefore.length - 1] : frames[0]
  if (latest.offsetHours === 0 && frames.length > 1) {
    // Only skip the analysis when it is *old*, which is the case this exists for. Within
    // the hour of a run being issued the analysis genuinely is the latest thing the model
    // has, and fetching the next step would preload a forecast an hour early.
    //
    // And never when the clock is before the run. There is no stale analysis to skip in
    // that case, only a run that has not started, and moving forward to +6h would fetch a
    // forecast for a time the reader has not reached.
    const issued = runTime ? new Date(runTime).getTime() : null
    const stale = issued === null ? true : nowMs - issued > 3600_000
    if (stale) return frames[1].offsetHours
  }
  return latest.offsetHours
}

/**
 * The published step next in one direction from the one on screen, or null at the end.
 *
 * Found by walking the published steps, not by adding six to the hour and snapping the
 * result. The playhead is deliberately continuous -- the slider moves in tenths and playback
 * advances by tenths -- so it is routinely not on a published step, and the two methods part
 * company the moment it is not. Snapping `offsetHours + 6` to the nearest step lands exactly
 * halfway between two of them at +3 and +9, and a tie broken towards the earlier step walks
 * the playhead backwards: +3 went to +6, +9 went to +12, +15 went to +18. A further hour off
 * went the other way, +4.7 to +12, which is seven and a bit for a button labelled six.
 *
 * So the buttons moved by whatever the rounding happened to leave, while the camera was sent
 * to the unrounded hour, and the two disagreed about the moment they were both describing.
 * Direction, not arithmetic, is what a "six hours later" button actually means.
 */
export const adjacentStepOffset = (
  stepOffsets: readonly number[],
  offsetHours: number,
  direction: 1 | -1,
): number | null => {
  if (direction > 0) {
    for (const offset of stepOffsets) if (offset > offsetHours) return offset
    return null
  }
  for (let index = stepOffsets.length - 1; index >= 0; index -= 1) {
    const offset = stepOffsets[index]
    if (offset !== undefined && offset < offsetHours) return offset
  }
  return null
}

/** Where the wall clock sits along the track, as a percentage, or null if it is outside. */
export const nowMarkerLeft = (
  frames: { offsetHours: number; validTime: string }[],
  runTime: string | undefined,
  now: Date = new Date(),
): number | null => {
  if (frames.length < 2 || !runTime) return null
  // Positioned against the frames' own valid times rather than against the run time plus
  // an offset, for the same reason openingPlayheadOffset is: the two disagree in local
  // terms and the frames are what the track actually shows.
  const first = new Date(frames[0].validTime).getTime()
  const last = new Date(frames[frames.length - 1].validTime).getTime()
  const nowMs = now.getTime()
  if (nowMs < first || nowMs > last) return null
  return ((nowMs - first) / Math.max(1, last - first)) * 100
}

/**
 * The offset a pointer at `clientX` sits on, for a slider spanning that rectangle.
 *
 * The usable track of a range input is inset from its box by half the thumb at each end,
 * so the box's own edges are not the ends of the run. Ignoring that puts the first and
 * last published steps a few pixels out of reach of their own ends, which on a track
 * this size is most of an hour at each end.
 */
export const offsetAtPointer = (
  clientX: number,
  left: number,
  width: number,
  maxOffset: number,
  thumbHalf = 0,
): number => {
  const usable = Math.max(1, width - thumbHalf * 2)
  const fraction = (clientX - left - thumbHalf) / usable
  return clampTimeline(fraction * maxOffset, 0, maxOffset)
}

/** Where an offset sits along the track, as a percentage, matching `offsetAtPointer`. */
export const offsetAtPercent = (offsetHours: number, maxOffset: number): number => {
  if (maxOffset <= 0) return 0
  return clampTimeline((offsetHours / maxOffset) * 100, 0, 100)
}

const clampTimeline = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value))

/** The valid time a lead time lands on, interpolated between the frames either side. */
export const validTimeAt = (
  frames: { offsetHours: number; validTime: string }[],
  offsetHours: number,
): Date | null => {
  if (frames.length === 0) return null
  const first = new Date(frames[0].validTime).getTime()
  const last = new Date(frames[frames.length - 1].validTime).getTime()
  const hours = last - first === 0 ? 0 : (offsetHours - frames[0].offsetHours) / (frames[frames.length - 1].offsetHours - frames[0].offsetHours)
  return new Date(first + (last - first) * hours)
}

/** "5 days" rather than "144h", which is the same number and reads better. */
export const formatSpan = (
  hours: number,
  t: (key: string, params?: Record<string, string | number>) => string,
): string =>
  hours >= 48 && hours % 24 === 0
    ? t('control.playbackDays', { days: hours / 24 })
    : t('control.playbackWindow', { hours })

/**
 * A legend label for a value, at a readable width.
 *
 * The legend prints the ticks the pipeline published, and for a field whose whole range
 * is narrower than a unit those are exact floats: 500 hPa humidity published
 * 0.00001272784821127884 next to 0.005716436076909304, which is 30 characters wide and
 * overlaps its neighbour into an unreadable smear. Rounding to significant figures keeps
 * the label short and keeps it honest, since a label that is rounded is a label about a
 * rounded value and the ramp it sits on is itself quantised.
 */
export const formatTick = (value: number): string => {
  if (!Number.isFinite(value)) return '-'
  const magnitude = Math.abs(value)
  if (magnitude === 0) return '0'
  // Whole units only once the field is in the hundreds, where a decimal would be
  // noise. Below that keep one decimal: the Dvorak shear tick is 25.7 m/s, and
  // rounding it to 26 puts a label on the bar that disagrees with the article and
  // with the published display metadata.
  if (magnitude >= 100) return String(Math.round(value))
  if (magnitude >= 1) return String(Math.round(value * 10) / 10)
  // Below one, significant figures rather than decimals, so a wind and a humidity label
  // are both two or three characters wide instead of one being twenty.
  const significant = magnitude >= 0.01 ? 3 : 5
  const decimals = Math.min(8, Math.max(0, significant - Math.ceil(Math.log10(magnitude))))
  const rounded = Number(value.toFixed(decimals))
  // Exponential rather than a run of zeros, for the very small.
  if (Math.abs(rounded) < 0.001) return rounded.toExponential(1).replace('e-', '\u00d710^-')
  return String(rounded)
}
