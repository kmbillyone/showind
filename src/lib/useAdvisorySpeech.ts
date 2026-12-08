import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { SpeechParagraph } from './advisorySpeech'
import {
  createTtsJob,
  ttsAudioUrl,
  ttsAvailable,
  waitForTtsJob,
  type TtsJob,
  type TtsVoice,
} from './tts'

export type SpeechStatus = 'idle' | 'queued' | 'running' | 'ready' | 'error'

export interface SpeechItem extends SpeechParagraph {
  status: SpeechStatus
  /** An audio URL published by the pipeline. */
  url?: string
  /** The studio's content key, once a development job exists. */
  key?: string
  /** Why generation failed, kept for the retry title rather than shown in the prose. */
  error?: string
}

/** Narration already published beside the advisory by the pipeline. */
export interface ProvidedSpeechAudio {
  url: string
  duration?: number
}

export type SpeechPhase = 'idle' | 'preparing' | 'ready' | 'error'

export interface AdvisorySpeech {
  /** True when there is something to play: published audio or a development studio. */
  available: boolean
  /** True when at least one paragraph came from the pipeline rather than the studio. */
  provided: boolean
  items: SpeechItem[]
  byId: Map<string, SpeechItem>
  phase: SpeechPhase
  readyCount: number
  total: number
  /** The paragraph currently sounding, or null. */
  playingId: string | null
  /** Whether the current playback is the whole advisory rather than one paragraph. */
  playingAll: boolean
  playbackFailed: boolean
  /** Queue every paragraph that has no audio yet. Also used to retry failures. */
  start: () => void
  toggle: (id: string) => void
  toggleAll: () => void
}

const initialItems = (
  paragraphs: SpeechParagraph[],
  provided: ReadonlyMap<string, ProvidedSpeechAudio> | undefined,
): SpeechItem[] =>
  paragraphs.map((paragraph) => {
    const audio = provided?.get(paragraph.id)
    return audio
      ? { ...paragraph, status: 'ready', url: audio.url }
      : { ...paragraph, status: 'idle' }
  })

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const speechStatus = (job: TtsJob): SpeechStatus => {
  if (job.status === 'done') return 'ready'
  if (job.status === 'error') return 'error'
  return job.status
}

/**
 * Prepare and play the advisory's paragraphs through the local studio.
 *
 * Generation is explicit rather than on mount: this CPU takes roughly twice the audio's
 * duration to speak a paragraph, and a reader who only came to read should not make the
 * fan run. Once started, each paragraph is its own job, so the first one can be played
 * while the third is still being generated. The panel mounts a fresh instance when the
 * advisory's text changes, which is what discards the previous run's jobs and audio.
 */
