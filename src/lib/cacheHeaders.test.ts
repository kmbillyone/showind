// What the hosts are told about caching, and whether that claim is true.
//
// There are two hosts now, each with its own policy. `public/_headers` is read by Cloudflare
// Pages and covers the application. `deploy/data-headers.txt` covers the forecast on R2 and
// is mirrored by the uploader's object metadata and the local nginx fallback. Neither file
// can be observed from inside the app, and neither produces an error when it stops matching
// its paths, so these tests read them and check them against two things they cannot see
// themselves: the URLs the app actually fetches, and the files the pipeline can still write
// after a run has been published.
//
// The failure this guards is specific and easy to ship by accident. Everything under
// `aifs/runs/` looks immutable, so a wildcard is tempting. But satellite-observations.json
// is written by a separate command after the sync, packet.json with it, and tracks.json by
// a rebuild once the BUFR cyclone tracks disseminate -- all into the run directory, at URLs
// that then never change again. Marking any of them immutable promises a reader an advisory,
// satellite observations or a storm list they will never be shown, silently and forever.
//
// The CORS tests exist because of the same split. While the forecast shared a hostname with
// the application it was same-origin and needed no CORS at all, which was the reason to do it
// that way. It now has its own hostname, so every fetch the app makes is cross-origin and
// every one of them fails without a header that nothing else in the project would notice was
// missing.

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// The parser and the matcher are the server's, not a copy of them. Asserting against a
// reimplementation would let the two disagree, which is the whole failure this file exists
// to prevent.
import { fallbackPolicyFor, parseHeaders, policyFor as matchPolicy } from '../../scripts/cachePolicy.mjs'

const NGINX_PATH = fileURLToPath(new URL('../../deploy/nginx/windscope-data.conf', import.meta.url))
const NGINX_SOURCE = readFileSync(NGINX_PATH, 'utf8')
const NGINX_IMMUTABLE = 'public, max-age=31536000, immutable'

/** The `map $uri $windscope_cache { ... }` block, as a list of [regex, policy]. */
const nginxPolicyFor = (path: string): string => {
  const map = NGINX_SOURCE.slice(
    NGINX_SOURCE.indexOf('map $uri $windscope_cache'),
    NGINX_SOURCE.indexOf('server {'),
  )
  const rules = [...map.matchAll(/~\^(\/[^\s]+?)\s+"(.*?)";/g)]
  const match = rules.find(([, pattern]) => new RegExp(pattern).test(path))
  return match?.[2] ?? 'no-cache'
}

/**
 * The body of one `location` block, matched on braces rather than on a line range, because
 * the block that matters here is the one the file is most likely to be rearranged around.
 */
const nginxLocation = (header: string): string => {
  const start = NGINX_SOURCE.indexOf(header)
  if (start < 0) return ''
  let depth = 0
  for (let i = NGINX_SOURCE.indexOf('{', start); i < NGINX_SOURCE.length; i += 1) {
    if (NGINX_SOURCE[i] === '{') depth += 1
    else if (NGINX_SOURCE[i] === '}') {
      depth -= 1
      if (depth === 0) return NGINX_SOURCE.slice(start, i + 1)
    }
  }
  return ''
}

const DATA_HEADERS_PATH = fileURLToPath(new URL('../../deploy/data-headers.txt', import.meta.url))
const SITE_HEADERS_PATH = fileURLToPath(new URL('../../public/_headers', import.meta.url))
const RUN = '20260930T180000Z'

/**
 * A location's body with the OPTIONS preflight removed.
 *
 * Needed because the preflight repeats the same `Access-Control-Allow-Origin` line as the GET
 * path, so a plain `toContain` on the whole block cannot tell the two apart -- and cannot tell
 * a working configuration from one where the GET path lost its header, which is the failure
 * this whole section exists to catch.
 */
const withoutPreflight = (block: string): string => {
  const start = block.indexOf('if ($request_method = OPTIONS)')
  if (start < 0) return block
  let depth = 0
  for (let i = block.indexOf('{', start); i < block.length; i += 1) {
    if (block[i] === '{') depth += 1
    else if (block[i] === '}') {
      depth -= 1
      if (depth === 0) return block.slice(0, start) + block.slice(i + 1)
    }
  }
  return block
}

