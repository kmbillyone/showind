import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Why this test exists at all.
 *
 * Tailwind was added for the newer panels only, and Preflight is left out of it
 * precisely so it cannot restyle existing markup. But without a prefix, a utility
 * class in new markup and a hand-written class of the same name are the same selector,
 * and which one wins is decided by stylesheet order rather than by either file saying
 * anything about it. That is the failure this catches, before it reaches a screen.
 *
 * A prefix would have prevented it, and would have cost more: `prefix()` only applies
 * to utilities, so using it means the shorthand import, which is the one that brings
 * Preflight back.
 */
const stylesheet = readFileSync('src/styles.css', 'utf8')

/** Every class name the hand-written stylesheet defines. */
const handWritten = new Set(
  [...stylesheet.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((match) => match[1]),
)

/**
 * Classes the new markup uses, and the hand-written ones it deliberately keeps.
 *
 * `glass-card` is the map's own glass treatment, reused rather than reimplemented,
 * because two blur treatments side by side do not match. The advisory's `brief-metric`
 * chip is kept for the same reason: it is the existing control, unchanged.
 *
 * Only the inside of a className is read. Scanning the whole file would pick up words
 * from import paths and from prose in the comments, and then a rename in a sentence
 * would fail this test.
 */
const KEPT_BY_HAND = new Set([
  'glass-card',
  'advisory-text',
  'advisory-source',
  'advisory-note',
  'advisory-disclaimer',
  'icon-button',
    // The cyclone panel's own chrome. Hand-written rather than utilities because these
    // are stateful -- chevron, two step buttons, picker rows -- and expressing hover,
    // disabled and selected for each in utilities means the same three rules three times,
    // in three files, none of them next to the others.
    'cyclone-header',
    // The scrolling area under that header on a phone. In the allow-list for the same
    // reason as the header: it exists so the header can be told to hold still while the
    // prose moves, which is a layout relationship rather than a utility.
    'cyclone-scroll',
    'cyclone-category',
    'cyclone-category-code',
    'is-only',
    'cyclone-title-row',
    'cyclone-audio-slot',
    'cyclone-name',
    'cyclone-chevron',
    'cyclone-close',
    'cyclone-header-actions',
    'cyclone-minimize',
    'is-minimized',
    'cyclone-selector',
    'cyclone-recenter',
    'map-callout',
    'map-callout-card',
    'map-callout-dot',
    'map-callout-leader',
    'map-callout-reading',
    'map-callout-layer',
    'map-callout-value',
    'map-callout-unit',
    'map-callout-coords',
    'cyclone-issued',
    'cyclone-meta',
    'cyclone-meta-desktop',
    'cyclone-meta-mobile',
    'cyclone-disclaimer-backdrop',
    'cyclone-disclaimer-dialog',
    'cyclone-disclaimer-close',
    'cyclone-disclaimer-body',
    'cyclone-steps',
    // The foot of the panel: the step controls, and on a phone the hour they step from.
    // Hand-written because it is the fixed edge of the scroller above it, and because the
    // clock is hidden on a desktop and shown on a phone -- a media query, not a utility.
    'cyclone-foot',
    'cyclone-foot-time',
    // The panel's loading state. Hand-written for the same reason as the rest of its
    // chrome: an SVG spinner and its reduced-motion rule do not come as utilities, and a
    // one-off utility pile here would split the panel's own styles across two systems.
    'cyclone-loading',
    'cyclone-loading-spinner',
      // A qualification of the open layer rather than chrome, but hand-written for the same
      // reason: it has a state (`role="status"`, amber rather than panel grey) that reads
      // wrong expressed as utilities, and it belongs to this panel the way the step buttons
      // do.
    'cyclone-step-button',
    'storm-picker',
    'storm-picker-list',
    'storm-picker-group',
    'storm-picker-region',
    'storm-picker-item',
])

const CLASS_TOKEN = /[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:\/\d+(?:\.\d+)?)?(?:\/\[[^\]]+\])?/g

const classesUsed = (): Set<string> => {
  const found = new Set<string>()
  for (const file of [
    'src/components/CyclonePanel.tsx',
    'src/components/tour/GuideFrame.tsx',
    'src/components/tour/TourGuide.tsx',
    'src/components/tour/TourPanel.tsx',
    'src/components/tour/TourCallouts.tsx',
    'src/components/tour/TourExitDialog.tsx',
  ]) {
    const source = readFileSync(file, 'utf8')
    // Every quoted string that appears inside a className attribute or expression.
    for (const match of source.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
      for (const token of `${match[1] ?? ''} ${match[2] ?? ''}`.match(CLASS_TOKEN) ?? []) {
        if (!KEPT_BY_HAND.has(token)) found.add(token)
      }
    }
  }
  return found
}

describe('Tailwind alongside the hand-written CSS', () => {
  it('finds the hand-written stylesheet to compare against', () => {
    expect(handWritten.size).toBeGreaterThan(100)
  })

  it('has no class name in common with the hand-written stylesheet', () => {
    const collisions = [...classesUsed()].filter((name) => handWritten.has(name)).sort()
    expect(collisions).toEqual([])
  })

  it('keeps Preflight out, so nothing global is reset', () => {
    // The import that carries utilities has to stay the piece import. Pulling in the
    // shorthand `tailwindcss` instead brings back a `*,:after,:before` reset that
    // applies to every element in the app.
    const tailwind = readFileSync('src/tailwind.css', 'utf8')
    expect(tailwind).toContain('tailwindcss/utilities.css')
    // Checked as imports, not as words: the file explains in a comment why Preflight
    // is left out, so searching for the word would fail on the explanation.
    expect(tailwind.includes('@import "tailwindcss";')).toBe(false)
    expect(tailwind.includes('tailwindcss/preflight.css')).toBe(false)
  })

  it('maps the own tokens of the app, so the new panels follow the theme', () => {
    const tailwind = readFileSync('src/tailwind.css', 'utf8')
    for (const token of ['--color-ink', '--color-line', '--color-surface']) {
      expect(tailwind).toContain(token)
    }
  })
})
