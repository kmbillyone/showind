// What the host tells the browser about the frame files.
//
// Observed over HTTP rather than asserted from the file, because the failure this guards is
// a host that ignores the configuration entirely: `vite preview` answers every request with
// `no-cache`, frames included, and does that silently and correctly according to its own
// docs. Reading the file would have passed while the app re-downloaded 50MB a field on
// every visit.

import { expect, test } from './harness'
import { RUN_ID } from './fixture'

const IMMUTABLE = 'public, max-age=31536000, immutable'

/** A real HTTP response, so the header is observed rather than inferred. */
const cacheControl = async (
  request: import('@playwright/test').APIRequestContext,
  path: string,
): Promise<string | null> => {
  const response = await request.get(path)
  return response.headers()['cache-control'] ?? null
}

test.describe('the cache policy the app depends on', () => {
  test('serves a frame as immutable, so a second visit costs nothing', async ({ request }) => {
    // The frame the fixture names. Its bytes are a function of the run, the step and the
    // field, and nothing rewrites one in place.
    expect(await cacheControl(request, `/aifs/runs/${RUN_ID}/frames/024h-tp6h.bin`)).toBe(IMMUTABLE)
  })

  test('never caches the pointer, whose answer changes every cycle', async ({ request }) => {
    expect(await cacheControl(request, '/aifs/latest.json')).toBe('no-cache')
  })

  test('does not cache a document the pipeline can write after publishing the run', async ({ request }) => {
    // Written by a later command, at a URL that then never changes again. Immutable here
    // is a promise the host cannot keep, and the cost is an advisory nobody is ever shown.
    expect(await cacheControl(request, `/aifs/runs/${RUN_ID}/packet.json`)).toBe('no-cache')
  })

  test('revalidates the document that points at the bundles', async ({ request }) => {
    // A stale index.html is an app that has stopped updating.
    expect(await cacheControl(request, '/')).toBe('no-cache')
  })

test('still serves the bytes it promised to cache', async ({ request }) => {
    // A header on a 404 would be a broken promise rather than a small one.
    const response = await request.get(`/aifs/runs/${RUN_ID}/frames/024h-tp6h.bin`)
    expect(response.status()).toBe(200)
    expect((await response.body()).length).toBeGreaterThan(0)
  })
})

// The forecast is on its own host, so every request the app makes to it is cross-origin and
// every one of them fails without a header the app cannot see the absence of. A missing
// Access-Control-Allow-Origin does not produce an error page: the app loads, renders an empty
// map, and the console says "blocked by CORS policy" about a URL that looks perfectly valid.
// This is the whole reason the policy file exists, tested at the level where a header is an
// actual HTTP response rather than a line in a configuration.
test.describe('the forecast host is reachable from another origin', () => {
  test('allows the application to read the pointer', async ({ request }) => {
    const response = await request.get('/aifs/latest.json')
    expect(response.status()).toBe(200)
    expect(response.headers()['access-control-allow-origin']).toBe('*')
  })

  test('allows the application to read a frame, which is the large one', async ({ request }) => {
    const response = await request.get(`/aifs/runs/${RUN_ID}/frames/024h-tp6h.bin`)
    expect(response.status()).toBe(200)
    expect(response.headers()['access-control-allow-origin']).toBe('*')
  })

  test('answers a preflight, so adding a request header later does not break', async ({ request }) => {
    const response = await request.fetch('/aifs/latest.json', {
      method: 'OPTIONS',
      headers: { Origin: 'https://knowind.littleai.space', 'Access-Control-Request-Method': 'GET' },
    })
    expect(response.headers()['access-control-allow-origin']).toBe('*')
    expect(response.headers()['access-control-allow-methods']).toContain('GET')
  })

  test('exposes the headers a range request would need', async ({ request }) => {
    // Nothing reads a header off a data response today. Content-Range is listed anyway,
    // because the day something requests part of a frame instead of all of it, this is the
    // header the browser hides unless it is named here.
    const response = await request.get(`/aifs/runs/${RUN_ID}/frames/024h-tp6h.bin`)
    expect(response.headers()['access-control-expose-headers']).toContain('Content-Range')
  })
})
