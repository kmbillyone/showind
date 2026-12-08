import { describe, expect, it, vi } from 'vitest'

// import.meta.env is read once at module scope by basemaps.ts through a small
// helper, so each case sets the key before importing a fresh copy of the module.
const loadBasemaps = (key?: string) => {
  vi.resetModules()
  if (key === undefined) delete import.meta.env.MAPTILER_API_KEY
  else import.meta.env.MAPTILER_API_KEY = key
  return import('./basemaps')
}

const KEYLESS_IDS = ['liberty', 'positron', 'bright']
const KEYED_IDS = ['ocean-v4', 'ocean-v4-dark', 'dataviz-v4-light']

describe('with no MapTiler key', () => {
  it('offers the keyless basemaps', async () => {
    const { basemaps } = await loadBasemaps()
    const ids = basemaps().map((b) => b.id)
    for (const id of KEYLESS_IDS) expect(ids, `${id} should be offered`).toContain(id)
  })

  it('omits the ones that need a key, rather than offering them broken', async () => {
    // An option that appears and then fails to load is worse than one that is absent:
    // the reader has no way to tell the key is missing from the key being wrong.
    const { basemaps } = await loadBasemaps()
    const ids = basemaps().map((b) => b.id)
    for (const id of KEYED_IDS) expect(ids, `${id} needs a key`).not.toContain(id)
  })

  it('never returns an option with no style URL', async () => {
    const { basemaps } = await loadBasemaps()
    for (const option of basemaps()) {
      expect(option.styleUrl, `${option.id} has no style URL`).not.toBeNull()
    }
  })

  it('treats an empty or whitespace key as no key', async () => {
    for (const key of ['', '   ']) {
      const { basemaps } = await loadBasemaps(key)
      expect(basemaps().map((b) => b.id)).not.toContain('ocean-v4')
    }
  })

  it('falls back to the default for a keyed preference', async () => {
    // A stored value naming a provider without a key must not blank the map.
    const { resolveBasemap } = await loadBasemaps()
    expect(resolveBasemap('ocean-v4').id).toBe('liberty')
  })
})

describe('with a MapTiler key', () => {
  const KEY = 'test-key-abc123'

  it('offers the MapTiler basemaps as well', async () => {
    const { basemaps } = await loadBasemaps(KEY)
    const ids = basemaps().map((b) => b.id)
    for (const id of [...KEYLESS_IDS, ...KEYED_IDS]) expect(ids).toContain(id)
  })

  it('builds the style URL from MapTiler with the key in it', async () => {
    const { basemaps } = await loadBasemaps(KEY)
    const ocean = basemaps().find((b) => b.id === 'ocean-v4')
    expect(ocean?.styleUrl).toContain('api.maptiler.com/maps/ocean-v4/style.json')
    expect(ocean?.styleUrl).toContain(`key=${KEY}`)
  })

  it('uses the right style id for each option', async () => {
    // The option id and MapTiler's style name differ for the dark variants, and
    // pointing one at the other would silently load the wrong map.
    const { basemaps } = await loadBasemaps(KEY)
    const find = (id: string) => basemaps().find((b) => b.id === id)?.styleUrl ?? ''
    expect(find('ocean-v4')).toContain('/maps/ocean-v4/')
    expect(find('ocean-v4-dark')).toContain('/maps/ocean-v4-dark/')
    expect(find('dataviz-v4-light')).toContain('/maps/dataviz-v4-light/')
  })

  it('escapes a key containing URL characters', async () => {
    const { basemaps } = await loadBasemaps('a key&with=chars')
    const ocean = basemaps().find((b) => b.id === 'ocean-v4')
    expect(ocean?.styleUrl).toContain('key=a%20key%26with%3Dchars')
  })

  it('resolves a keyed preference to itself', async () => {
    const { resolveBasemap } = await loadBasemaps(KEY)
    expect(resolveBasemap('ocean-v4-dark').id).toBe('ocean-v4-dark')
  })
})

describe('choosing a basemap', () => {
  it('defaults to the ocean basemap', async () => {
    const { DEFAULT_BASEMAP, resolveBasemap } = await loadBasemaps('key')
    expect(DEFAULT_BASEMAP).toBe('ocean-v4')
    expect(resolveBasemap(null).id).toBe('ocean-v4')
  })

  it('falls back to the default for a preference that does not exist', async () => {
    const { resolveBasemap } = await loadBasemaps('key')
    expect(resolveBasemap('made-up').id).toBe('ocean-v4')
  })

  it('always returns something, so the map is never left without a style', async () => {
    const { resolveBasemap } = await loadBasemaps()
    for (const value of [null, undefined, '', 'made-up', 'ocean-v4']) {
      const option = resolveBasemap(value)
      expect(option).toBeDefined()
      expect(option.styleUrl).not.toBeNull()
    }
  })

  it('recognises only basemaps it can actually load', async () => {
    const { isBasemap } = await loadBasemaps()
    expect(isBasemap('liberty')).toBe(true)
    expect(isBasemap('ocean-v4')).toBe(false)
    expect(isBasemap('made-up')).toBe(false)
  })
})

