import { test as base, expect, type Page } from '@playwright/test'

import {
  frameBody,
  steeringFields,
  heightAt,
  isHeightField,
  isPressureField,
  pressureAt,
  manifest,
  packet,
  parseContourUrl,
  parseFrameUrl,
  parseSteeringUrl,
  pointer,
  steeringDocument,
  tracks,
  valueAt,
  contourDocument,
  contourFile,
  ridgeDocument,
  troughDocument,
  ensembleDocument,
  guidanceEnsembleDocument,
  guidanceIndex,
  guidanceTrackDocument,
  satelliteObservations,
  environmentDocument,
  runLevelPacket,
  type FrameRequest,
} from './fixture'

/**
 * What the fixture served, and how the app asked for it.
 *
 * The request log is the reason these tests exist: the change they protect was about how
 * many bytes a layer costs, and a test that only asserts the map looks right would have
 * passed with the map fetching the whole run.
 */
export interface Served {
  /** Every frame request, in the order it went out. */
  requests: FrameRequest[]
  /** The ones the fixture has finished answering. */
  answered: FrameRequest[]
  /** Only the frames for one field, which is what a layer's cost is counted in. */
  forField: (name: string) => FrameRequest[]
}

export interface FixtureOptions {
  /** Fails these requests instead of answering them, to exercise the error state. */
  fail?: (request: FrameRequest) => boolean
  /**
   * Holds these requests back, to exercise the waiting state.
   *
   * A predicate rather than a blanket delay, because delaying the wind as well would mean
   * the app is still opening while the test is already asserting on the layer it opened.
   */
  delayMs?: (request: FrameRequest) => number | undefined
  /** Intercepts one request and fails it, to exercise Retry. */
  failOnce?: (request: FrameRequest) => boolean
  /**
   * Adds storms to the fixture's track document.
   *
   * The two fixture storms both cover every published step, which is what they need to be
   * for the picker's own tests, and it means a run can never reproduce a storm that is not
   * there at some hour -- a lone seeded centre, or one that has already dissipated. Those
   * are exactly the shapes that expose the at-this-hour rules, so they are added here rather
   * than by rewriting the fixture for one test.
   */
  extraTracks?: Track[]
  /** Whether the run publishes trough axes. */
  troughs?: boolean
  /**
   * Whether the run publishes per-member ensemble tracks.
   *
   * True by default, so the layer picker and the probability layer are exercised against
   * a real document. A test that needs a run without the layer passes false.
   */
  ensemble?: boolean
  /** Whether deterministic comparison tracks are published. */
  guidance?: boolean
  /**
   * Serve a run-level advisory instead of the per-step translations, with this ISO
   * instant as the satellite phrase's analysis time.
   */
  runLevelAdvisory?: string
}

export interface Track {
  id: string
  name?: string
  points: {
    offsetHours: number
    latitude: number
    longitude: number
    windKmh?: number
    pressure?: number
  }[]
}

const json = (body: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(body),
})

const notFound = () => ({ status: 404, contentType: 'application/json', body: '{}' })

const binary = (body: Buffer) => ({ status: 200, contentType: 'application/octet-stream', body })

/** Install the fixture on a page and return the log of what was asked for. */
/**
 * The step the playhead is on, in hours.
 *
 * Read from the slider's own value rather than from a label in the card. The card used to
 * print "+24h" beside the play button and the tests read the offset from it; the label is
 * gone now, and the input is the better source anyway -- it is the control, its value is the
 * thing the tests are actually about, and it does not need formatting to be parsed.
 */
export const currentOffset = async (page: import('@playwright/test').Page) =>
  Number(await page.locator('.timeline-range').inputValue())

/** The step as a label, "+24h", for the rare assertion that wants the wording. */
export const offsetLabel = (hours: number) => `+${hours}h`