export const useAdvisorySpeech = (
  paragraphs: SpeechParagraph[],
  voice: TtsVoice,
  published?: ReadonlyMap<string, ProvidedSpeechAudio>,
): AdvisorySpeech => {
  const [items, setItems] = useState<SpeechItem[]>(() => initialItems(paragraphs, published))
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [playingAll, setPlayingAll] = useState(false)
  const [playbackFailed, setPlaybackFailed] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  /** Discards the resolution of a play() the reader has already replaced. */
  const playTokenRef = useRef(0)

  useEffect(() => {
    const audio = typeof Audio === 'undefined' ? null : new Audio()
    audioRef.current = audio
    return () => {
      abortRef.current?.abort()
      abortRef.current = null
      if (audio) {
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
      }
      audioRef.current = null
    }
  }, [])

  const updateItem = useCallback((id: string, patch: Partial<SpeechItem>) => {
    setItems((previous) =>
      previous.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    )
  }, [])

  const start = useCallback(() => {
    if (!ttsAvailable() || abortRef.current) return
    // Once the pipeline has published any part of this advisory, it owns the missing
    // sections too. Submitting them to the development studio here would race the
    // pipeline and could attach a second, unvalidated take.
    if (items.some((item) => item.url)) return
    const targets = items.filter(
      (item) => item.status !== 'ready' && item.status !== 'queued' && item.status !== 'running',
    )
    if (targets.length === 0) return

    const controller = new AbortController()
    abortRef.current = controller
    const targetIds = new Set(targets.map((item) => item.id))
    setItems((previous) =>
      previous.map((item) =>
        targetIds.has(item.id)
          ? { ...item, status: 'queued', error: undefined }
          : item,
      ),
    )

    const run = async (paragraph: SpeechParagraph) => {
      try {
        const created = await createTtsJob(paragraph.text, voice, controller.signal)
        if (controller.signal.aborted) return
        updateItem(paragraph.id, { status: speechStatus(created), key: created.key })
        if (created.status === 'done') return

        const done = await waitForTtsJob(created.id, controller.signal, (job) => {
          updateItem(paragraph.id, { status: speechStatus(job), key: job.key })
        })
        updateItem(paragraph.id, { status: 'ready', key: done.key })
      } catch (error) {
        if (controller.signal.aborted) return
        updateItem(paragraph.id, { status: 'error', error: message(error) })
      }
    }

    // One at a time, in reading order. The studio has a single worker, so submitting all
    // three together only lets a slow new paragraph sit in front of a cached one in the
    // queue and hide the paragraph that was ready first.
    void (async () => {
      for (const paragraph of targets) {
        if (controller.signal.aborted) break
        await run(paragraph)
      }
    })().finally(() => {
      if (abortRef.current === controller) abortRef.current = null
    })
  }, [items, updateItem, voice])

  const stop = useCallback(() => {
    playTokenRef.current += 1
    audioRef.current?.pause()
    setPlayingId(null)
    setPlayingAll(false)
  }, [])

  const play = useCallback(
    (item: SpeechItem, all: boolean) => {
      const audio = audioRef.current
      const source = item.url ?? (item.key ? ttsAudioUrl(item.key) : null)
      if (!audio || !source) return
      const token = playTokenRef.current + 1
      playTokenRef.current = token
      setPlaybackFailed(false)
      audio.src = source
      void audio
        .play()
        .then(() => {
          if (playTokenRef.current !== token) return
          setPlayingId(item.id)
          setPlayingAll(all)
        })
        .catch(() => {
          if (playTokenRef.current !== token) return
          setPlaybackFailed(true)
          setPlayingId(null)
          setPlayingAll(false)
        })
    },
    [],
  )

  const toggle = useCallback(
    (id: string) => {
      if (playingId === id) {
        stop()
        return
      }
      const item = items.find((candidate) => candidate.id === id)
      if (item) play(item, false)
    },
    [items, play, playingId, stop],
  )

  const toggleAll = useCallback(() => {
    if (playingAll && playingId) {
      stop()
      return
    }
    const first = items.find((item) => item.status === 'ready')
    if (first) play(first, true)
  }, [items, play, playingAll, playingId, stop])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return undefined
    audio.onended = () => {
      if (playingAll && playingId) {
        const index = items.findIndex((item) => item.id === playingId)
        const next = items.slice(index + 1).find((item) => item.status === 'ready')
        if (next) {
          play(next, true)
          return
        }
      }
      setPlayingId(null)
      setPlayingAll(false)
    }
    audio.onerror = () => {
      setPlaybackFailed(true)
      setPlayingId(null)
      setPlayingAll(false)
    }
    return () => {
      audio.onended = null
      audio.onerror = null
    }
  }, [items, play, playingAll, playingId])

  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const readyCount = items.filter((item) => item.status === 'ready').length
  const phase: SpeechPhase = items.every((item) => item.status === 'ready')
    ? 'ready'
    : items.some((item) => item.status === 'queued' || item.status === 'running')
      ? 'preparing'
      : items.some((item) => item.status === 'error')
        ? 'error'
        : 'idle'

  const provided = items.some((item) => Boolean(item.url))
  return {
    available: provided || ttsAvailable(),
    provided,
    items,
    byId,
    phase,
    readyCount,
    total: items.length,
    playingId,
    playingAll,
    playbackFailed,
    start,
    toggle,
    toggleAll,
  }
}