const dataRules = parseHeaders(readFileSync(DATA_HEADERS_PATH, 'utf8'))
const siteRules = parseHeaders(readFileSync(SITE_HEADERS_PATH, 'utf8'))

/** The most specific matching pattern wins, which is how both hosts apply these files. */
const policyFor = (path: string): string | undefined => matchPolicy(dataRules, path)

const cacheControlFor = {
  pointer: policyFor('/aifs/latest.json'),
  frame: policyFor(`/aifs/runs/${RUN}/frames/036h-tp6h.bin`),
  manifest: policyFor(`/aifs/runs/${RUN}/manifest.json`),
  tracks: policyFor(`/aifs/runs/${RUN}/tracks.json`),
  ridges: policyFor(`/aifs/runs/${RUN}/ridges.json`),
  troughs: policyFor(`/aifs/runs/${RUN}/troughs.json`),
  contours: policyFor(`/aifs/runs/${RUN}/contours.json`),
  contourFile: policyFor(`/aifs/runs/${RUN}/contours/036h-gh500.json`),
  steering: policyFor(`/aifs/runs/${RUN}/steering.json`),
  steeringFile: policyFor(`/aifs/runs/${RUN}/steering/036h.bin`),
  flow: policyFor(`/aifs/runs/${RUN}/flow.json`),
  flowFile: policyFor(`/aifs/runs/${RUN}/flow/200/036h.bin`),
  ensemble: policyFor(`/aifs/runs/${RUN}/ensemble-tracks.json`),
  packet: policyFor(`/aifs/runs/${RUN}/packet.json`),
  advisory: policyFor(`/aifs/runs/${RUN}/advisory.json`),
  advisoryAudio: policyFor(
    `/aifs/runs/${RUN}/advisory-audio/zh-Hant/overview.mp3`,
  ),
  environment: policyFor(`/aifs/runs/${RUN}/environment.json`),
  satelliteObservations: policyFor(`/aifs/runs/${RUN}/satellite-observations.json`),
  radarIndex: policyFor('/radar/latest.json'),
  radarFrame: policyFor('/radar/frames/hko-256/20261103083601_rad_256k.png'),
  guidanceIndex: policyFor('/guidance/latest.json'),
  guidanceTracks: policyFor('/guidance/models/gfs/20261103T000000Z/tracks.json'),
  guidanceEnsemble: policyFor(
    '/guidance/models/gfs/20261103T000000Z/ensemble-tracks.json',
  ),
  models: policyFor('/models.json'),
  aigfsPointer: policyFor('/aigfs/latest.json'),
  aigfsFrame: policyFor(`/aigfs/runs/${RUN}/frames/036h-10u.bin`),
  aigfsManifest: policyFor(`/aigfs/runs/${RUN}/manifest.json`),
  aigfsTracks: policyFor(`/aigfs/runs/${RUN}/tracks.json`),
  aigfsRidges: policyFor(`/aigfs/runs/${RUN}/ridges.json`),
  aigfsTroughs: policyFor(`/aigfs/runs/${RUN}/troughs.json`),
  aigfsContours: policyFor(`/aigfs/runs/${RUN}/contours.json`),
  aigfsContourFile: policyFor(`/aigfs/runs/${RUN}/contours/036h-msl.json`),
  aigfsSteering: policyFor(`/aigfs/runs/${RUN}/steering.json`),
  aigfsSteeringFile: policyFor(`/aigfs/runs/${RUN}/steering/036h.bin`),
  aigfsFlow: policyFor(`/aigfs/runs/${RUN}/flow.json`),
  aigfsFlowFile: policyFor(`/aigfs/runs/${RUN}/flow/850/036h.bin`),
  aigfsEnsemble: policyFor(`/aigfs/runs/${RUN}/ensemble-tracks.json`),
}

const immutable = 'public, max-age=31536000, immutable'

