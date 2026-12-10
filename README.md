# ShoWIND 風報

ShoWIND 風報 is an interactive, AI-assisted tropical-cyclone intelligence frontend. It
brings forecast fields, observed satellite and radar imagery, agency tracks, guidance and
a written analysis advisory onto one map and one timeline.

This repository is the application and its Cloudflare deployment: the React frontend,
the static-asset Worker, the radar Worker and the RainViewer Worker. The pipeline that
downloads model data, builds the forecast documents and writes advisory narration is
separate and is not part of this repository. The frontend reads published JSON and
binary data from a data host; it does not generate forecasts.

The public application is <https://showind.littleai.space>.

## AI in ShoWIND

AI is part of both what ShoWIND shows and how it was built.

**In the product**

- **AI period analysis.** After a run is published, the pipeline's AI environment worker
  reads the run's track chart with a vision model and writes the forecast summary shown
  in the advisory, plus bilingual segment captions, key steps, track and intensity
  factors, causes and confidence. The guided tour turns those segments into its analysis
  slides. The worker lives in the pipeline, not in this repository, and talks to an
  OpenAI-compatible endpoint.
- **Optional analysis endpoint.** `VITE_ANALYSIS_API_URL` can point the panel at a live
  analysis service. When it is unset or the request fails, the app falls back to a
  briefing assembled locally from the run's numbers, so the panel never depends on it.
- **Cantonese narration.** Advisory sections can be published as audio under
  `advisory-audio/`. The audio is generated outside this repository by a CPU-only studio
  with two engines, M5 voice cloning and canto-tts, both using the 新聞主播1 reference
  voice. The browser only plays the published files; `VITE_TTS_BASE_URL` adds
  development-only comparison controls.

**In development**

