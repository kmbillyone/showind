// What the timeline claims, and where it puts the playhead.
//
// The three things here were wrong and are the reason this module exists: the zone the
// day is divided at, what step zero is called, and where the reader is put on arrival.

import { describe, expect, it } from 'vitest'

import {
  DISPLAY_TIME_ZONE,
  adjacentStepOffset,
  formatSpan,
  localDay,
  nowMarkerLeft,
  offsetAtPercent,
  offsetAtPointer,
  openingOffset,
  openingPlayheadOffset,
  timelineTicks,
  validTimeAt,
  zonedParts,
} from './timeline'

const RUN = '2026-09-30T06:00:00Z'

/** A 5-day run at the real 6-hour spacing: 25 steps. */
const frames = (base = RUN, hours = 144) =>
  Array.from({ length: hours / 6 + 1 }, (_, index) => ({
    offsetHours: index * 6,
    validTime: new Date(new Date(base).getTime() + index * 6 * 3600_000).toISOString(),
  }))

describe('the zone', () => {
  it('is Hong Kong whatever the browser thinks', () => {
    expect(DISPLAY_TIME_ZONE).toBe('Asia/Hong_Kong')
  })

  it('puts the run base at 14:00 local, which is 06:00 UTC plus eight', () => {
    // The whole reason the timezone was pinned: 06:00Z is 14:00 in Hong Kong, and a
    // reader there would otherwise see the run labelled with a time eight hours off.
    const parts = zonedParts(new Date(RUN))
    expect(parts.hour).toBe(14)
    expect(parts.minute).toBe(0)
  })

  it('puts a step at 02:00 local, not at midnight', () => {
    // 18:00Z is 02:00 the next day in Hong Kong. A midnight-aligned grid would need the
    // zone to be a multiple of six hours, and UTC+8 is not.
    // +12h from the 06:00Z base, which is 18:00Z. Found by offset rather than by
    // comparing timestamps, because the helper emits ".000Z" and a string match on a
    // formatted instant is a test that fails for reasons unrelated to time zones.
    const step = frames().find((frame) => frame.offsetHours === 12)
    const parts = zonedParts(new Date(step!.validTime))
    expect(parts.hour).toBe(2)
    // And it is the following local day, which is why the steps walk 02, 08, 14, 20 and
    // the date has to be re-read at every one of them.
    expect(parts.day).toBe(1)
    expect(parts.month).toBe(10)
  })

  it('distinguishes local days the way a reader would', () => {
    // 16:00Z on the 29th is already the 30th in Hong Kong, so a run's first step can
    // belong to a later local day than its UTC date suggests.
    expect(localDay(new Date('2026-09-29T16:00:00Z'))).toBe(localDay(new Date('2026-09-30T06:00:00Z')))
    // 16:00Z is midnight in Hong Kong, so it has already rolled over to the next local
    // day while the UTC date has not. This is the exact boundary a midnight-aligned
    // timeline would have to decide about, and it is why the zone is stated.
    // 14:00Z is 22:00 on the 30th here, and 17:00Z on the 29th is 01:00 on the 30th:
    // nine hours apart, eight of local time, and the same calendar day for the reader.
    expect(localDay(new Date('2026-09-30T14:00:00Z'))).toBe(
      localDay(new Date('2026-09-29T17:00:00Z')),
    )
    expect(localDay(new Date('2026-09-30T16:00:00Z'))).toBe(
      localDay(new Date('2026-09-30T15:59:00Z')) + 1,
    )
  })
})