describe('per-style layer hints', () => {
  it('gives the keyless styles the water and coastline they share', async () => {
    // All three OpenFreeMap styles come off the same source and name their sea the
    // same way, which is why they can be described once.
    const { basemaps } = await loadBasemaps()
    for (const id of KEYLESS_IDS) {
      const option = basemaps().find((b) => b.id === id)
      expect(option?.coastline, `${id} coastline`).toEqual({
        source: 'openmaptiles',
        sourceLayer: 'water',
      })
      expect(option?.waterLayerId, `${id} water layer`).toBe('water')
    }
  })

  it('gives the MapTiler styles the source their water actually lives in', async () => {
    // Read off the served styles rather than guessed: MapTiler names the source
    // maptiler_planet_v4 and the layer 'Water', neither of which matches OpenFreeMap.
    // A wrong id is not an error, it is a layer that silently never draws, so the
    // values are pinned here where a future edit will fail loudly.
    const { basemaps } = await loadBasemaps('k')
    for (const id of KEYED_IDS) {
      const option = basemaps().find((b) => b.id === id)
      expect(option?.coastline, `${id} coastline`).toEqual({
        source: 'maptiler_planet_v4',
        sourceLayer: 'water',
      })
    }
  })

  it('leaves the sea shading of the ocean styles alone', async () => {
    // On the ocean styles the sea colour is the data: the bathymetry is the reason
    // to pick them. Flattening it to navy would remove what they are for.
    const { basemaps } = await loadBasemaps('k')
    for (const id of ['ocean-v4', 'ocean-v4-dark']) {
      expect(basemaps().find((b) => b.id === id)?.waterLayerId, id).toBeNull()
    }
  })

  it('recolours the sea on the dataviz style, whose water is flat', async () => {
    const { basemaps } = await loadBasemaps('k')
    expect(basemaps().find((b) => b.id === 'dataviz-v4-light')?.waterLayerId).toBe('Water')
  })

  it('uses the same deep water colour on every basemap that recolours', async () => {
    // The field is drawn over the sea, so where the sea is recoloured it is darkened
    // for the same reason on each: a pale ramp has to stay readable against it.
    const { basemaps } = await loadBasemaps('k')
    const colours = new Set(basemaps().map((b) => b.waterColor))
    expect(colours.size).toBe(1)
  })

  it('gives every option a distinct id', async () => {
    const { basemaps } = await loadBasemaps('k')
    const ids = basemaps().map((b) => b.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('graticule removal', () => {
  it('removes the grid from both ocean styles, and only those', async () => {
    const { basemaps: list } = await loadBasemaps('key')
    const hidden = list()
      .filter((option) => option.hiddenLayerIds?.length)
      .map((option) => option.id)
    expect(hidden).toEqual(['ocean-v4', 'ocean-v4-dark'])
    for (const option of list()) {
      if (option.id.startsWith('ocean')) {
        expect(option.hiddenLayerIds).toContain('Grid')
        expect(option.hiddenLayerIds).toContain('Major parallels')
      } else {
        expect(option.hiddenLayerIds ?? []).toHaveLength(0)
      }
    }
  })
})

describe('the sea veil', () => {
  it('is on the light ocean style only', async () => {
    const { basemaps: list } = await loadBasemaps('key')
    const veiled = list()
      .filter((option) => option.seaVeil)
      .map((option) => option.id)
    // Not the dark ocean: it is already dark, and a veil there would crush the
    // bathymetry rather than reveal the field. Not the OpenFreeMap styles or the
    // dataviz one: their water is recoloured flat, so there is nothing to veil.
    expect(veiled).toEqual(['ocean-v4'])
  })

  it('keeps the strength within range and the colour opaque', async () => {
    const { basemaps: list } = await loadBasemaps('key')
    const veil = list().find((option) => option.seaVeil)?.seaVeil
    expect(veil).toBeDefined()
    expect(veil!.maxOpacity).toBeGreaterThan(0)
    expect(veil!.maxOpacity).toBeLessThanOrEqual(1)
    expect(veil!.color).toMatch(/^rgba?\(/)
  })

  it('is present on the style whose sea is too pale, and absent where it is not', async () => {
    const { basemaps: list } = await loadBasemaps('key')
    const ocean = list().find((option) => option.id === 'ocean-v4')
    // The whole reason this exists: the style's water is hsl(210, 94%, 88%), and the
    // field is drawn over it rather than replacing it.
    expect(ocean?.seaVeil).toBeDefined()
    // A flat-recoloured style has no pale water left to deal with.
    for (const id of ['liberty', 'positron', 'bright', 'dataviz-v4-light']) {
      expect(list().find((option) => option.id === id)?.seaVeil).toBeUndefined()
    }
  })

  it('is not available without a key, since the style is not', async () => {
    const { basemaps: list } = await loadBasemaps()
    expect(list().map((option) => option.id)).not.toContain('ocean-v4')
  })
})
