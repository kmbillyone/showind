import { describe, expect, it } from 'vitest'

import { FIELD_GROUPS } from './fieldGroups'
import { layerArticle } from '../content/layers'
import { STEERING_TINT, fieldPalette, fieldPalettes, steeringPalette } from './windHeatmap'

/**
 * The steering composites have to hold together in three places at once, and each of them
 * fails silently rather than loudly.
 *
 * The palette's `field` is the manifest field the ribbon samples, so a wrong value draws a
 * real field under the wrong label and nothing complains. Its `key` is what the picker,
 * the advisory and the layer article address it by, so those three can end up naming
 * different layers. And the group decides where a reader finds it.
 */
const KEYS = ['steer_lo', 'steer_mid', 'steer_deep'] as const

describe('the steering composite layers', () => {
  it('shades the speed of its own band rather than a height field', () => {
    // The layer draws streamlines of the wind, so the shading behind them is that wind's speed.
    // It used to sample gh700/gh500/gh300, which put a height map under lines integrated along the
    // wind: two quantities in one picture with nothing saying so.
    for (const key of KEYS) {
      expect(steeringPalette(key).source).toBe('steering')
      expect(steeringPalette(key).field).toBeNull()
      expect(steeringPalette(key).units).toBe('km/h')
    }
  })

  it('labels itself rather than the height underneath it', () => {
    // If these matched, the article and the i18n entry would both be found by the wrong key
    // and the layer would open as "500 hPa height" whatever the reader clicked on.
    for (const key of KEYS) {
      expect(fieldPalette(key).key).toBe(key)
      expect(fieldPalette(key).labelKey).toBe(`field.${key}`)
    }
  })

  it('is in the wind group only by mistake of the height test, never in it', () => {
    const heights = FIELD_GROUPS.find((group) => group.key === 'height')
    const listed = heights?.members(fieldPalettes()).map((palette) => palette.key) ?? []
    for (const key of KEYS) expect(listed).not.toContain(key)
  })

  it('appears in its own group, shallowest band first', () => {
    const steering = FIELD_GROUPS.find((group) => group.key === 'steering')
    expect(steering).toBeDefined()
    const listed = steering!.members(fieldPalettes()).map((palette) => palette.key)
    expect(listed.sort()).toEqual([...KEYS].sort())
    // Ordered by the group's own rank, which is what the picker renders.
    const ranked = [...listed].sort(
      (a, b) =>
        (steering!.rank?.(fieldPalette(a)) ?? 9) -
        (steering!.rank?.(fieldPalette(b)) ?? 9),
    )
    expect(ranked).toEqual([...KEYS])
  })

  it('sits above the plain heights in the picker', () => {
    const order = FIELD_GROUPS.map((group) => group.key)
    expect(order.indexOf('steering')).toBeLessThan(order.indexOf('height'))
  })

  it('shares the published height thresholds, so two bands can be compared', () => {
    // Giving each band its own threshold would make the ribbons incomparable: the deep
    // band would look more structured for having been scaled to itself.
    const mid = fieldPalette('steer_mid')
    for (const key of KEYS) {
      const palette = fieldPalette(key)
      expect(palette.maskBelow).toBe(mid.maskBelow)
      expect(palette.maskBand).toBe(mid.maskBand)
      expect(palette.ticks).toEqual(mid.ticks)
    }
  })

  it('does not move the default layer off the wind', () => {
    // The default is the wind palette and nothing else may take it. `field === null` is what
    // marks the wind palette, and it is also what the group's wind filter keys off.
    expect(fieldPalette('wind').field).toBeNull()
    expect(fieldPalette('wind').key).toBe('wind')
  })

  it('draws its lines in a colour distinct from the ridge axis', () => {
    expect(STEERING_TINT).not.toEqual([255, 214, 140])
  })
})

/**
 * The caption that explains the dashes.
 *
 * The lines carry two encodings that nothing about their appearance reveals: a dash density
 * that means speed and a travelling dash that means direction. A reader who has not been told
 * is looking at a pattern, and would reasonably take the moving dashes for a rendering fault --
 * which is roughly what they look like before they are explained.
 */
describe('what the steering layers say about their own lines', () => {
  it('tells the reader which way to read the dashes', () => {
    for (const key of ['steer_lo', 'steer_mid', 'steer_deep']) {
      expect(layerArticle(key, 'en')?.lookFor).toMatch(/dashes travel along each line/)
      expect(layerArticle(key, 'zh-Hant')?.lookFor).toMatch(/虛線/)
    }
  })

  it('admits the bands are fixed and the movement exaggerated', () => {
    // Without both of these the caption promises more precision than the layer has: a reader
    // told "packed closer means faster" would look for a gradient that is not there, and one
    // told nothing about the rate would take a minute-long crossing for the wind's real pace.
    const note = layerArticle('steer_mid', 'en')?.lookFor ?? ''
    expect(note).toMatch(/four fixed bands rather than a continuous scale/)
    expect(note).toMatch(/exaggerated well beyond real time/)
  })

  it('keeps the original guidance, rather than replacing it', () => {
    // Each band has its own wording -- the deep band says it is the same reading as the low one,
    // over more depths -- so this does not pin a phrase. What matters is that the note is added
    // to guidance that is still there, not swapped for it.
    for (const key of ['steer_lo', 'steer_mid', 'steer_deep']) {
      const lookFor = layerArticle(key, 'en')?.lookFor ?? ''
      expect(lookFor.length).toBeGreaterThan('dashes travel along each line'.length)
      expect(lookFor).toMatch(/band mean/)
    }
    expect(layerArticle('steer_mid', 'en')?.what).toBeDefined()
    expect(layerArticle('steer_mid', 'en')?.caveat).toBeDefined()
  })

  it('leaves layers with no lines of their own alone', () => {
    expect(layerArticle('wind', 'en')?.lookFor ?? '').not.toMatch(/dashes/)
    expect(layerArticle('sst', 'en')?.lookFor ?? '').not.toMatch(/dashes/)
  })

  it('does not mutate the stored article', () => {
    // The note is built by copying. Appending in place would add a second copy every time the
    // article was asked for, and the layer panel would grow a sentence on each render.
    const first = layerArticle('steer_lo', 'en')?.lookFor ?? ''
    const second = layerArticle('steer_lo', 'en')?.lookFor ?? ''
    expect(second).toBe(first)
  })
})