describe('the labels', () => {
  it('carries the date on the step that opens each local day', () => {
    const ticks = timelineTicks(frames(), 'en-GB')
    const dated = ticks.filter((tick) => tick.startsDay)
    // Five days of a 5-day run, the first included.
    expect(dated.length).toBeGreaterThanOrEqual(5)
    expect(dated.every((tick) => /\d/.test(tick.label))).toBe(true)
  })

  it('puts the day separator at local midnight, not at the first step', () => {
    const data = frames()
    const ticks = timelineTicks(data, 'en-GB')
    const boundaryTick = ticks.find((tick) => tick.dayBoundaryLeft !== undefined)
    expect(boundaryTick).toBeDefined()
    const firstMs = new Date(data[0].validTime).getTime()
    const lastMs = new Date(data[data.length - 1].validTime).getTime()
    const at = new Date(
      firstMs + (lastMs - firstMs) * ((boundaryTick?.dayBoundaryLeft ?? 0) / 100),
    )
    expect(zonedParts(at).hour).toBe(0)
    expect(zonedParts(at).minute).toBe(0)
    // The opening day has no separator because its midnight is before the run.
    expect(ticks[0].dayBoundaryLeft).toBeUndefined()
  })

  it('dates the days in the short numeric form, not in words', () => {
    // "1/10" rather than "1 Oct": the labels sit on a track, not in a sentence, and the
    // month written out costs the width of two ticks. Numeric in the reader's own locale,
    // so the order is the one they read dates in anywhere else.
    const ticks = timelineTicks(frames(), 'en-GB')
    const dated = ticks.filter((tick) => tick.startsDay)
    expect(dated.length).toBeGreaterThan(0)
    for (const tick of dated) {
      expect(tick.label).toMatch(/^\d{1,2}\/\d{1,2}$/)
    }
  })

  it('labels the time on the steps in between', () => {
    const ticks = timelineTicks(frames(), 'en-GB')
    const timed = ticks.filter((tick) => !tick.startsDay)
    expect(timed.length).toBeGreaterThan(0)
    // Two runs of digits and a colon, not a date.
    expect(timed[0].label).toMatch(/^\d{2}:\d{2}$/)
  })

  it('labels a day with its number and narrow weekday', () => {
    const english = timelineTicks(frames(), 'en-GB').find((tick) => tick.startsDay)
    expect(english?.dayLabel).toMatch(/^\d{1,2} [A-Z]$/)

    const chinese = timelineTicks(frames(), 'zh-Hant-TW').find((tick) => tick.startsDay)
    expect(chinese?.dayLabel).toMatch(/^\d{1,2} [一二三四五六日]$/)
  })

  it('always labels the first and last, whatever the day grouping does', () => {
    const ticks = timelineTicks(frames(), 'en-GB')
    expect(ticks[0].edge).toBe(true)
    expect(ticks[ticks.length - 1].edge).toBe(true)
  })

  it('spreads the labels along the track by step, not evenly by index', () => {
    const ticks = timelineTicks(frames(), 'en-GB')
    expect(ticks[0].left).toBe(0)
    expect(ticks[ticks.length - 1].left).toBe(100)
    // An evenly spread row would put the middle step at 50%; six hours is a quarter of a
    // day and the middle of 0-144 is step 12, which is 72 of 144.
    const middle = ticks.find((tick) => tick.offsetHours === 72)
    expect(middle?.left).toBeCloseTo(50)
  })

  it('uses month/day labels for a multi-week satellite range', () => {
    const ticks = timelineTicks(
      [
        { offsetHours: 0, validTime: '2025-10-30T00:00:00Z' },
        { offsetHours: 24 * 30, validTime: '2025-11-29T00:00:00Z' },
      ],
      'en-GB',
    )
    expect(ticks[0].dayLabel).toMatch(/^\d{1,2}\/\d{1,2}\/\d{4}$/)
  })

  it('handles a run with a single step', () => {
    const ticks = timelineTicks([{ offsetHours: 0, validTime: RUN }], 'en-GB')
    expect(ticks).toHaveLength(1)
    expect(ticks[0].edge).toBe(true)
  })

  it('handles no run at all', () => {
    expect(timelineTicks([], 'en-GB')).toEqual([])
  })
})

