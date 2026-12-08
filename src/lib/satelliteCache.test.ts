import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('maplibre-gl', () => ({ addProtocol: vi.fn() }))

import {
  clearSatelliteCache,
  readSatelliteTile,
} from './satelliteCache'

const url = 'https://gibs.earthdata.nasa.gov/tile/6/27/56.png'

const response = (status: number, body = new Uint8Array([1, 2, 3])): Response =>
  new Response(body, { status })

describe('satellite tile retries', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    await clearSatelliteCache()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('retries a transient 404 and returns the recovered tile', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(404))
      .mockResolvedValueOnce(response(200))
    vi.stubGlobal('fetch', fetchMock)

    const pending = readSatelliteTile(url)
    await vi.advanceTimersByTimeAsync(400)
    const data = await pending

    expect(data.byteLength).toBe(3)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not cache a missing tile permanently', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(404))
    vi.stubGlobal('fetch', fetchMock)

    const first = readSatelliteTile(url)
    await vi.advanceTimersByTimeAsync(1_400)
    await first
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // Within the short negative-cache window there is no new request.
    await readSatelliteTile(url)
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // Once the window has passed, the same URL is allowed to recover.
    await vi.advanceTimersByTimeAsync(20_100)
    const retry = readSatelliteTile(url)
    await vi.advanceTimersByTimeAsync(1_400)
    await retry
    expect(fetchMock.mock.calls.length).toBeGreaterThan(3)
  })
})