describe('the forecast host rules the app relies on', () => {
  it('serves a frame as immutable, which is the whole reason the file exists', () => {
    // A frame's bytes are a function of the run, the step and the field. Nothing rewrites
    // one in place, so the only cost of this promise is disk, and the saving is the whole
    // 50MB a field costs across a run.
    expect(cacheControlFor.frame).toBe(immutable)
  })

  it('serves the documents inside a published run as immutable too', () => {
    // These are written once, when the run is published, and nothing later rewrites them
    // under the same run URL. The manifest is deliberately excluded: ensemble backfill can
    // rewrite it after publication.
    expect(cacheControlFor.ridges).toBe(immutable)
    expect(cacheControlFor.troughs).toBe(immutable)
    expect(cacheControlFor.contours).toBe(immutable)
    expect(cacheControlFor.contourFile).toBe(immutable)
    expect(cacheControlFor.steering).toBe(immutable)
    expect(cacheControlFor.steeringFile).toBe(immutable)
    expect(cacheControlFor.flow).toBe(immutable)
    expect(cacheControlFor.flowFile).toBe(immutable)
    expect(cacheControlFor.ensemble).toBe(immutable)
  })

  it('revalidates narration, which can be regenerated in place', () => {
    // A section keeps its filename when its text changes, so an immutable promise would
    // keep the previous take in the reader's browser after the pipeline had replaced it.
    expect(cacheControlFor.advisoryAudio).toBe('no-cache')
  })

  it('revalidates the manifest, which ensemble backfill can rewrite', () => {
    expect(cacheControlFor.manifest).toBe('no-cache')
  })

  it('never caches the pointer, whose answer changes every cycle', () => {
    // This is the one URL whose contents move: it names whichever run is current. Cached
    // for a year, the app would keep showing the forecast that was current when someone
    // first visited.
    expect(cacheControlFor.pointer).toBe('no-cache')
  })

  it('revalidates the radar index and caches timestamped frames forever', () => {
    expect(cacheControlFor.radarIndex).toBe('no-cache')
    expect(cacheControlFor.radarFrame).toBe(immutable)
  })

  it('revalidates the guidance index and caches run-specific tracks', () => {
    expect(cacheControlFor.guidanceIndex).toBe('no-cache')
    expect(cacheControlFor.guidanceTracks).toBe(immutable)
    expect(cacheControlFor.guidanceEnsemble).toBe(immutable)
  })

  it('revalidates model discovery and treats AIGFS frames like AIFS frames', () => {
    expect(cacheControlFor.models).toBe('no-cache')
    expect(cacheControlFor.aigfsPointer).toBe('no-cache')
    expect(cacheControlFor.aigfsManifest).toBe('no-cache')
    expect(cacheControlFor.aigfsTracks).toBe('no-cache')
    expect(cacheControlFor.aigfsFrame).toBe(immutable)
    expect(cacheControlFor.aigfsRidges).toBe(immutable)
    expect(cacheControlFor.aigfsTroughs).toBe(immutable)
    expect(cacheControlFor.aigfsContours).toBe(immutable)
    expect(cacheControlFor.aigfsContourFile).toBe(immutable)
    expect(cacheControlFor.aigfsSteering).toBe(immutable)
    expect(cacheControlFor.aigfsSteeringFile).toBe(immutable)
    expect(cacheControlFor.aigfsFlow).toBe(immutable)
    expect(cacheControlFor.aigfsFlowFile).toBe(immutable)
    expect(cacheControlFor.aigfsEnsemble).toBe(immutable)
  })

  it('does not serve any late-written document as immutable', () => {
    // These can appear at their URL after the run has been published: the packet by a
    // separate command, the tracks by a rebuild once the BUFR cyclone tracks disseminate.
    // Immutable here is not merely wasteful: it is an advisory nobody is ever shown and a
    // storm list that stays empty, for as long as the cache entry lives.
    expect(cacheControlFor.packet).toBe('no-cache')
    expect(cacheControlFor.advisory).toBe('no-cache')
    expect(cacheControlFor.tracks).toBe('no-cache')
    expect(cacheControlFor.manifest).toBe('no-cache')
  })
})