describe('where the playhead opens', () => {
  it('opens at the current time between two published steps', () => {
    // The run is based at 06:00Z and steps every six hours. At 14:30Z the playhead is
    // 8.5 hours into the run, halfway between the +6h and +12h steps, not on either.
    const opening = openingPlayheadOffset(frames(), new Date('2026-09-30T14:30:00Z'))
    expect(opening).toBeCloseTo(8.5, 6)
    // The same offset the clock readout will name: the inverse and the forward mapping
    // have to agree or the pill describes a different moment from the track.
    expect(new Date(validTimeAt(frames(), opening)!).getTime()).toBe(
      new Date('2026-09-30T14:30:00Z').getTime(),
    )
  })

  it('clamps to the first step when now is before the run', () => {
    expect(openingPlayheadOffset(frames(), new Date('2026-09-01T00:00:00Z'))).toBe(0)
  })

  it('clamps to the last step when now is past the end of it', () => {
    expect(openingPlayheadOffset(frames(), new Date('2026-10-30T00:00:00Z'))).toBe(144)
  })

  it('has an answer for no run at all', () => {
    expect(openingPlayheadOffset([], new Date())).toBe(0)
  })

  it('uses the only step when the run has one', () => {
    expect(
      openingPlayheadOffset(
        [{ offsetHours: 0, validTime: RUN }],
        new Date('2026-09-30T14:30:00Z'),
      ),
    ).toBe(0)
  })

  it('falls back to the first step when the run has no usable times', () => {
    const broken = [
      { offsetHours: 0, validTime: 'not-a-date' },
      { offsetHours: 6, validTime: 'not-a-date' },
    ]
    expect(openingPlayheadOffset(broken, new Date('2026-09-30T14:30:00Z'))).toBe(0)
  })
})

describe('the opening fetch', () => {
  it('uses the last step at or before now', () => {
    // The run was issued at 11:45Z. At 14:30Z the newest step is the one valid at
    // 12:00Z, which is +6h; +12h is not valid until 18:00Z and has not happened yet.
    const opening = openingOffset(frames(), new Date('2026-09-30T14:30:00Z'), RUN)
    expect(opening).toBe(6)
    // And a little later, once +12h has been said, that is what is fetched instead.
    expect(openingOffset(frames(), new Date('2026-09-30T19:00:00Z'), RUN)).toBe(12)
  })

  it('skips the analysis in the window after a run is issued', () => {
    // 11:50Z, seventeen minutes after the 06:00Z run was published. The latest step at or
    // before now is still step 0, and step 0 is an analysis that is empty for anything
    // accumulated, so fetching it would land on a blank frame once every six hours. The
    // next step is taken instead.
    const opening = openingOffset(frames(), new Date('2026-09-30T11:50:00Z'), RUN)
    expect(opening).toBe(6)
  })

  it('keeps the analysis within the hour a run is actually issued', () => {
    // The exception, because the guard above is about an analysis that is *old*. Five
    // minutes after issue the analysis genuinely is the latest thing the model has, and
    // fetching +6h would preload a forecast an hour early.
    const opening = openingOffset(frames(), new Date('2026-09-30T06:05:00Z'), RUN)
    expect(opening).toBe(0)
  })

  it('uses the analysis when the run really is the current hour', () => {
    const opening = openingOffset(frames(RUN, 24), new Date('2026-09-30T06:30:00Z'), RUN)
    expect(opening).toBe(0)
  })

  it('uses the first step when now is before the whole run', () => {
    const opening = openingOffset(frames(), new Date('2026-09-01T00:00:00Z'), RUN)
    expect(opening).toBe(0)
  })

  it('uses the last step when now is past the end of it', () => {
    const opening = openingOffset(frames(), new Date('2026-10-30T00:00:00Z'), RUN)
    expect(opening).toBe(144)
  })

  it('has an answer for no run at all', () => {
    expect(openingOffset([], new Date(), RUN)).toBe(0)
  })
})

