import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { ForecastData } from '../types/weather'

/**
 * Keep the frames a playhead is about to reach resident, and say what the map is showing.
 *
 * A field is fetched a frame at a time, so playback needs to know what is coming rather
 * than only what is showing. The run publishes 6-hour steps, and the playhead crosses one
 * every 0.75 seconds at 4x and every 1.5 seconds at the 2x default, so the look-ahead is
 * measured in frames for exactly that reason: a prefetcher that fetched "some" and hoped
 * would stall a quarter of the way through a sweep on any connection that is not perfect.
 *
 * Two behaviours that are deliberately not the same:
 *
 * - While playing it keeps a longer run of frames ahead, because the playhead is moving
 *   and each miss costs a visible stall.
 * - While paused it keeps only the current band and the next warm, so choosing a layer
 *   costs a frame or two rather than the whole run. The reader is not going anywhere.
 *
 * One poller owns every reported fact, so the number of renders is the number of facts
 * that changed rather than the number of times something was asked for.
 */
export interface PrefetchProgress {
  /** Frames of the layer that are resident, out of every frame the run declares. */
  loaded: number
  /**
   * The published offsets whose layer data is resident, low to high.
   *
   * The timeline paints these as a more solid stretch of its line, so the reader can see
   * how far ahead of the playhead the animation is warm. The array is replaced only when
   * a frame lands, not on every poll.
   */
  loadedOffsets: number[]
  total: number
  /** Fraction from 0 to 1, for a determinate ring. */
  fraction: number
  /**
   * True when the playhead is waiting for a frame it does not have yet.
   *
   * The playhead holds rather than skipping a band it cannot draw. Skipping would carry
   * the reader past a forecast step they never saw, which at 6-hour resolution is most of
   * what there is to see.
   */
  buffering: boolean
  /**
   * True once the playhead's own frame has been missing long enough to be worth mentioning.
   *
   * Gated rather than immediate because the common case is not slow: a frame that is
   * already resident, or one the browser still has cached, resolves in a few
   * milliseconds. Reporting those would mean reporting every step of a scrub, which reads
   * as flicker rather than as progress.
   */
  pending: boolean
  /**
   * True when the frame at the playhead could not be fetched and has not been retried.
   *
   * Distinct from `pending`, which ends on its own. This does not, and a map left blank
   * without saying so is indistinguishable from one that is still thinking.
   */
  failed: boolean
  /**
   * True when the frame at the playhead is resident but carries no values at all.
   *
   * The six-hour rain windows at step zero are the case that needs this: no block has
   * elapsed, the honest answer is missing rather than zero, and a layer that draws
   * nothing is indistinguishable from a layer that failed.
   */
  empty: boolean
  /**
   * Whether the frames the playhead is about to need are resident. Stable across renders,
   * because the playback interval reads it on every tick and must not be torn down and
   * rebuilt each time a frame lands.
   */
  isReady: () => boolean
  /**
   * The offset the map is actually painting, or null before anything has been resident.
   *
   * Not the playhead: while a frame is in flight the map keeps the last one it had, and
   * anything reading a value off the map has to be told which hour that was.
   */
  shownOffsetHours: number | null
  /** Fetch the playhead's frame again, clearing its failure first. */
  retry: () => void
}

const FRAMES_AHEAD_WHILE_PLAYING = 4
const FRAMES_AHEAD_WHILE_PAUSED = 2
/**
 * How long the paused prefetcher leaves the next band alone after the current one lands.
 *
 * The opening frame is what the reader is waiting for; the next band is playback warmth.
 * Starting it in the same breath as the current frame put it on the network before the
 * first paint, where it competed with the map tiles and the optional documents. A short
 * background delay lets the opening frame paint first. Pressing Play re-runs the effect
 * with `playing` true, which skips this delay.
 */
const BACKGROUND_PREFETCH_DELAY_MS = 1200
/** How long the playhead will wait for one frame before the wait stops being a wait. */
export const BUFFERING_TIMEOUT_MS = 1500
/**
 * How long the playhead's own frame must be missing before the map admits it is behind.
 *
 * Long enough that a resident frame, or one the browser still had, never trips it. Short
 * enough that a real wait on a slow connection reads as waiting rather than as a wrong
 * map. Fading the whole map over a 50ms hitch would be worse than the hitch.
 */