ShoWIND is mostly vibe-coded: the code was written conversationally, prompt-first, in
[OpenCode](https://opencode.ai), primarily with DeepSeek V4.1 Flash, against a
human-written specification, data contract and design direction. AI output gets no
shortcut through review. The release suite and the Playwright end-to-end tests still have
to pass before a change is deployed.

## What is here

- A MapLibre map with AIFS wind, pressure, temperature, moisture and other field layers.
- Animated forecast tracks, ensemble tracks and deterministic guidance from other models.
- Observed Himawari/GOES/MODIS satellite imagery through NASA GIBS.
- HKO and JMA radar, plus a RainViewer composite, on the same timeline.
- A bilingual (English and traditional Chinese) AI-assisted analysis advisory, with
  published Cantonese narration when the data host provides it.
- Layer explainer articles and a guided storm-analysis tour built from AI-written
  segments when `environment.json` is available.
- A source-level Storybook, Vitest unit tests and a Playwright end-to-end suite.

The stack is React 19, TypeScript, Vite 8, Tailwind CSS 4, MapLibre GL and Three.js.

## Quick start

Requirements: Node `^20.19.0` or `>=22.12.0`, and npm.

```sh
npm install
cp .env.example .env.local
# Set MAPTILER_API_KEY in .env.local if you want the MapTiler basemaps.
npm run dev
```

Open <http://localhost:5173>. The default data URLs point at the public production data
host, so the app runs without a local pipeline. The OpenFreeMap basemaps work without a
MapTiler key; the ocean and data-visualisation basemaps are omitted when no key is set.

`MAPTILER_API_KEY` is a browser-side value: it ships in the bundle and in every tile
request. It is not a secret. Restrict it to the hostnames that may use it in the MapTiler
account.

## Configuration

Vite reads variables from `.env.local` (ignored by git) and from the process environment.
Only variables prefixed with `VITE_` or `MAPTILER_` reach the browser. A deployed build
must not contain a local studio URL or the internal replay flag.

| Variable | Default | Purpose |
|---|---|---|
| `MAPTILER_API_KEY` | empty | Enables the MapTiler ocean and data-visualisation basemaps. |
| `VITE_FORECAST_MANIFEST_URL` | `https://winddata.littleai.space/aifs/latest.json` | Pointer to the active AIFS run. |
| `VITE_RADAR_DOCUMENT_URL` | `https://winddata.littleai.space/radar/latest.json` | HKO radar index published by the radar Worker. |
| `VITE_GUIDANCE_URL` | `https://winddata.littleai.space/guidance/latest.json` | Deterministic guidance index. |
| `VITE_RAINVIEWER_INDEX_URL` | production proxy in production builds, RainViewer directly in development | RainViewer index, optionally rewritten by the RainViewer Worker. |
| `VITE_MODELS_URL` | `/models.json` in development, the data host in production | Optional field-model discovery document. |
| `VITE_ANALYSIS_API_URL` | empty | Optional AI analysis endpoint; empty falls back to a local briefing. |
| `VITE_AIFS_PROXY` | `http://127.0.0.1:5177` | Development proxy for `/aifs` and `/aigfs`. |
| `VITE_HISTORICAL_PROXY` | `http://127.0.0.1:5182` | Development proxy for `/historical`. |
| `VITE_TTS_PROXY` | `http://127.0.0.1:5180` | Development proxy for `/tts`. |
| `VITE_ALLOWED_HOSTS` | empty | Comma-separated extra Host headers the dev server may answer. |
| `VITE_HISTORICAL_MODE` | unset | Set to `1` only for an internal replay build. |
| `VITE_HISTORICAL_BASE_URL` | `/historical` | Base path for an internal replay tree. |
| `VITE_TTS_BASE_URL` | empty | Enables development narration controls against the TTS studio. |

Historical replay and narration generation are internal development tools, not public
features. `build:production` forces the replay flag off and the studio URL empty. Do not
set either in the Cloudflare build environment.

## Data host

The application is deliberately separate from the forecast host. Production reads
`winddata.littleai.space`, an R2-backed host; the application Worker serves only the
frontend. This keeps a multi-gigabyte data set out of the application deployment and lets
the forecast update independently of the code.

The frontend expects the data host to publish:

- `aifs/latest.json`, pointing at the active run's `manifest.json`.
- The run-relative URLs named by that manifest: field frames, tracks, packet and
  environment/advisory documents, contour and steering geometry, ensemble tracks, and
  optional narration under `advisory-audio/`.
- `guidance/latest.json` and the track documents it names.
- `radar/latest.json` and the HKO frames written by `workers/radar/`.
- `rainviewer/index.json` and cached tiles written by `workers/rainviewer/`.
- Optionally `models.json`, the field-model discovery document.

The complete cache contract is in [`deploy/data-headers.txt`](deploy/data-headers.txt).
Frames and other content-addressed run files are immutable; pointers and documents that
can be rewritten under a stable name are `no-cache`; advisory audio is `no-cache` because
a section can be regenerated under the same filename. The data host must send CORS headers
for the application origin. A fork that publishes its own data must implement the same
paths and policy.

When the application hostname changes, add the new origin to the `winddata` R2 bucket's
CORS policy (`npx wrangler r2 bucket cors list winddata`). Without it, the data host can
still return 200 to curl while the browser reports the request as a generic
`NetworkError`.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the Vite development server. |
| `npm run build` | Type-check and build the site into `dist/`. |
| `npm run build:internal` | Build with historical replay enabled. |
| `npm run build:production` | Build with production data URLs, replay off and no studio. |
| `npm run preview` | Serve `dist/` with the declared cache policy on port 5174. |
| `npm run typecheck` | Type-check the frontend. |
| `npm run typecheck:worker` | Type-check both Cloudflare Workers. |
| `npm run lint` | Run ESLint. |
| `npm test` | Run Vitest unit and Storybook browser tests. |
| `npm run test:e2e` | Run the full Playwright suite. |
| `npm run test:e2e:critical` | Run the publication and data-path scenarios. |
| `npm run check:fast` | Type-check, lint, unit-test and build. |
| `npm run check:release` | Fast checks plus the production build. |
| `npm run storybook` | Start Storybook on port 6006. |

See [`TESTING.md`](TESTING.md) for the test layout and budgets.

## Deployment

### Application Worker

`wrangler.app.jsonc` deploys the built `dist/` directory as a static-asset Worker with an
SPA fallback. The production Worker is named `windscope`; the application hostname is
attached to it as a Cloudflare custom domain at <https://showind.littleai.space>.

```sh
npm run deploy:app
```

That command runs `build:production` and then `wrangler deploy`. Authenticate Wrangler
first, or provide `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment.
For Cloudflare Workers Builds, use `npm run build:production` as the build command and
`npx wrangler deploy --config wrangler.app.jsonc` as the deploy command, with
`MAPTILER_API_KEY` configured as a build variable.

### Radar Worker

`workers/radar/` fetches HKO radar images and writes `radar/latest.json` and the frames
directly to R2 on three five-minute cron triggers. It is bound to the `winddata` bucket
through `RADAR_BUCKET`. It has no public route: R2 serves the frames.

```sh
npm run deploy:radar
```

### RainViewer Worker

`workers/rainviewer/` serves cached RainViewer tiles from R2 under
`winddata.littleai.space/rainviewer/*`, so a browser does not spend its own RainViewer
request budget. It is bound to `winddata` through `DATA_BUCKET`.

```sh
npm run deploy:rainviewer
```

Install the R2 lifecycle rules so cached tiles do not accumulate:

```sh
npx wrangler r2 bucket lifecycle add winddata rainviewer-tiles \
  "rainviewer/v2/radar/" --expire-days 1
npx wrangler r2 bucket lifecycle add winddata rainviewer-coverage \
  "rainviewer/v2/coverage/" --expire-days 7
```

### Forking

The checked-in names and hostnames are the production deployment, not a generic template.
A fork must change the Worker names in `wrangler.app.jsonc` and `workers/*/wrangler.jsonc`,
the R2 bucket name in both Worker configs, the RainViewer route and zone, the production
data URLs in `package.json`, and the default URLs in `src/lib/forecast.ts`,
`src/lib/radar.ts`, `src/lib/guidance.ts` and `src/lib/models.ts`. It also needs its own
data host implementing the contract above.

### Cache policy in local preview

`scripts/serve.mjs` reads `public/_headers` for the application and
`deploy/data-headers.txt` for the data host, so a local production build and the Playwright
suite observe the same cache headers as the deployment. It sends the data host's CORS
headers for `/aifs/`, `/aigfs/`, `/radar/` and `/guidance/`. The nginx file in
`deploy/nginx/` is a reference implementation of the same rules for a local data tree; it
is not part of the Cloudflare production path.

## License and attribution

The source code is released under the [MIT License](LICENSE). Forecast, observation,
basemap and radar data are not included in this repository and remain subject to their
providers' terms. See [`NOTICE`](NOTICE) for the data sources, attribution requirements
and trademarks.

ShoWIND 風報 is not affiliated with or endorsed by the Hong Kong Observatory, the Japan
Meteorological Agency, ECMWF, NASA or any other data provider.
