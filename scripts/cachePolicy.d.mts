// Types for the plain-JS cache policy module, so the tests that check it are type-checked
// like everything else. The runtime loads `cachePolicy.mjs`; this file describes it.

export interface CacheRule {
  pattern: string
  directives: Record<string, string>
}

/** Parse the `_headers` format: a path pattern, then indented `Name: value` lines. */
export function parseHeaders(source: string): CacheRule[]

/** The Cache-Control for one path, or undefined when no rule matches. */
export function policyFor(rules: CacheRule[], path: string): string | undefined

/** Read the rules from a built or public directory. */
export function rulesFrom(directory: string): CacheRule[]

/** What to send for a path no rule mentions. */
export function fallbackPolicyFor(path: string): string