export const serveFixture = async (page: Page, options: FixtureOptions = {}): Promise<Served> => {
  const requests: FrameRequest[] = []
  const answered: FrameRequest[] = []
  let failedOnce = false

  await page.route('**/guidance/**', async (route) => {
    const url = route.request().url()
    if (!options.guidance) return route.fulfill(notFound())
    if (url.endsWith('latest.json')) return route.fulfill(json(guidanceIndex()))
    const model = /\/guidance\/models\/([^/]+)\//.exec(url)?.[1]
    if (!model) return route.fulfill(notFound())
    if (url.endsWith('ensemble-tracks.json')) {
      return route.fulfill(json(guidanceEnsembleDocument(model)))
    }
    return route.fulfill(json(guidanceTrackDocument(model)))
  })

  await page.route('**/aifs/**', async (route) => {
    const url = route.request().url()
    if (url.endsWith('latest.json')) return route.fulfill(json(pointer()))
    // Before the tracks route: `ensemble-tracks.json` also ends with `tracks.json`,
    // and answering it with the deterministic track document makes it an invalid
    // ensemble and hides the probability layer.
    if (url.endsWith('ensemble-tracks.json')) return route.fulfill(json(ensembleDocument()))
    if (url.endsWith('tracks.json')) {
      const document = tracks()
      if (options.extraTracks?.length) {
        document.tracks.push(
          ...options.extraTracks.map((track) => ({
            id: track.id,
            name: track.name ?? track.id,
            basin: 'AIFS basin',
            status: 'active',
            source: 'test',
            // The track's own fields, written the way the wire writes them. A caller names a
            // wind in km/h because that is the unit the app shows; the document carries m/s,
            // and the app's normalizer ignores a `windKmh` key it is handed, so a seeded
            // storm used to arrive with no wind at all.
            points: track.points.map((point) => ({
              offsetHours: point.offsetHours,
              latitude: point.latitude,
              longitude: point.longitude,
              kind: point.offsetHours === 0 ? 'analysis' : 'forecast',
              time: new Date(Date.parse(document.runTime) + point.offsetHours * 3600_000).toISOString(),
              validTime: new Date(Date.parse(document.runTime) + point.offsetHours * 3600_000).toISOString(),
              ...(point.windKmh === undefined ? {} : { windMps: point.windKmh / 3.6 }),
              ...(point.pressure === undefined ? {} : { pressureHpa: point.pressure }),
            })),
          })),
        )
        document.count = document.tracks.length
      }
      return route.fulfill(json(document))
    }
    if (url.endsWith('manifest.json')) {
      return route.fulfill(json(manifest({
        troughs: options.troughs !== false,
        ensemble: options.ensemble !== false,
      })))
    }
      // The steering field, beside the ridges document. Absent from a run whose model sent
      // no level winds, so it is answered explicitly rather than falling through to the
      // 404 below: the steering tests need it present and the rest need it harmless.
      if (url.endsWith('steering.json')) return route.fulfill(json(steeringDocument()))
    // Precomputed contour geometry. The index is small and the per-step files are
    // answered individually, exactly as the pipeline publishes them.
    if (url.endsWith('contours.json')) return route.fulfill(json(contourDocument()))
    const contour = parseContourUrl(url)
    if (contour) return route.fulfill(json(contourFile(contour.field, contour.offsetHours)))
    if (url.endsWith('ridges.json')) return route.fulfill(json(ridgeDocument()))
    if (url.endsWith('troughs.json')) return route.fulfill(json(troughDocument()))
    // The bands themselves, one file per lead time, as the run now publishes them. Answered
    // before the frame branch below because these are the steering field and not a frame:
    // they are not a field of a variable, they carry all three bands, and a reader handed a
    // frame instead would find a plausible grid of the wrong numbers.
    if (parseSteeringUrl(url)) return route.fulfill(binary(steeringFields()))
    // The advisory lives here. A run published without an API key has no packet.json at all,
    // which is why this was optional until the panel needed something to render.
    if (url.endsWith('packet.json')) {
      return route.fulfill(
        json(options.runLevelAdvisory ? runLevelPacket(options.runLevelAdvisory) : packet()),
      )
    }
    if (url.endsWith('satellite-observations.json')) {
      return options.satellite
        ? route.fulfill(json(satelliteObservations()))
        : route.fulfill(notFound())
    }
    if (url.endsWith('environment.json')) {
      return options.environment
        ? route.fulfill(json(environmentDocument()))
        : route.fulfill(notFound())
    }
    // packet.json and the ridges document are optional and absent from a
    // run published without an API key, which is the ordinary case.
    if (!url.split('?')[0].endsWith('.bin')) return route.fulfill(notFound())

    const frame = parseFrameUrl(url)
    if (!frame) return route.fulfill(notFound())
    requests.push(frame)

    const shouldFail = (options.fail?.(frame) ?? false) ||
      (!failedOnce && (options.failOnce?.(frame) ?? false))
    if (shouldFail) {
      if (options.failOnce) failedOnce = true
      return route.fulfill({ status: 503, contentType: 'application/octet-stream', body: '' })
    }
    const delay = options.delayMs?.(frame)
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    const result = await route.fulfill({
      status: 200,
      contentType: 'application/octet-stream',
      body: frameBody(
        isHeightField(frame.name)
          ? heightAt
          : isPressureField(frame.name)
            ? pressureAt
            : valueAt(frame.name, frame.offsetHours),
      ),
    })
    answered.push(frame)
    return result
  })

  return {
    requests,
    answered,
    forField: (name) => requests.filter((request) => request.name === name),
  }
}

/**
 * Wait for the app to have finished what it intends to do on open.
 *
 * Without this every count is a race: an assertion could pass because the app was slow
 * rather than because it asked for less. Waiting on the wind having been *answered* rather
 * than merely asked for is the part that matters, because a request is recorded the moment
 * it is intercepted and the app is not interactive until the bytes arrive.
 */
export const waitForOpen = async (page: Page, served: Served): Promise<void> => {
  await expect(page.locator('.map-layer-picker')).toBeVisible()
  await expect(page.locator('.timeline-range')).toBeVisible()
  await expect
    .poll(() => served.answered.filter((r) => r.name === '10u' || r.name === '10v').length)
    .toBeGreaterThan(1)
}

/** Open the layer menu, for tests that need to inspect its groups and items. */
export const openLayerMenu = async (page: Page): Promise<void> => {
  await page.locator('.map-layer-picker').click()
  await expect(page.locator('.layer-menu')).toBeVisible()
}

export const test = base.extend<{ served: Served }>({
  served: async ({ page }, use) => {
    const served = await serveFixture(page)
    await use(served)
  },
})

export { expect }
