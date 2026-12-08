import { useCallback, useEffect, useState } from 'react'

import {
  buildRadarRange,
  fetchRadarFrames,
  type RadarFrame,
  type RadarProduct,
} from './radar'

export type RadarFrameStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface RadarFrameState {
  status: RadarFrameStatus
  frames: RadarFrame[]
  timelineFrames: RadarFrame[]
  stepMinutes: number
  spanHours: number
  latestTime: string | null
  error: string
}

interface LoadedRadarState extends RadarFrameState {
  requestKey: string
}

const IDLE: RadarFrameState = {
  status: 'idle',
  frames: [],
  timelineFrames: [],
  stepMinutes: 0,
  spanHours: 0,
  latestTime: null,
  error: '',
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : 'Radar index unavailable'

/**
 * Load one radar product's frames.
 *
 * The product, window and interval are the request key. A synchronous loading state
 * written in the effect body would render the previous product's frames under the new
 * one for a pass, so the mismatch is derived instead: if the key changed, the honest
 * answer is "loading", not the old data.
 */
export const useRadarFrames = (
  product: RadarProduct | null,
  spanHours: number,
  stepMinutes: number,
): RadarFrameState & { retry: () => void } => {
  const [loaded, setLoaded] = useState<LoadedRadarState>({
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

    void fetchRadarFrames(product, controller.signal, retryToken > 0)
      .then((sourceFrames) => {
        if (cancelled) return
        if (sourceFrames.length === 0) throw new Error('No radar frames available')
        const range = buildRadarRange(sourceFrames, {
          spanHours: Math.min(spanHours, product.maxSpanHours),
          stepMinutes,
        })
        if (range.timelineFrames.length === 0 || range.playbackFrames.length === 0) {
          throw new Error('No radar frames in this window')
        }
        setLoaded({
          requestKey,
          status: 'ready',
          frames: range.playbackFrames,
          timelineFrames: range.timelineFrames,
          stepMinutes: range.stepMinutes,
          spanHours: range.spanHours,
          latestTime: range.latestTime,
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