describe('the clock marker', () => {
  it('sits between the first and last step when the clock is inside the run', () => {
    const left = nowMarkerLeft(frames(), RUN, new Date('2026-10-01T06:00:00Z'))
    expect(left).not.toBeNull()
    expect(left).toBeGreaterThan(0)
    expect(left).toBeLessThan(100)
  })

  it('is absent when the clock is before the run', () => {
    // A run from the future, or a clock that has been set back. A marker off the end of
    // the track would be a line drawn in the margin.
    expect(nowMarkerLeft(frames(), RUN, new Date('2026-09-01T00:00:00Z'))).toBeNull()
  })

  it('is absent when the clock is past the end of the run', () => {
    expect(nowMarkerLeft(frames(), RUN, new Date('2026-11-30T00:00:00Z'))).toBeNull()
  })

  it('is absent for a run with no base time to compare against', () => {
    expect(nowMarkerLeft(frames(), undefined, new Date(RUN))).toBeNull()
  })
})

describe('how the span is written', () => {
  const t = (key: string, params?: Record<string, string | number>) => `${key}:${JSON.stringify(params ?? {})}`

  it('says days for a whole number of days', () => {
    // "144h playback window" is the same number as "5 days" and is much harder to read.
    expect(formatSpan(144, t)).toContain('playbackDays:{"days":6}')
    expect(formatSpan(48, t)).toContain('playbackDays:{"days":2}')
  })

  it('says hours when it is not a whole number of days', () => {
    expect(formatSpan(24, t)).toContain('playbackWindow:{"hours":24}')
    expect(formatSpan(18, t)).toContain('playbackWindow:{"hours":18}')
  })
})

describe('reading a position off the timeline', () => {
  const LEFT = 100
  const WIDTH = 700
  const MAX = 144
  const THUMB_HALF = 6.5

  it('maps the ends of the usable track to the ends of the run', () => {
    // The usable track of a range input is inset from its box by half the thumb at each
    // end. Using the box edges instead would put the first and last published steps out
    // of reach of their own ends.
    expect(offsetAtPointer(LEFT + THUMB_HALF, LEFT, WIDTH, MAX, THUMB_HALF)).toBe(0)
    expect(offsetAtPointer(LEFT + WIDTH - THUMB_HALF, LEFT, WIDTH, MAX, THUMB_HALF)).toBeCloseTo(MAX, 6)
  })

  it('clamps a pointer dragged past either end', () => {
    expect(offsetAtPointer(LEFT - 500, LEFT, WIDTH, MAX, THUMB_HALF)).toBe(0)
    expect(offsetAtPointer(LEFT + WIDTH + 500, LEFT, WIDTH, MAX, THUMB_HALF)).toBe(MAX)
  })

  it('lands in between the published steps, not on one', () => {
    // The whole point of a continuous timeline: the midpoint of a six-hour step is a
    // position the reader can ask about, because the wind is sampled there every frame.
    // 45h is halfway between two published steps, +42h and +48h.
    const middle = offsetAtPointer(
      LEFT + THUMB_HALF + (WIDTH - THUMB_HALF * 2) * (45 / MAX),
      LEFT, WIDTH, MAX, THUMB_HALF,
    )
    expect(middle).toBeCloseTo(45, 6)
    expect(middle % 6).not.toBe(0)
  })

  it('round-trips with the percentage used to position the readout', () => {
    // One number for the needle and the label, so they cannot describe different hours.
    for (const hours of [0, 1.5, 36, 71.25, 144]) {
      const percent = offsetAtPercent(hours, MAX)
      expect(offsetAtPointer(LEFT + THUMB_HALF + ((WIDTH - THUMB_HALF * 2) * percent) / 100, LEFT, WIDTH, MAX, THUMB_HALF))
        .toBeCloseTo(hours, 6)
    }
  })

  it('survives a run with no width yet', () => {
    expect(offsetAtPercent(12, 0)).toBe(0)
    expect(offsetAtPointer(LEFT, LEFT, 0, 0)).toBe(0)
  })
})

