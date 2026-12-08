/**
 * The advisory's narration service.
 *
 * Narration is produced outside this repository by a CPU-only studio. The frontend only
 * needs it for local comparison work: set `VITE_TTS_BASE_URL` (for example `/tts`, which
 * the development server proxies) to enable the generation controls. A build without it
 * plays the audio already published beside the advisory and offers no studio fallback.
 */
const configuredBase = (import.meta.env.VITE_TTS_BASE_URL as string | undefined)
  ?.trim()
  .replace(/\/+$/, '')

/** One engine and voice pair the advisory can ask the studio for. */
export interface TtsVoice {
  id: string
  label: string
  engine: string
  voice: string
}

/**
 * The voices offered for comparison.
 *
 * Both use the 新聞主播1 reference: M5 clones it per job, while canto-tts has the
 * same clip baked into a voice bundle. This is a development comparison; the panel
 * defaults to M5.
 */
export const ADVISORY_TTS_VOICES: TtsVoice[] = [
  { id: 'm5', label: 'M5', engine: 'm5', voice: 'm5:1' },
  { id: 'canto', label: 'canto-tts', engine: 'canto', voice: 'news1' },
]

const POLL_MS = 900

export type TtsJobStatus = 'queued' | 'running' | 'done' | 'error'

export interface TtsJob {
  id: string
  key: string
  status: TtsJobStatus
  phase?: string
  pct?: number
  audio_s?: number
  error?: string
}

export const ttsAvailable = (): boolean => Boolean(configuredBase)

export const ttsBaseUrl = (): string => configuredBase ?? ''

export const ttsAudioUrl = (key: string): string =>
  `${ttsBaseUrl()}/audio/${encodeURIComponent(key)}.wav`

const errorFrom = async (response: Response): Promise<string> => {
  try {
    const body: unknown = await response.json()
    if (body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string') {
      return (body as { error: string }).error
    }
  } catch {
    // A proxy error or an HTML error page has no JSON body; the status is all there is.
  }
  return `Narration request failed with ${response.status}`
}

const requestJson = async (url: string, init: RequestInit): Promise<unknown> => {
  const response = await fetch(url, init)
  if (!response.ok) throw new Error(await errorFrom(response))
  return response.json()
}

const asJob = (value: unknown): TtsJob => {
  if (!value || typeof value !== 'object') throw new Error('Narration returned no job')
  const job = value as Partial<TtsJob>
  if (
    typeof job.id !== 'string' ||
    typeof job.key !== 'string' ||
    (job.status !== 'queued' &&
      job.status !== 'running' &&
      job.status !== 'done' &&
      job.status !== 'error')
  ) {
    throw new Error('Narration returned a malformed job')
  }
  return job as TtsJob
}

/** Queue one paragraph. The studio caches by text and voice, so a repeat is cheap. */
export const createTtsJob = async (
  text: string,
  voice: TtsVoice,
  signal?: AbortSignal,
): Promise<TtsJob> => {
  const value = await requestJson(`${ttsBaseUrl()}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      engine: voice.engine,
      voice: voice.voice,
      text,
    }),
    signal,
  })
  return asJob(value)
}

export const fetchTtsJob = async (id: string, signal?: AbortSignal): Promise<TtsJob> => {
  const value = await requestJson(`${ttsBaseUrl()}/api/jobs/${encodeURIComponent(id)}`, {
    method: 'GET',
    signal,
  })
  return asJob(value)
}

const abortError = (): DOMException => new DOMException('Aborted', 'AbortError')

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })

/**
 * Follow a queued job until it finishes.
 *
 * The studio generates one paragraph at a time and can take minutes on this CPU, so the
 * caller gets every status rather than only the final one; that is what lets a paragraph's
 * play button appear while the next one is still being spoken.
 */
export const waitForTtsJob = async (
  id: string,
  signal?: AbortSignal,
  onStatus?: (job: TtsJob) => void,
): Promise<TtsJob> => {
  let job = await fetchTtsJob(id, signal)
  onStatus?.(job)
  while (job.status === 'queued' || job.status === 'running') {
    await sleep(POLL_MS, signal)
    job = await fetchTtsJob(id, signal)
    onStatus?.(job)
  }
  if (job.status !== 'done') throw new Error(job.error || 'Narration failed')
  return job
}
