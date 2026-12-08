import { useCallback, useEffect, useState } from 'react'

import {
  buildSatelliteRange,
  fetchSatelliteTimes,
  SATELLITE_PLAYBACK_MAX_FRAMES,
  type SatelliteFrame,
  type SatelliteProduct,
} from './satellite'

/**
 * Practical GIBS archive window for the scrubber.
 *
 * A year of ten-minute geostationary frames is tens of thousands of observations and
 * turns the timeline into a date picker for weather that is long past. A week is enough
 * context for a cyclone's recent history; the daily products are sparse by nature and
 * keep a month so a reader can still compare several overpasses.
 */
const ARCHIVE_DAYS_GEOSTATIONARY = 7
const ARCHIVE_DAYS_DAILY = 30

/**
 * How old the newest geostationary frame must be before the loop selects it.
 *
 * GIBS publishes a granule before all of its tiles are resident. The old 45-minute
 * edge still selected frames whose tiles were returning transient 404s. An hour gives
 * the granule processing a wider margin; the tile retry below covers the remaining
 * edge cases without hiding a genuinely new frame indefinitely.
 */
const GEOSTATIONARY_COMPLETE_LAG_MINUTES = 60

export type SatelliteFrameStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface SatelliteFrameState {
  status: SatelliteFrameStatus
  /** Frames used for playback at the configured interval. */
  frames: SatelliteFrame[]
  /** Every available observation in the archive range, used by the scrubber. */
  timelineFrames: SatelliteFrame[]
  /** The interval after the frame cap has been applied. */
  stepMinutes: number
  spanHours: number
  latestTime: string | null
  error: string
}

interface LoadedSatelliteState extends SatelliteFrameState {
  /** The product/window/step the state belongs to. */
  requestKey: string
}

const IDLE: SatelliteFrameState = {
  status: 'idle',
  frames: [],
  timelineFrames: [],
  stepMinutes: 0,
  spanHours: 0,
  latestTime: null,
  error: '',
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : 'Satellite time index unavailable'

/**
 * Load the available GIBS observation times and turn them into timeline frames.
 *
 * The time index is fetched for a window a little wider than the reader asked for,
 * because the newest observation may be several minutes behind the wall clock and
 * the oldest edge of the window may be on the other side of a gap. Selecting the
 * latest available instant first, then cutting the window back from it, is what
 * makes "the last 24 hours" mean the last 24 hours of imagery rather than the last
 * 24 hours of clock with a possibly empty tail.
 *
 * The loading state is derived from the request key rather than written into the
 * effect body. A synchronous `setState` at the top of an effect would render the
 * old frames under the new product for one pass, and the React lint rule that
 * catches cascading renders is right about why: the request has not started yet,
 * so the honest state is "the key changed", not "a new state was written".
 */
export const useSatelliteFrames = (
  product: SatelliteProduct | null,
  spanHours: number,
  stepMinutes: number,
): SatelliteFrameState & { retry: () => void } => {
  const [loaded, setLoaded] = useState<LoadedSatelliteState>({
    ...IDLE,
    requestKey: '',
  })
  const [retryToken, setRetryToken] = useState(0)
  const retry = useCallback(() => setRetryToken((token) => token + 1), [])
  const requestKey = product ? `${product.id}:${spanHours}:${stepMinutes}:${retryToken}` : ''

  useEffect(() => {
    if (!product) return undefined
    let cancelled = false
    const controller = new AbortController()

    const now = Date.now()
    const archiveDays = product.daily ? ARCHIVE_DAYS_DAILY : ARCHIVE_DAYS_GEOSTATIONARY
    const start = now - archiveDays * 86_400_000

    void fetchSatelliteTimes(product, start, now, controller.signal)
      .then((times) => {
        if (cancelled) return
        if (times.length === 0) throw new Error('No satellite observations available')
        // GIBS lists the newest granule before every tile of it has been processed.
        // Asking for the live edge therefore paints rectangular holes for the first
        // part of each cycle. Use a frame old enough to be complete: an hour for a
        // geostationary scan, one day for a polar overpass.
        const cutoff = now - (product.daily ? 24 * 60 : GEOSTATIONARY_COMPLETE_LAG_MINUTES) * 60_000
        const complete = [...times].reverse().find((time) => Date.parse(time) <= cutoff)
        const latest = complete ?? times[times.length - 1]
        const latestMs = Date.parse(latest)
        const playbackStartMs =
          spanHours > 0 ? latestMs - spanHours * 3_600_000 : undefined
        const set = buildSatelliteRange(times, {
          startMs: start,
          endMs: latestMs,
          playbackStartMs,
          stepMinutes,
          nativeStepMinutes: product.cadenceMinutes,
          maxFrames: SATELLITE_PLAYBACK_MAX_FRAMES,
        })
        if (set.timelineFrames.length === 0 || set.playbackFrames.length === 0) {
          throw new Error('No satellite frames in this window')
        }
        setLoaded({
          requestKey,
          status: 'ready',
          frames: set.playbackFrames,
          timelineFrames: set.timelineFrames,
          stepMinutes: set.stepMinutes,
          spanHours: set.spanHours,
          latestTime: set.latestTime,
          error: '',
        })
      })
      .catch((error: unknown) => {
        if (cancelled || controller.signal.aborted) return
        setLoaded({
          requestKey,
          status: 'error',
          frames: [],
          timelineFrames: [],
          stepMinutes,
          spanHours,
          latestTime: null,
          error: errorMessage(error),
        })
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [product, spanHours, stepMinutes, retryToken, requestKey])

  if (!product) return { ...IDLE, retry }
  if (loaded.requestKey !== requestKey) {
    return {
      status: 'loading',
      frames: [],
      timelineFrames: [],
      stepMinutes,
      spanHours,
      latestTime: null,
      error: '',
      retry,
    }
  }
  return {
    status: loaded.status,
    frames: loaded.frames,
    timelineFrames: loaded.timelineFrames,
    stepMinutes: loaded.stepMinutes,
    spanHours: loaded.spanHours,
    latestTime: loaded.latestTime,
    error: loaded.error,
    retry,
  }
}