export const PENDING_DELAY_MS = 250
/** How often resident frames are recounted. A frame landing should not re-render the panel. */
const POLL_MS = 150

/**
 * The active layer's field names plus anything the overlay needs regardless of the layer.
 *
 * The particle layer always samples 10 m wind, but the prefetcher used to load only the
 * selected field. On a height, rain or outflow layer a timeline move therefore fetched the
 * painted field and left the wind behind: the particles retired over a field that was never
 * going to arrive and the overlay went blank until the reader returned to an hour whose
 * wind had been loaded earlier. The wind belongs in the same prefetch as the field that is
 * painted, so one poller reports both.
 */
export const mergePrefetchFields = (
  field: string | readonly string[] | null,
  extra: readonly string[] = [],
): readonly string[] | null => {
  const names = field === null ? [] : typeof field === 'string' ? [field] : [...field]
  for (const name of extra) {
    if (!names.includes(name)) names.push(name)
  }
  return names.length > 0 ? names : null
}

export interface PrefetchOptions {
  forecast: ForecastData | null
  /**
   * The fields to keep warm: the painted field and anything the overlay samples on top of
   * it (the 10 m wind), or null when there is nothing to keep warm. They are passed
   * through one prefetcher rather than loaded beside it so that one poller reports on the
   * whole picture; a second implementation of the same look-ahead is a second set of
   * states that only one of them knows about.
   */
  field: string | readonly string[] | null
  /**
   * Fields the overlay samples in addition to the painted layer.
   *
   * The 10 m wind is drawn on every forecast layer, so it has to be warmed with them.
   * Kept separate from `field` because it must not decide whether the painted field is
   * empty: a rain window with no accumulation yet is still a real empty frame even when
   * the wind behind it is present.
   */
  overlay?: readonly string[]
  /** The offsets the run declares. */
  offsets: number[]
  offsetHours: number
  playing: boolean
}

const nearestBand = (offsets: number[], offset: number): number => {
  if (offsets.length === 0) return 0
  let best = 0
  for (let index = 1; index < offsets.length; index += 1) {
    if (Math.abs(offsets[index] - offset) < Math.abs(offsets[best] - offset)) best = index
  }
  return best
}

/** Everything the poller reads to decide what to report. Pulled out so the decision can
 * be tested without a clock, a React tree or a cache. */
export interface FrameFacts {
  /** Whether the frame at the playhead is resident. */
  bandReady: boolean
  /** Whether any variable of the layer has already failed at this offset. */
  failed: boolean
  /** Whether the layer's frame is resident but entirely missing. */
  empty: boolean
  playing: boolean
  /** Whether the frames the playhead is about to need are resident. */
  ready: boolean
  now: number
  /** When the playhead's frame first went missing, or 0 if it is not missing. */
  pendingSince: number
  /** When the wait started, or 0. Reset once the wait has been given up on. */
  waitingSince: number
}

/**
 * What the map should say about itself.
 *
 * Ordered by how badly each state misleads. Pending and buffering mean the map is
 * painting an earlier hour than the playhead asked for. Failed means it is painting that
 * same earlier hour and will never catch up on its own. Empty means it did catch up and
 * the frame genuinely holds nothing, which needs a different sentence rather than a
 * louder version of the same one.
 */
export const decideFrame = (facts: FrameFacts): Pick<PolledState, 'pending' | 'failed' | 'empty' | 'buffering'> => {
  const waiting = facts.playing && !facts.ready
    // Past the cap the wait is a failure, not a wait. The playhead is allowed to run on
    // and the map keeps painting the last good band, because a playhead frozen on a frame
    // that is never going to arrive is the worse of the two.
    ? facts.waitingSince !== 0 && facts.now - facts.waitingSince <= BUFFERING_TIMEOUT_MS
    : false
  return {
    buffering: waiting,
    // Not reported for a frame that has not arrived yet. Saying a slow network had failed
    // would be a lie about the one thing the reader cannot see.
    pending: !facts.bandReady && facts.pendingSince !== 0 && facts.now - facts.pendingSince >= PENDING_DELAY_MS,
    failed: !facts.bandReady && facts.failed,
    empty: facts.bandReady && facts.empty,
  }
}

