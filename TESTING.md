# Testing

Three layers, each with a different job. The point of the split is that a normal change
gets feedback quickly; the expensive end-to-end pass is a nightly check, not a tax on
every edit. Pipeline tests are not in this repository.

## Fast checks

```sh
npm run check:fast        # frontend and Worker typecheck, lint, unit tests, build
npm run check:release     # check:fast plus the production build
```

`check:fast` runs the checks in that order and stops at the first failure. The
Storybook browser project is part of `npm test`; install its browser once with:

```sh
npx playwright install chromium
```

## Unit tests

Vitest has two projects in `vitest.config.ts`:

- the default Node project for `src/**/*.test.ts` and `workers/**/*.test.ts`;
- the Storybook project, which runs the stories as browser tests in headless Chromium.

Use `npm test -- <pattern>` to run one file or one name while working. Behaviour that can
be stated without a browser belongs in the Node project: interpolation, normalisation,
URL resolution, cache-policy matching and Worker routing all live there.

## End-to-end

The suite runs against a production build, not the dev server. Playwright starts:

```sh
npm run build
node e2e/write-fixture.mjs dist
node scripts/serve.mjs dist
```

The fixture supplies a deterministic forecast tree, and `scripts/serve.mjs` applies the
real cache policy and CORS headers. No external data host is needed. The suite is split
into three projects:

```sh
npm run test:e2e:critical # publication/data path, before a UI change
npm run test:e2e:nightly  # layout and interaction regressions, nightly/manual
npm run test:e2e:tour     # the tour scenarios, when the tour is being changed
npm run test:e2e          # all three, every spec exactly once
```

`critical` is the list in `CRITICAL_SPECS` in `playwright.config.ts`: loading, caching,
advisory, advisory links, satellite, radar, field, track points, model tracks, settings
and the storm list. `nightly` is every other spec except the tour. Keep the lists disjoint
so a plain run never executes a spec twice.

The suite uses software rendering and two workers. It asserts on requests, text and
observable state, not on GPU output, so a slower machine is not a regression. Budgets are
roughly 12 minutes for `critical`, 25 for `nightly` and 40 for the full suite.

## Cache-policy tests

`src/lib/cacheHeaders.test.ts` reads `public/_headers`, `deploy/data-headers.txt` and the
nginx reference map, then checks them against the URLs the app actually requests. This is
deliberately a file-level test: neither host reports an error when a rule stops matching,
so a rule that names the wrong path would otherwise ship silently. When a new mutable
document is written beside a run, add it to the policy and to this test rather than
widening an immutable wildcard.

`e2e/caching.spec.ts` observes the same policy over HTTP from the built preview. Keep both:
the unit test proves the rules are coherent, and the end-to-end test proves the server
applies them.

## When to add a test

- **Frontend logic** (interpolation, normalisation, URL or layer resolution) →
  `src/**/*.test.ts`.
- **Worker routing, MIME types, cache headers** → `workers/**/*.test.ts` or
  `src/lib/cacheHeaders.test.ts`.
- **Wiring that only exists in a real build** (manifest registration, a request that must
  not happen, an SPA fallback) → Playwright.
- **Visual or layout regression** → Playwright, and only for a rule that is hard to state
  as a unit test.

Do not add an E2E test for each small UI change. If a change is covered by an existing
scenario, extend that scenario with a `test.step` instead of loading the app again.

## Consolidating E2E

One page load is expensive on software rendering, so tests that share setup belong in one
scenario:

```ts
test('the picker labels and groups every published layer', async ({ page, served }) => {
  await page.goto('/')
  await waitForOpen(page, served)

  await test.step('offers the rain windows', async () => {
    // ...
  })
  await test.step('labels a selected layer in its published unit', async () => {
    // ...
  })
})
```

Keep one assertion theme per step, and keep the failure message specific. A scenario that
asserts twelve unrelated facts is worse than three short ones; a scenario that reloads the
same page for each fact is worse than both.

## Advisory prose

The advisory's golden tests live in the pipeline, not here. In this repository, test what
the frontend does with a published advisory: parsing, source links, section navigation and
the audio URL it resolves. Do not duplicate the pipeline's wording checks.
