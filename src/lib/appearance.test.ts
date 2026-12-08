import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  detectFocusMap,
  detectSeaVeil,
  saveFocusMap,
  saveSeaVeil,
  SEA_VEIL_DEFAULT,
  SEA_VEIL_MAX,
  SEA_VEIL_MIN,
} from './appearance'

// The module guards on `typeof window === 'undefined'` and reads only
// location.search and localStorage, so a stub of those two is enough and is
// preferable to pulling in a DOM for the sake of them: it also makes the test
// independent of how a real storage happens to behave.
const store = new Map<string, string>()

const setUrl = (search: string) => {
  ;(globalThis as { window?: unknown }).window = {
    location: { search },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  }
}

describe('focus mode', () => {
  beforeEach(() => {
    store.clear()
    setUrl('')
  })

  afterEach(() => {
    delete (globalThis as { window?: unknown }).window
  })

  it('is off unless asked for', () => {
    expect(detectFocusMap()).toBe(false)
  })

  it('is on when the URL says so', () => {
    setUrl('?chrome=on')
    expect(detectFocusMap()).toBe(true)
  })

  it('is off when the URL says off, whatever is stored', () => {
    // The URL names a particular view, so it has to win in both directions.
    // Honouring only one would make a shared link depend on who opened it first.
    setUrl('?chrome=off')
    expect(detectFocusMap()).toBe(false)
  })

  it('reads the stored choice when there is no URL override', () => {
    store.set('knowind.chrome', 'on')
    expect(detectFocusMap()).toBe(true)
    store.set('knowind.chrome', 'off')
    expect(detectFocusMap()).toBe(false)
  })

  it('ignores a URL value it does not recognise and falls through to storage', () => {
    // ?chrome=maybe is not a setting, so it should be ignored rather than read as
    // on, which is what a truthy check would do. Falling through means the stored
    // choice still applies.
    store.set('knowind.chrome', 'on')
    setUrl('?chrome=maybe')
    expect(detectFocusMap()).toBe(true)
    store.set('knowind.chrome', 'off')
    expect(detectFocusMap()).toBe(false)
  })

  it('treats a stored value it does not recognise as panels showing', () => {
    // A stale or hand-edited value leaves the panels up rather than hiding them,
    // which is the safe direction: losing the advisory is worse than showing it.
    store.set('knowind.chrome', 'yes')
    expect(detectFocusMap()).toBe(false)
    store.set('knowind.chrome', 'true')
    expect(detectFocusMap()).toBe(false)
  })

  it('round-trips through save', () => {
    saveFocusMap(true)
    expect(store.get('knowind.chrome')).toBe('on')
    expect(detectFocusMap()).toBe(true)
    saveFocusMap(false)
    expect(store.get('knowind.chrome')).toBe('off')
    expect(detectFocusMap()).toBe(false)
  })

  it('survives a blocked storage API', () => {
    // A denied storage API costs persistence, not the switch itself.
    setUrl('')
    ;(globalThis as { window?: unknown }).window = {
      location: { search: '' },
      localStorage: {
        getItem: () => null,
        setItem: () => {
          throw new Error('denied')
        },
        removeItem: () => {},
      },
    }
    expect(() => saveFocusMap(true)).not.toThrow()
    expect(detectFocusMap()).toBe(false)
  })

  it('falls back to off with no window at all', () => {
    // Server-side or a prerender: there is nothing to read and nothing to hide.
    delete (globalThis as { window?: unknown }).window
    expect(detectFocusMap()).toBe(false)
    expect(() => saveFocusMap(true)).not.toThrow()
  })
})

describe('sea veil', () => {
  beforeEach(() => {
    store.clear()
    setUrl('')
  })
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window
  })

  it('defaults to a light touch, not to no veil and not to half the sea', () => {
    expect(detectSeaVeil()).toBe(SEA_VEIL_DEFAULT)
    expect(SEA_VEIL_DEFAULT).toBeGreaterThan(SEA_VEIL_MIN)
    expect(SEA_VEIL_DEFAULT).toBeLessThan(SEA_VEIL_MAX)
  })

  it('round-trips through storage', () => {
    saveSeaVeil(0.35)
    expect(detectSeaVeil()).toBeCloseTo(0.35, 6)
  })

  it('lets the URL win over the stored value, as the basemap and scale do', () => {
    saveSeaVeil(0.35)
    setUrl('?seaveil=0.1')
    expect(detectSeaVeil()).toBeCloseTo(0.1, 6)
  })

  it('clamps rather than discarding an out-of-range value', () => {
    // 0.9 and "0.9" are the same request, and only one of them is a number. Discarding
    // the first would silently apply the default instead of what was asked for.
    // The preference runs 0 to 1; the basemap's own ceiling is applied later, when the
    // two are multiplied together. So 0.9 is a legal request and is not touched.
    setUrl('?seaveil=0.9')
    expect(detectSeaVeil()).toBeCloseTo(0.9, 6)
    setUrl('?seaveil=1.5')
    expect(detectSeaVeil()).toBeCloseTo(SEA_VEIL_MAX, 6)
    setUrl('?seaveil=-1')
    expect(detectSeaVeil()).toBeCloseTo(SEA_VEIL_MIN, 6)
    // The same on the way out: a slider cannot produce 5, but a hand-edited stored
    // value can, and it should not come back as something impossible. The URL has to
    // come off first, because it outranks the stored value by design.
    setUrl('')
    saveSeaVeil(5)
    expect(detectSeaVeil()).toBeCloseTo(SEA_VEIL_MAX, 6)
    saveSeaVeil(-2)
    expect(detectSeaVeil()).toBeCloseTo(SEA_VEIL_MIN, 6)
  })

  it('falls back for a value that is not a number, rather than reading it as zero', () => {
    // Zero means "no veil", which is a request. A typo must not be honoured as one.
    setUrl('?seaveil=purple')
    expect(detectSeaVeil()).toBe(SEA_VEIL_DEFAULT)
  })

  it('survives storage being denied', () => {
    ;(globalThis as { window?: unknown }).window = {
      location: { search: '' },
      localStorage: {
        getItem: () => null,
        setItem: () => {
          throw new Error('denied')
        },
        removeItem: () => {},
      },
    }
    expect(() => saveSeaVeil(0.3)).not.toThrow()
    expect(detectSeaVeil()).toBe(SEA_VEIL_DEFAULT)
  })

  it('falls back with no window at all', () => {
    delete (globalThis as { window?: unknown }).window
    expect(detectSeaVeil()).toBe(SEA_VEIL_DEFAULT)
    expect(() => saveSeaVeil(0.3)).not.toThrow()
  })
})
