import { defineConfig, devices } from '@playwright/test'

/**
 * The suite runs against a production build served by `scripts/serve.mjs`, not the dev
 * server. That server is also the one that sends the cache headers, so the caching tests
 * below observe the real thing over HTTP rather than reading a file and believing it.
 *
 * The dev server transforms modules on demand, so the timings these tests measure are not
 * the timings a reader gets, and a request that should not happen can be masked by the
 * bundler having not finished. These tests are about bytes going out, which is exactly the
 * thing a dev build distorts.
 */
/**
 * The specs that answer "is the published data reaching the app, and is the app still
 * drawing it". They run before a UI change is pushed; everything else is nightly.
 *
 * File-level rather than tags: a spec is either part of the safety net or it is a
 * detailed regression suite, and a file-level split makes it impossible for a test to
 * belong to neither project. The two lists must stay disjoint so a full `playwright test`
 * runs every test exactly once.
 */
const CRITICAL_SPECS = [
  '**/advisory.spec.ts',
  '**/advisoryLinks.spec.ts',
  '**/caching.spec.ts',
  '**/field.spec.ts',
  '**/loading.spec.ts',
  '**/modelTracks.spec.ts',
  '**/radar.spec.ts',
  '**/satellite.spec.ts',
  '**/settings.spec.ts',
  '**/stormList.spec.ts',
  '**/trackPoints.spec.ts',
]

/**
 * The tour is being rebuilt, so its scenarios are kept out of the nightly budget until the
 * new structure settles. They still run in a plain `playwright test`, and in
 * `npm run test:e2e:tour` when the tour itself is being changed.
 */
const TOUR_SPECS = ['**/tour.spec.ts']

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // Software rendering only. These tests assert on requests and on text, never on pixels,
  // so there is nothing a GPU would buy and a lot of time it would cost.
  // Two. Each worker runs a software-rendered MapLibre with a live particle field, and
  // they share one CPU; at three, opening the app occasionally takes longer than any sane
  // assertion timeout and the suite fails on the machine rather than on the code.
  workers: 2,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  // Generous, because these run on software rendering: MapLibre and the particle field
  // share one CPU with the test runner, and a frame can take a couple of seconds to land.
  // A tighter budget turns a slow machine into a red build and trains everyone to retry,
  // which is worse than waiting.
  timeout: 120_000,
  // Wider than the default. The assertions here are mostly "the app has finished opening",
  // which on a loaded machine is a slow machine's problem, not a regression's.
  expect: { timeout: 30_000 },
  use: {
    // `localhost`, not 127.0.0.1: the MapTiler key is restricted to hostnames, and
    // `localhost` is on its list while the bare loopback address is not.
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'critical',
      testMatch: CRITICAL_SPECS,
      use: {
        ...devices['Desktop Chrome'],
      },
    },
    {
      name: 'nightly',
      testIgnore: [...CRITICAL_SPECS, ...TOUR_SPECS],
      use: {
        ...devices['Desktop Chrome'],
      },
    },
    {
      name: 'tour',
      testMatch: TOUR_SPECS,
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
  webServer: {
    // The fixture is written into the build before the server starts, so the cache tests
    // have real files to ask about. Everything else serves the fixture by intercepting the
    // app's own requests.
    command: 'npm run build && node e2e/write-fixture.mjs dist && node scripts/serve.mjs dist',
    url: 'http://localhost:5174',
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
