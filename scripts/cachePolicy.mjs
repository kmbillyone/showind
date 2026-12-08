// Cache policy for the built site and the forecast it reads.
//
// One source of truth per host. `public/_headers` is what Cloudflare Pages reads for the
// application; `deploy/data-headers.txt` is the forecast host's, which nginx implements as a
// `map`. Both are in the `_headers` format so this parser reads either, and so the data host
// could be fronted by Pages unchanged if that ever became simpler than nginx.
//
// Matching is by most specific pattern, which is what both hosts do: `/aifs/latest.json`
// is more specific than `/aifs/runs/*/frames/*`, so it wins where both match.

import { readFileSync } from 'node:fs'

/**
 * The `_headers` format: a path pattern on its own line, then indented `Name: value` lines.
 * Blank lines and `#` comments are ignored.
 *
 * @param {string} source
 * @returns {{ pattern: string, directives: Record<string, string> }[]}
 */
export const parseHeaders = (source) => {
  /** @type {{ pattern: string, directives: Record<string, string> }[]} */
  const rules = []
  /** @type {{ pattern: string, directives: Record<string, string> } | null} */
  let current = null
  for (const raw of source.split('\n')) {
    const line = raw.replace(/\r$/, '')
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      current = { pattern: line.trim(), directives: {} }
      rules.push(current)
      continue
    }
    if (!current) continue
    const match = line.trim().match(/^([A-Za-z-]+):\s*(.*)$/)
    if (match) current.directives[match[1].toLowerCase()] = match[2]
  }
  return rules
}

/** A `_headers` pattern to a regular expression: `*` stops at a path separator. */
const toRegExp = (pattern) =>
  new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`)

/**
 * The Cache-Control for one path, or undefined when no rule matches.
 *
 * @param {{ pattern: string, directives: Record<string, string> }[]} rules
 * @param {string} path
 * @returns {string | undefined}
 */
export const policyFor = (rules, path) => {
  const match = rules
    .filter((rule) => toRegExp(rule.pattern).test(path))
    .sort((a, b) => b.pattern.length - a.pattern.length)[0]
  return match?.directives['cache-control']
}

/** Read the rules from a built or public directory. */
export const rulesFrom = (directory) =>
  parseHeaders(readFileSync(`${directory}/_headers`, 'utf8'))

/** Read the rules from an explicit file, for the data host's policy. */
export const rulesFromFile = (path) => parseHeaders(readFileSync(path, 'utf8'))

/**
 * What to send for a path no rule mentions.
 *
 * Deliberately conservative. The site's own documents and bundles change on every deploy
 * and are named for their content, so a hashed asset could be cached for a year, but
 * `index.html` must not be: it is what points at the bundles, and a stale copy is an app
 * that has stopped updating. Anything else under the forecast directory is assumed mutable,
 * because a rule that covers a run's frames but not some document written beside them is
 * how an advisory ends up invisible.
 */
export const fallbackPolicyFor = (path) => {
  if (path.endsWith('.html') || path.endsWith('/')) return 'no-cache'
  // Vite names build output `name-<hash>.<ext>` with a base64url hash, so the bytes cannot
  // change under the name. Matched as the parent directory plus a hash segment rather than
  // on the extension, because the hash is alphanumeric and not a hex digest.
  if (/\/assets\/[^/]*-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/.test(path)) {
    return 'public, max-age=31536000, immutable'
  }
  return 'no-cache'
}