interface PolledState {
  loaded: number
  loadedOffsets: number[]
  buffering: boolean
  pending: boolean
  failed: boolean
  empty: boolean
  /** Whether the playhead's own frame is resident. */
  bandReady: boolean
  /**
   * The offset the map is painting, or null before anything has been resident.
   *
   * Not the playhead: while a frame is in flight the map keeps the last one it had, and
   * anything reading a value off the map has to be told which hour that was. Held in the
   * poller's state rather than derived during render, because reading the cache on each of
   * the twenty renders a second playback does would be a thousand lookups a second for a
   * value that changes once per frame.
   */
  shownOffsetHours: number | null
}

/**
 * Whether the frames the playhead needs are resident.
 *
 * `resident` is asked about the anchor and the band after it, and the band after the
 * last one does not exist. That has to read as satisfied rather than as missing: asking
 * a resolver about `undefined` answers "no", which wedged playback at the second-to-last
 * step for ever -- the playhead could not cross into the final band, so it could never
 * reach the end of the run and so never got to stop there.
 */
export const readinessFor = (
  offsets: number[],
  anchor: number,
  resident: (offset: number) => boolean,
): boolean =>
  offsets.length === 0 ||
  [offsets[anchor], offsets[anchor + 1]].every(
    (offset) => offset === undefined || resident(offset),
  )

const INITIAL_STATE: PolledState = {
  loaded: 0, loadedOffsets: [], buffering: false, pending: false, failed: false, empty: false,
  bandReady: false, shownOffsetHours: null,
}

const sameOffsets = (a: number[], b: number[]): boolean =>
  a.length === b.length && a.every((offset, index) => offset === b[index])

const sameState = (a: PolledState, b: PolledState): boolean =>
  a.loaded === b.loaded && sameOffsets(a.loadedOffsets, b.loadedOffsets) &&
  a.buffering === b.buffering && a.pending === b.pending &&
  a.failed === b.failed && a.empty === b.empty && a.bandReady === b.bandReady &&
  a.shownOffsetHours === b.shownOffsetHours