describe('what happens to a path no rule mentions', () => {
  it('revalidates the document that points at the bundles', () => {
    // A stale index.html is an app that has stopped updating, which is worse than a slow
    // one, so it is never cached even though nothing else prevents it.
    expect(fallbackPolicyFor('/index.html')).toBe('no-cache')
    expect(fallbackPolicyFor('/')).toBe('no-cache')
  })

  it('caches content-named build output for a year', () => {
    // Vite hashes asset names, so the bytes cannot change under the path.
    expect(fallbackPolicyFor('/assets/index-jrxnAJ36.js')).toBe(
      'public, max-age=31536000, immutable',
    )
  })

  it('assumes anything else is mutable', () => {
    // A rule covering a run's frames but not some document written beside them is how a
    // advisory ends up invisible. The safe default is to revalidate.
    expect(fallbackPolicyFor('/aifs/runs/x/something-new.json')).toBe('no-cache')
  })
})

describe('the rule list', () => {
  it('covers every document the app asks the forecast host for', () => {
    // The app fetches the pointer, the manifest, the tracks document and the ridges
    // document, plus the advisory packet and a frame per field per position.
    // A URL with no rule falls back to the host's default, which is usually to revalidate.
    const fetched = [
      '/aifs/latest.json',
      `/aifs/runs/${RUN}/manifest.json`,
      `/aifs/runs/${RUN}/tracks.json`,
      `/aifs/runs/${RUN}/ridges.json`,
      `/aifs/runs/${RUN}/troughs.json`,
      `/aifs/runs/${RUN}/contours.json`,
      `/aifs/runs/${RUN}/contours/000h-gh500.json`,
      `/aifs/runs/${RUN}/steering.json`,
      `/aifs/runs/${RUN}/steering/000h.bin`,
      `/aifs/runs/${RUN}/flow.json`,
      `/aifs/runs/${RUN}/flow/200/000h.bin`,
      `/aifs/runs/${RUN}/ensemble-tracks.json`,
      `/aifs/runs/${RUN}/packet.json`,
      `/aifs/runs/${RUN}/environment.json`,
      `/aifs/runs/${RUN}/satellite-observations.json`,
      `/aifs/runs/${RUN}/frames/000h-10u.bin`,
      `/aifs/runs/${RUN}/frames/144h-cp6h.bin`,
      '/radar/latest.json',
      '/radar/frames/hko-256/20261103083601_rad_256k.png',
      '/guidance/latest.json',
      '/guidance/models/gfs/20261103T000000Z/tracks.json',
      '/guidance/models/gfs/20261103T000000Z/ensemble-tracks.json',
      '/models.json',
      '/aigfs/latest.json',
      `/aigfs/runs/${RUN}/manifest.json`,
      `/aigfs/runs/${RUN}/tracks.json`,
      `/aigfs/runs/${RUN}/frames/000h-10u.bin`,
      `/aigfs/runs/${RUN}/ridges.json`,
      `/aigfs/runs/${RUN}/troughs.json`,
      `/aigfs/runs/${RUN}/contours.json`,
      `/aigfs/runs/${RUN}/contours/000h-msl.json`,
      `/aigfs/runs/${RUN}/steering.json`,
      `/aigfs/runs/${RUN}/steering/000h.bin`,
      `/aigfs/runs/${RUN}/flow.json`,
      `/aigfs/runs/${RUN}/flow/850/000h.bin`,
      `/aigfs/runs/${RUN}/ensemble-tracks.json`,
    ]
    const uncovered = fetched.filter((path) => policyFor(path) === undefined)
    expect(uncovered).toEqual([])
  })

  it('has a rule for every pattern it declares, with a cache directive on it', () => {
    const withoutDirective = dataRules.filter(
      (rule) => rule.directives['cache-control'] === undefined,
    )
    expect(withoutDirective.map((rule) => rule.pattern)).toEqual([])
  })

  it('covers every run, not the one run that happened to be published', () => {
    // The rules are patterns rather than paths for this reason: a deployment that only
    // cached the run someone tested with would look correct until the next cycle.
    for (const run of ['20260928T180000Z', '20270101T000000Z']) {
      expect(policyFor(`/aifs/runs/${run}/frames/012h-tcc.bin`)).toBe(immutable)
      expect(policyFor(`/aifs/runs/${run}/packet.json`)).toBe('no-cache')
      expect(policyFor(`/aifs/runs/${run}/environment.json`)).toBe('no-cache')
      expect(policyFor(`/aifs/runs/${run}/satellite-observations.json`)).toBe('no-cache')
    }
  })

  it('declares nothing for the forecast on the application host', () => {
    // The two hosts are separate and their files are separate, and the reason is that a
    // merged one would be a policy neither host could apply. A `/aifs` rule left in
    // `public/_headers` is a rule Cloudflare Pages reads and has nothing to match, which is
    // a configuration that reads as correct and does nothing.
    const patterns = siteRules.map((rule) => rule.pattern)
    expect(patterns.filter((pattern) => pattern.includes('aifs'))).toEqual([])
  })
})

