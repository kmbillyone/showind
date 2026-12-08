import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Which commit this bundle is, so the running site can say so.
 *
 * Cloudflare injects `CF_PAGES_COMMIT_SHA` when the app is built there. The commit's own
 * date is read from git rather than from the build machine's clock, because a redeploy of
 * an unchanged commit must not look like a new release.
 */
const gitOutput = (...args: string[]): string => {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return ''
  }
}

const buildStamp = {
  __COMMIT__: JSON.stringify(process.env.CF_PAGES_COMMIT_SHA || gitOutput('rev-parse', 'HEAD')),
  __COMMIT_DATE__: JSON.stringify(gitOutput('log', '-1', '--format=%cI')),
}

/**
 * Refuse to build if a forecast tree has been left inside `public/`.
 *
 * `public/` is copied verbatim into `dist/`, and the forecast is several gigabytes across
 * a few thousand files. A deployment that carried it would be slow and would publish
 * another machine's data under the app's own origin.
 */
const refuseForecastInPublic = (): Plugin => ({
  name: 'refuse-forecast-in-public',
  buildStart() {
    for (const name of ['aifs', 'data']) {
      const dir = resolve('public', name)
      if (!existsSync(dir)) continue
      const entries = readdirSync(dir, { withFileTypes: true })
      if (entries.length === 0) continue
      throw new Error(
        `public/${name} holds ${entries.length} entries. The forecast is served from its ` +
          'own host, not from the frontend build. Remove it before building.',
      )
    }
  },
})

/**
 * Optional local development proxies.
 *
 * The deployed app reads the public data host named in `src/lib/forecast.ts`. These
 * proxies exist for working against a local data server without changing that default:
 * set `VITE_FORECAST_MANIFEST_URL=/aifs/latest.json`, or point the historical/TTS tools
 * at their local services.
 */
const localProxy = (target: string, rewrite?: (path: string) => string) => ({
  target,
  changeOrigin: true,
  ...(rewrite ? { rewrite } : {}),
})

const allowedHosts = (process.env.VITE_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean)

export default defineConfig({
  define: buildStamp,
  plugins: [react(), tailwindcss(), refuseForecastInPublic()],
  // MapTiler's key is a browser-side value that ships in the bundle. It is not a secret;
  // restrict it to this host in the MapTiler account rather than treating it as one.
  envPrefix: ['VITE_', 'MAPTILER_'],
  optimizeDeps: {
    exclude: ['maplibre-gl'],
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/aifs': localProxy(process.env.VITE_AIFS_PROXY ?? 'http://127.0.0.1:5177'),
      // The experimental AIGFS field model follows the same local tree. It is development
      // only; a production build has no route to it unless the data host publishes one.
      '/aigfs': localProxy(process.env.VITE_AIFS_PROXY ?? 'http://127.0.0.1:5177'),
      '/historical': localProxy(
        process.env.VITE_HISTORICAL_PROXY ?? 'http://127.0.0.1:5182',
        (path) => path.replace(/^\/historical/, ''),
      ),
      '/tts': localProxy(
        process.env.VITE_TTS_PROXY ?? 'http://127.0.0.1:5180',
        (path) => path.replace(/^\/tts/, ''),
      ),
    },
    // Add the hostname of a tunnel or preview proxy here, comma-separated. An empty list
    // keeps Vite's default localhost-only behaviour.
    allowedHosts,
  },
})