export const useFieldPrefetch = ({
  forecast,
  field,
  overlay = [],
  offsets,
  offsetHours,
  playing,
}: PrefetchOptions): PrefetchProgress => {
  const [state, setState] = useState<PolledState>(INITIAL_STATE)
  const [retryToken, setRetryToken] = useState(0)

  // The playhead moves twenty times a second during playback, so it is held in a ref and
  // read by the readiness check. Keying anything on it would rebuild that twenty times a
  // second, which is the same starvation the playback interval suffered from when it
  // depended on an array.
  const anchorRef = useRef(offsetHours)
  useEffect(() => { anchorRef.current = offsetHours }, [offsetHours])

  const paintedNames = useMemo<readonly string[]>(
    () => field === null ? [] : typeof field === 'string' ? [field] : [...field],
    [field],
  )
  const overlayNames = useMemo<readonly string[]>(() => [...overlay], [overlay])
  // One load set for both the painted field and the overlay, so the readiness poller
  // cannot call a frame resident while the particles have nothing to sample.
  const names = useMemo<readonly string[]>(
    () => mergePrefetchFields(paintedNames, overlayNames) ?? [],
    [paintedNames, overlayNames],
  )

  // The band, which changes only when the playhead crosses a published step. Keying the
  // prefetch on this rather than on the playhead is what keeps it from re-running on
  // every tick.
  const band = useMemo(
    () => nearestBand(offsets, offsetHours),
    [offsets, offsetHours],
  )

  /** The published offset the playhead is on, or undefined when there is no layer. */
  const atBand: number | undefined = names.length > 0 && offsets.length > 0
    ? offsets[band]
    : undefined

  // The poller must not be rebuilt when the playhead crosses a band, or its two clocks
  // would restart on every crossing. It reads the band through a ref instead.
  const atBandRef = useRef(atBand)
  useEffect(() => { atBandRef.current = atBand }, [atBand])

  useEffect(() => {
    if (!forecast || names.length === 0 || offsets.length === 0) return
    let cancelled = false
    const ahead = playing ? FRAMES_AHEAD_WHILE_PLAYING : FRAMES_AHEAD_WHILE_PAUSED
    // One band at a time. The old loop fired every name at every offset at once, so the
    // opening field competed with a second 4MB band before the first had even arrived.
    // The current band is what the reader is waiting for; the band after it is only
    // worth fetching once that has landed. Requests for a field already in flight are
    // shared by loadFieldAt, so the bootstrap's opening fetch is not repeated here.
    const loadBands = async () => {
      for (let index = band; index < Math.min(offsets.length, band + ahead); index += 1) {
        if (cancelled) return
        await Promise.all(names.map((name) => forecast.loadFieldAt(name, offsets[index])))
        const hasNext = index + 1 < Math.min(offsets.length, band + ahead)
        if (!cancelled && !playing && hasNext) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, BACKGROUND_PREFETCH_DELAY_MS)
          })
        }
      }
    }
    void loadBands()
    return () => {
      cancelled = true
    }
  }, [forecast, names, offsets, band, playing, retryToken])

  const retry = useCallback(() => {
    // Bumping the token re-runs the load effect, so the frames around the playhead are
    // asked for again and not only the one that failed. Asking a field that already failed
    // clears its failure, because retrying is the reader saying they meant it.
    setRetryToken((token) => token + 1)
  }, [])

  // Readiness reads the anchor from the ref, so this is created once per layer rather than
  // once per tick.
  const readyRef = useRef<() => boolean>(() => true)
  useEffect(() => {
    readyRef.current = () => {
      if (!forecast || names.length === 0) return true
      const resident = (offset: number) => names.every((name) => forecast.hasFieldAt(name, offset))
      return readinessFor(offsets, nearestBand(offsets, anchorRef.current), resident)
    }
  }, [forecast, names, offsets])

  const isReady = useCallback(() => readyRef.current(), [])

  useEffect(() => {
    // The interval is started even when there is nothing to watch, and reports the empty
    // state from inside itself. Returning early and clearing the state here instead would
    // be a synchronous set in an effect body, which costs a second render pass for
    // something the next tick would have said anyway.
    let waitingSince = 0
    let pendingSince = 0
    let shownOffsetHours: number | null = null
    const timer = window.setInterval(() => {
      if (!forecast || names.length === 0 || offsets.length === 0) {
        waitingSince = 0
        pendingSince = 0
        shownOffsetHours = null
        setState((current) => (sameState(current, INITIAL_STATE) ? current : INITIAL_STATE))
        return
      }
      const now = performance.now()
      const resident = (offset: number): boolean =>
        names.every((name) => forecast.hasFieldAt(name, offset))
      const at = atBandRef.current
      const bandReady = at !== undefined && resident(at)
      const ready = readyRef.current()

      // The pending clock starts when the playhead's own frame goes missing, not when
      // this effect first runs, so a load that lands just as the reader arrives is not
      // reported as a wait that never happened.
      if (bandReady) pendingSince = 0
      else if (pendingSince === 0) pendingSince = now
      if (playing && !ready) {
        if (waitingSince === 0) waitingSince = now
      } else {
        waitingSince = 0
      }

      const verdict = decideFrame({
        bandReady,
        failed: at !== undefined && names.some((name) => forecast.fieldFailedAt(name, at)),
        empty:
          bandReady &&
          at !== undefined &&
          paintedNames.length > 0 &&
          paintedNames.every((name) => forecast.fieldIsEmptyAt(name, at)),
        playing,
        ready,
        now,
        pendingSince,
        waitingSince,
      })
      // Given up on, so the clock restarts and the next real wait is measured from its own
      // start rather than from one the map has stopped reporting.
      if (!verdict.buffering) waitingSince = 0

      if (bandReady && at !== undefined) shownOffsetHours = at
      const loadedOffsets = offsets.filter((offset) => resident(offset))
      const next: PolledState = {
        loaded: loadedOffsets.length,
        loadedOffsets,
        ...verdict,
        bandReady,
        shownOffsetHours,
      }
      setState((current) => (sameState(current, next) ? current : next))
    }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [forecast, names, paintedNames, offsets, playing])

  return {
    loaded: state.loaded,
    loadedOffsets: state.loadedOffsets,
    total: offsets.length,
    fraction: offsets.length === 0 ? 1 : Math.min(1, state.loaded / offsets.length),
    buffering: state.buffering,
    isReady,
    pending: state.pending,
    failed: state.failed,
    empty: state.empty,
    shownOffsetHours: state.shownOffsetHours,
    retry,
  }
}
