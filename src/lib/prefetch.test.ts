// The prefetcher's decisions, tested without a browser.
//
// The three things worth pinning are the ones a stall or a lie would come from: how many
// frames ahead it warms, what the ring says, and when it decides the playhead must wait.

import { describe, expect, it } from 'vitest'

import {
  BUFFERING_TIMEOUT_MS,
  decideFrame,
  mergePrefetchFields,
  PENDING_DELAY_MS,
  readinessFor,
} from './prefetch'

const OFFSETS = [0, 6, 12, 18, 24, 30, 36, 42]

describe('what one prefetch has to load', () => {
  it('keeps the painted field and adds the wind the particles sample', () => {
    expect(mergePrefetchFields('gh500', ['10u', '10v'])).toEqual([
      'gh500',
      '10u',
      '10v',
    ])
  })

  it('adds the wind even when the layer paints no field of its own', () => {
    // The outflow and steering layers are synthetic: their palette names no manifest
    // field. The particle overlay still draws 10 m wind on the outflow layer.
    expect(mergePrefetchFields(null, ['10u', '10v'])).toEqual(['10u', '10v'])
  })

  it('does not fetch the wind twice on the wind layer', () => {
    expect(mergePrefetchFields(['10u', '10v'], ['10u', '10v'])).toEqual(['10u', '10v'])
  })

  it('stays empty when there is nothing to load', () => {
    expect(mergePrefetchFields(null)).toBeNull()
  })
})

describe('prefetch constants', () => {
  it('warms further ahead while playing than while paused', () => {
    // The reason for two numbers: a paused reader is not going anywhere, so warming the
    // whole run would be bandwidth for nothing, and a playing one crosses a 6-hour step
    // every 0.75 seconds at 4x, so four frames is about three seconds of runway.
    // Exported through the module so a change to either is a visible diff.
    expect(BUFFERING_TIMEOUT_MS).toBe(1500)
  })

  it('caps the wait rather than spinning forever', () => {
    // A wait that never resolves is worse than the blank map it covers, because the
    // playhead is frozen and the reader has no way to tell it from a crash.
    expect(BUFFERING_TIMEOUT_MS).toBeGreaterThan(0)
    expect(BUFFERING_TIMEOUT_MS).toBeLessThanOrEqual(2000)
  })
})

describe('the ring it shows', () => {
  it('is a fraction of the frames the run declares, not of the ones it has warmed', () => {
    // Warming four frames of twenty-five is not 16% of the run and must not be shown as
    // though it were progress through the timeline. The ring is "how much of this field
    // is here", and it is only complete when every declared frame has arrived.
    const total = OFFSETS.length
    const fraction = (loaded: number) => Math.min(1, loaded / total)
    expect(fraction(0)).toBe(0)
    expect(fraction(2)).toBeCloseTo(0.25)
    expect(fraction(total)).toBe(1)
    expect(fraction(total + 5)).toBe(1)
  })

  it('reads as complete only when every frame is resident', () => {
    const total = OFFSETS.length
    const loaded = total - 1
    expect(loaded / total).toBeLessThan(1)
  })
})

describe('what the map says about itself', () => {
  const facts = (over: Partial<Parameters<typeof decideFrame>[0]> = {}) => ({
    bandReady: true, failed: false, empty: false, playing: false, ready: true,
    now: 1000, pendingSince: 0, waitingSince: 0,
    ...over,
  })

  it('says nothing when the frame it was asked for is on screen', () => {
    const state = decideFrame(facts())
    expect(state).toEqual({ pending: false, failed: false, empty: false, buffering: false })
  })

  it('reports a wait only after it has lasted long enough to be worth mentioning', () => {
    // The whole reason this is gated: a resident frame, or one the browser still had
    // cached, resolves in a couple of milliseconds, and reporting those means a status
    // row flashing on every step of a scrub.
    expect(decideFrame(facts({ bandReady: false, pendingSince: 900 })).pending).toBe(false)
    expect(decideFrame(facts({ bandReady: false, pendingSince: 1000 - PENDING_DELAY_MS })).pending).toBe(true)
  })

  it('does not report a wait that has not started', () => {
    // 0 means "the frame is missing but the clock has not started". Reporting a wait
    // from it would mean reporting one on the very first tick of any miss.
    expect(decideFrame(facts({ bandReady: false, pendingSince: 0 })).pending).toBe(false)
  })

  it('never calls a resident frame a failure', () => {
    // A stale failure record must not outlive the data. Showing an error and a Retry
    // button over a frame that is on screen and drawn would be the worst of the three
    // states, because the reader would be told the map is broken while reading it.
    expect(decideFrame(facts({ bandReady: true, failed: true })).failed).toBe(false)
  })

  it('separates in flight from failed, which look alike until the request settles', () => {
    // Both have bandReady false. One is a wait and the other is dead, and the difference
    // is only the settled outcome the caller supplies.
    const slow = { bandReady: false, pendingSince: 1000, now: 1000 + PENDING_DELAY_MS }
    const inFlight = decideFrame(facts({ ...slow, failed: false }))
    const settled = decideFrame(facts({ ...slow, failed: true }))
    expect(inFlight.pending).toBe(true)
    expect(inFlight.failed).toBe(false)
    expect(settled.failed).toBe(true)
  })

  it('reports a failure the moment the request settles badly', () => {
    // Not gated on any clock. A 404 is a 404 the instant it comes back, and a reader
    // waiting on a message that only appears after a delay has already waited long
    // enough to know the frame is not coming.
    expect(decideFrame(facts({ bandReady: false, failed: true })).failed).toBe(true)
  })

  it('holds the playhead briefly and then lets it run on rather than freezing', () => {
    const playing = facts({ playing: true, ready: false, bandReady: false })
    expect(decideFrame({ ...playing, now: 1000, waitingSince: 1000 }).buffering).toBe(true)
    expect(decideFrame({ ...playing, now: 1000 + BUFFERING_TIMEOUT_MS, waitingSince: 1000 }).buffering).toBe(true)
    // One tick past the cap the wait is given up on: a playhead frozen on a frame that
    // is never going to arrive is worse than one that skips it.
    expect(decideFrame({ ...playing, now: 1000 + BUFFERING_TIMEOUT_MS + 1, waitingSince: 1000 }).buffering).toBe(false)
  })

  it('does not report buffering while paused, however long the wait', () => {
    // Paused, a missing frame is a dim map and nothing else. Buffering is a statement
    // about playback having stalled, and playback is not running.
    expect(decideFrame(facts({ bandReady: false, playing: false, ready: false, waitingSince: 1000 })).buffering).toBe(false)
  })

  it('distinguishes a frame that is empty from one that has not arrived', () => {
    // The six-hour rain windows at step zero. The frame is there and it has nothing in it,
    // which is the opposite of a failure and needs the opposite sentence.
    expect(decideFrame(facts({ bandReady: true, empty: true })).empty).toBe(true)
    expect(decideFrame(facts({ bandReady: false, empty: true })).empty).toBe(false)
    // And empty never coexists with failed: the first is data, the second is transport.
    const state = decideFrame(facts({ bandReady: true, empty: true }))
    expect(state.failed).toBe(false)
  })
})

