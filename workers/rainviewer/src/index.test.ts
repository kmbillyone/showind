import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import worker from './index'

interface StoredObject {
  body: string | ArrayBuffer
  uploaded: Date
  httpMetadata?: { contentType?: string; cacheControl?: string }
}

class FakeBucket {
  readonly objects = new Map<string, StoredObject>()

  async get(key: string): Promise<unknown> {
    const object = this.objects.get(key)
    if (!object) return null
    return {
      body: new Response(object.body).body,
      uploaded: object.uploaded,
      httpMetadata: object.httpMetadata,
      text: async () =>
        typeof object.body === 'string'
          ? object.body
          : new TextDecoder().decode(object.body),
      arrayBuffer: async () =>
        typeof object.body === 'string'
          ? new TextEncoder().encode(object.body).buffer
          : object.body,
    }
  }

  async put(
    key: string,
    value: string | ArrayBuffer,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } },
  ): Promise<void> {
    this.objects.set(key, {
      body: value,
      uploaded: new Date(),
      httpMetadata: options?.httpMetadata,
    })
  }
}

const context = {
  waitUntil: (promise: Promise<unknown>) => {
    void promise
  },
  passThroughOnException: () => undefined,
} as unknown as ExecutionContext

const indexBody = (host = 'https://tilecache.rainviewer.com'): string =>
  JSON.stringify({
    host,
    radar: { past: [{ time: 1_793_667_600, path: '/v2/radar/a2acef496150' }] },
  })

const tilePath = '/rainviewer/v2/radar/a2acef496150/512/7/104/52/2/1_0.png'

describe('RainViewer Worker', () => {
  let bucket: FakeBucket
  let cacheStore: Map<string, Response>

  beforeEach(() => {
    bucket = new FakeBucket()
    cacheStore = new Map()
    vi.stubGlobal('caches', {
      default: {
        match: async (request: Request) => cacheStore.get(request.url)?.clone(),
        put: async (request: Request, response: Response) => {
          cacheStore.set(request.url, response.clone())
        },
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('rewrites the index host and serves the cached copy', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(indexBody(), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const env = { DATA_BUCKET: bucket } as unknown as { DATA_BUCKET: R2Bucket }

    const first = await worker.fetch(
      new Request('https://winddata.littleai.space/rainviewer/index.json'),
      env,
      context,
    )
    expect(first.status).toBe(200)
    expect(await first.json()).toMatchObject({
      host: 'https://winddata.littleai.space/rainviewer',
    })
    expect(bucket.objects.has('rainviewer/index.json')).toBe(true)

    const second = await worker.fetch(
      new Request('https://winddata.littleai.space/rainviewer/index.json'),
      env,
      context,
    )
    expect(second.headers.get('x-rainviewer-cache')).toBe('HIT')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('fetches a tile once, then serves it from R2', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const env = { DATA_BUCKET: bucket } as unknown as { DATA_BUCKET: R2Bucket }

    const first = await worker.fetch(
      new Request(`https://winddata.littleai.space${tilePath}`),
      env,
      context,
    )
    expect(first.status).toBe(200)
    expect(first.headers.get('x-rainviewer-cache')).toBe('MISS')
    expect(bucket.objects.has(`rainviewer${tilePath.slice('/rainviewer'.length)}`)).toBe(true)

    cacheStore.clear()
    const second = await worker.fetch(
      new Request(`https://winddata.littleai.space${tilePath}`),
      env,
      context,
    )
    expect(second.status).toBe(200)
    expect(second.headers.get('x-rainviewer-cache')).toBe('HIT')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('serves a stale index when the upstream is rate limited', async () => {
    bucket.objects.set('rainviewer/index.json', {
      body: indexBody('https://winddata.littleai.space/rainviewer'),
      uploaded: new Date(Date.now() - 10 * 60_000),
      httpMetadata: { contentType: 'application/json' },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('rate limited', {
          status: 429,
          headers: { 'retry-after': '30' },
        }),
      ),
    )
    const env = { DATA_BUCKET: bucket } as unknown as { DATA_BUCKET: R2Bucket }

    const response = await worker.fetch(
      new Request('https://winddata.littleai.space/rainviewer/index.json'),
      env,
      context,
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('x-rainviewer-cache')).toBe('STALE')
  })

  it('forwards a tile rate limit without caching a failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('rate limited', {
          status: 429,
          headers: { 'retry-after': '20' },
        }),
      ),
    )
    const env = { DATA_BUCKET: bucket } as unknown as { DATA_BUCKET: R2Bucket }

    const response = await worker.fetch(
      new Request(`https://winddata.littleai.space${tilePath}`),
      env,
      context,
    )
    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('20')
    expect(bucket.objects.has(`rainviewer${tilePath.slice('/rainviewer'.length)}`)).toBe(false)
  })

  it('rejects an invalid tile path without calling upstream', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const env = { DATA_BUCKET: bucket } as unknown as { DATA_BUCKET: R2Bucket }

    const response = await worker.fetch(
      new Request('https://winddata.littleai.space/rainviewer/v2/radar/not-a-tile.png'),
      env,
      context,
    )
    expect(response.status).toBe(404)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