describe('the application host policy, which Pages applies', () => {
  it('never caches the document that points at the bundles', () => {
    for (const path of ['/', '/index.html']) {
      expect(matchPolicy(siteRules, path)).toBe('no-cache')
    }
  })

  it('caches the hashed bundles for a year', () => {
    // Vite names build output `name-<hash>.<ext>`, so the bytes cannot change under the name.
    expect(matchPolicy(siteRules, '/assets/index-jrxnAJ36.js')).toBe(immutable)
  })

  it('revalidates cities.geojson, which is fetched at runtime and is not fingerprinted', () => {
    // A stale city list is a label in the wrong place. It is also the one non-bundled file
    // the app fetches, so it is the one that a rule naming everything else would miss.
    expect(matchPolicy(siteRules, '/cities.geojson')).toBe('no-cache')
  })

  it('has a cache directive on every rule it declares', () => {
    const withoutDirective = siteRules.filter((rule) => rule.directives['cache-control'] === undefined)
    expect(withoutDirective.map((rule) => rule.pattern)).toEqual([])
  })
})

describe('the local nginx fallback that mirrors the forecast policy', () => {
  const RUN = '20261001T180000Z'
  const paths = [
    ['/aifs/latest.json', 'no-cache'],
    [`/aifs/runs/${RUN}/packet.json`, 'no-cache'],
    [`/aifs/runs/${RUN}/advisory.json`, 'no-cache'],
    [`/aifs/runs/${RUN}/environment.json`, 'no-cache'],
    [`/aifs/runs/${RUN}/satellite-observations.json`, 'no-cache'],
    [`/aifs/runs/${RUN}/tracks.json`, 'no-cache'],
    [`/aifs/runs/${RUN}/manifest.json`, 'no-cache'],
    [`/aifs/runs/${RUN}/frames/006h-10u.bin`, NGINX_IMMUTABLE],
    [`/aifs/runs/${RUN}/frames/000h-tp6h.bin`, NGINX_IMMUTABLE],
    [`/aifs/runs/${RUN}/ridges.json`, NGINX_IMMUTABLE],
    [`/aifs/runs/${RUN}/troughs.json`, NGINX_IMMUTABLE],
    [`/aifs/runs/${RUN}/steering.json`, NGINX_IMMUTABLE],
    [`/aifs/runs/${RUN}/steering/006h.bin`, NGINX_IMMUTABLE],
    [`/aifs/runs/${RUN}/flow.json`, NGINX_IMMUTABLE],
    [`/aifs/runs/${RUN}/flow/200/006h.bin`, NGINX_IMMUTABLE],
    [`/aifs/runs/${RUN}/ensemble-tracks.json`, NGINX_IMMUTABLE],
    ['/radar/latest.json', 'no-cache'],
    ['/radar/frames/hko-256/20261103083601_rad_256k.png', NGINX_IMMUTABLE],
    ['/guidance/latest.json', 'no-cache'],
    ['/guidance/models/gfs/20261103T000000Z/tracks.json', NGINX_IMMUTABLE],
    ['/guidance/models/gfs/20261103T000000Z/ensemble-tracks.json', NGINX_IMMUTABLE],
  ] as const

  it('agrees with the policy declared for the data host', () => {
    // Two files describing one policy is two chances to be wrong. nginx does not read
    // `deploy/data-headers.txt`, so if these disagree the site is served with whichever one
    // nginx has.
    for (const [path, expected] of paths) {
      expect({ path, nginx: nginxPolicyFor(path), declared: expected })
        .toEqual({ path, nginx: expected, declared: expected })
    }
  })

  it('revalidates anything it does not recognise', () => {
    // A document written by some later command that nobody added to either list. The safe
    // answer is to revalidate it, not to cache it for a year.
    for (const path of [
      '/aifs/runs/x/something-new.json',
      '/aifs/other.json',
      '/aifs/',
      '/',
    ]) {
      expect(nginxPolicyFor(path)).toBe('no-cache')
    }
  })

  it('declares the data policy once, because nginx 1.28 drops headers set in nested locations', () => {
    // A header set inside a nested `location` replaces the parent's rather than adding to
    // it, so a second add_header for the same header inside the data location would
    // silently un-send the first.
    const data = nginxLocation('location /aifs/ {')
    expect(data.split('add_header Cache-Control').length - 1).toBe(1)
    expect(data).toContain('add_header Cache-Control $windscope_cache;')
    const radar = nginxLocation('location /radar/ {')
    expect(radar.split('add_header Cache-Control').length - 1).toBe(1)
    expect(radar).toContain('add_header Cache-Control $windscope_cache;')
    const guidance = nginxLocation('location /guidance/ {')
    expect(guidance.split('add_header Cache-Control').length - 1).toBe(1)
    expect(guidance).toContain('add_header Cache-Control $windscope_cache;')
    expect(NGINX_SOURCE).toContain('map $uri $windscope_cache')
  })

  it('serves the data from the hostname the app is configured to read', () => {
    // A hostname that does not match what the app is told to fetch is a total outage with
    // nothing in the nginx log to explain it, because nginx does not know the app exists.
    expect(NGINX_SOURCE).toContain('server_name winddata.littleai.space;')
    // The retired tunnel hostname must not silently serve the local preview tree.
    expect(NGINX_SOURCE).toMatch(/server_name windscope-data\.littleai\.space;\s*\n\s*return 410;/)
  })
})