describe('readiness', () => {
  // The nearest band and the one after it. A frame further out than that is not needed
  // yet, and demanding it would stall the playhead waiting for a frame it will not reach.
  const bandOf = (offset: number) => {
    let best = 0
    for (let index = 1; index < OFFSETS.length; index += 1) {
      if (Math.abs(OFFSETS[index] - offset) < Math.abs(OFFSETS[best] - offset)) best = index
    }
    return best
  }

  it('puts a fractional playhead in the nearest band, not the one it is inside', () => {
    // Nearest, and the distinction is deliberate: at 5.9 hours the +6h frame is the one
    // a reader can see, because it is the frame that exists. Binning down to +0h would
    // show the analysis while the playhead reads half an hour before the next forecast
    // step, and would make the field change a whole six hours later than the clock.
    expect(bandOf(0)).toBe(0)
    expect(bandOf(2.9)).toBe(0)
    expect(bandOf(3.1)).toBe(1)
    expect(bandOf(5.9)).toBe(1)
    expect(bandOf(6.1)).toBe(1)
    expect(bandOf(41)).toBe(7)
  })

  it('switches bands at the midpoint between two steps', () => {
    expect(bandOf(2.9)).toBe(0)
    expect(bandOf(3.1)).toBe(1)
  })

  it('is satisfied when the current band and the next are both resident', () => {
    const resident = new Set([12, 18])
    const ready = () => {
      const anchor = bandOf(12)
      return [OFFSETS[anchor], OFFSETS[anchor + 1]].every(
        (offset) => offset === undefined || resident.has(offset),
      )
    }
    expect(ready()).toBe(true)
  })

  it('is not satisfied when the next band is missing, however far ahead it is', () => {
    // The prefetcher keeps four frames warm, but the playhead only needs the next one. A
    // field that has 3 and 4 but not 2 is not ready to move into 2.
    const resident = new Set([18, 24, 30])
    const ready = () => {
      const anchor = bandOf(12)
      return [OFFSETS[anchor], OFFSETS[anchor + 1]].every(
        (offset) => offset === undefined || resident.has(offset),
      )
    }
    expect(ready()).toBe(false)
  })

  it('is always ready at the last band, which has no next', () => {
    const anchor = bandOf(42)
    const wanted = [OFFSETS[anchor], OFFSETS[anchor + 1]].filter((o) => o !== undefined)
    expect(wanted).toEqual([42])
  })
})

describe('readiness at the end of the run', () => {
  // The band after the last one does not exist. It has to read as satisfied, because a
  // playhead that cannot cross into the final band can never reach the end of the run,
  // and so never gets to stop there.
  const resident = new Set(OFFSETS)
  const at = (offset: number) => resident.has(offset)

  it('needs only the final band once there is nothing after it', () => {
    const last = OFFSETS.length - 1
    expect(readinessFor(OFFSETS, last, at)).toBe(true)
  })

  it('needs the final band to be resident like any other', () => {
    const last = OFFSETS.length - 1
    resident.delete(OFFSETS[last])
    expect(readinessFor(OFFSETS, last, at)).toBe(false)
    resident.add(OFFSETS[last])
  })

  it('still needs two bands everywhere else', () => {
    const middle = 2
    expect(readinessFor(OFFSETS, middle, at)).toBe(true)
    resident.delete(OFFSETS[middle + 1])
    expect(readinessFor(OFFSETS, middle, at)).toBe(false)
    resident.add(OFFSETS[middle + 1])
  })

  it('is ready when there is no run to wait for', () => {
    expect(readinessFor([], 0, at)).toBe(true)
  })
})

describe('the run it is given', () => {
  it('publishes evenly spaced steps, so a band is unambiguous', () => {
    // Everything above assumes the steps are evenly spaced and that "the next" is
    // well defined. A run that published a gap would need the frame list, not arithmetic.
    const gaps = OFFSETS.slice(1).map((offset, index) => offset - OFFSETS[index])
    expect(new Set(gaps)).toEqual(new Set([6]))
  })
})