describe('the time at a position between steps', () => {
  const frames = [
    { offsetHours: 0, validTime: '2026-10-01T00:00:00Z' },
    { offsetHours: 6, validTime: '2026-10-01T06:00:00Z' },
    { offsetHours: 12, validTime: '2026-10-01T12:00:00Z' },
  ]

  it('reads a published step off its own frame', () => {
    expect(validTimeAt(frames, 6)?.toISOString()).toBe('2026-10-01T06:00:00.000Z')
  })

  it('interpolates between the frames either side', () => {
    // Anywhere between steps has no frame of its own, so this is computed from the run's
    // own valid times rather than read off a frame that is not there.
    expect(validTimeAt(frames, 3)?.toISOString()).toBe('2026-10-01T03:00:00.000Z')
    expect(validTimeAt(frames, 1.5)?.toISOString()).toBe('2026-10-01T01:30:00.000Z')
  })

  it('answers nothing when there is no run', () => {
    expect(validTimeAt([], 6)).toBeNull()
  })
})

describe('adjacentStepOffset', () => {
  const steps = [0, 6, 12, 18, 24]

  it('finds the published step either side of the playhead', () => {
    expect(adjacentStepOffset(steps, 6, 1)).toBe(12)
    expect(adjacentStepOffset(steps, 6, -1)).toBe(0)
    expect(adjacentStepOffset(steps, 12, 1)).toBe(18)
    expect(adjacentStepOffset(steps, 12, -1)).toBe(6)
  })

  it('always moves forward, from a playhead between two steps', () => {
    // The playhead is continuous -- the slider moves in tenths and playback advances by
    // tenths -- so it is routinely not on a published step. Snapping `offsetHours + 6` to the
    // nearest one lands halfway between two of them, and a tie broken towards the earlier
    // step walks the reader backwards: +3 went to +6 and +9 went to +12 for a button labelled
    // six hours. Walking the list cannot do that, whatever the playhead is sitting on.
    for (const playhead of [0, 0.1, 3, 5.9, 9, 11.9, 15, 23.9]) {
      expect(adjacentStepOffset(steps, playhead, 1)).toBeGreaterThan(playhead)
    }
    for (const playhead of [0.1, 3, 6.1, 9, 12.1, 18, 24]) {
      expect(adjacentStepOffset(steps, playhead, -1)).toBeLessThan(playhead)
    }
  })

  it('lands on the same step from anywhere inside one step', () => {
    // The whole point of resolving rather than rounding: every hour of a step's span leads
    // to the same neighbouring step, so the button moves by one step's worth however far
    // into the step the reader had scrubbed.
    expect(adjacentStepOffset(steps, 9, 1)).toBe(12)
    expect(adjacentStepOffset(steps, 9.4, 1)).toBe(12)
    expect(adjacentStepOffset(steps, 11.9, 1)).toBe(12)
    expect(adjacentStepOffset(steps, 9, -1)).toBe(6)
  })

  it('answers null at either end of the run, which is what disables the buttons', () => {
    expect(adjacentStepOffset(steps, 0, -1)).toBeNull()
    expect(adjacentStepOffset(steps, 24, 1)).toBeNull()
    // Before the first step or past the last, rather than clamped to an end that is behind
    // or ahead of where the reader already is.
    expect(adjacentStepOffset(steps, -3, 1)).toBe(0)
    expect(adjacentStepOffset(steps, 27, -1)).toBe(24)
  })

  it('answers null when the run published no steps', () => {
    expect(adjacentStepOffset([], 6, 1)).toBeNull()
    expect(adjacentStepOffset([], 6, -1)).toBeNull()
  })
})