describe('cross-origin, which the forecast host cannot work without', () => {
  const data = nginxLocation('location /aifs/ {')
  const dataGetPath = withoutPreflight(data)

  it('allows every origin on the data path a GET actually uses', () => {
    // Without this the app loads and shows a spinner forever, and the failure is reported as
    // an opaque network error rather than as the CORS problem it is. Checked against the GET
    // path with the preflight removed, so that deleting this line and leaving the preflight
    // alone cannot pass.
    expect(dataGetPath).toContain('add_header Access-Control-Allow-Origin "*" always;')
  })

  it('allows every origin on the preflight as well', () => {
    // A preflight answered without this is rejected by the browser before the real request is
    // made, which looks like the request simply never being sent.
    const preflight = data.slice(data.indexOf('if ($request_method = OPTIONS)'))
    expect(preflight).toContain('add_header Access-Control-Allow-Origin "*" always;')
  })

  it('answers a preflight in the same location as the data', () => {
    // `add_header` inside an `if` is one of nginx's well-known traps, so the preflight is
    // answered from here with its own headers rather than relying on inheritance.
    expect(data).toContain('if ($request_method = OPTIONS)')
    const preflight = data.slice(data.indexOf('if ($request_method = OPTIONS)'))
    expect(preflight).toContain('Access-Control-Allow-Methods "GET, HEAD, OPTIONS"')
    expect(preflight).toContain('return 204;')
  })

  it('exposes the headers a range request would need', () => {
    // The app reads no header off a data response today, so this is not load-bearing yet.
    // It is listed because the omission surfaces only once something requests part of a
    // frame, which is exactly the kind of change that gets made without a test.
    expect(data).toContain('Access-Control-Expose-Headers')
    expect(data).toContain('Content-Range')
  })

  it('sends CORS with `always`, so an error response carries it too', () => {
    // Without `always` the headers are omitted from anything that is not a 2xx, which
    // turns a missing frame into an unhelpful CORS error about the error.
    const corsHeaders = NGINX_SOURCE.match(/add_header Access-Control-[^\n]*/g) ?? []
    expect(corsHeaders.length).toBeGreaterThan(0)
    for (const header of corsHeaders) expect(header).toMatch(/ always;$/)
  })

  it('leaves the application host with nothing to declare', () => {
    // The app serves its own assets same-origin, so Pages needs no CORS. This is the one part
    // of the deployment with none in it, and a rule added there would be inert on the host
    // that serves the application.
    const corsDirectives = siteRules.flatMap((rule) =>
      Object.keys(rule.directives).filter((name) => name.startsWith('access-control')),
    )
    expect(corsDirectives).toEqual([])
  })
})