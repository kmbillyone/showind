/**
 * Basemap options.
 *
 * Two providers, because they differ in something that matters here: OpenFreeMap
 * needs no key, MapTiler does. An option whose key is missing is left out of the
 * list rather than offered and left to fail, so the app stays fully usable on a
 * checkout with no key and the picker never contains something that cannot load.
 *
 * Nothing here is a secret. A basemap key is fetched by the browser and appears in
 * the bundle and in every tile request, which is why these are meant to be
 * domain-restricted rather than kept private, and why they live in .env, which is
 * gitignored.
 */

export interface BasemapOption {
  id: string
  labelKey: string
  /** Null when this option cannot be loaded, which is how it gets filtered out. */
  styleUrl: string | null
  requiresKey: boolean
  /**
   * Where the coastline outline takes its geometry, and the layer to recolour as
   * deep water. Null when the style has no such layer, in which case the app draws
   * neither rather than guessing at layer names.
   *
   * The field is drawn opaquely enough to bury the basemap's own coastline and sea
   * colour, so both are restated above it. Which layers those are is a property of
   * the provider's style, not something that can be discovered reliably: layer ids
   * differ between providers and between a provider's own styles, so a missing
   * entry means "this style cannot supply it" and is handled as such.
   */
  coastline: { source: string; sourceLayer: string } | null
  waterLayerId: string | null
  waterColor: string
  /**
   * A translucent veil laid over the sea, for styles whose water is too pale to read a
   * wind field against.
   *
   * Present on the light ocean style only. The colour belongs to the style; the
   * strength is the reader's, which is why only the ceiling is configured here and the
   * opacity is a preference the app multiplies into it.
   *
   * Veiling the water polygon rather than recolouring the water layer is the whole
   * design. This style's sea colour *is* the data: 26 depth bands, contour lines and a
   * bathymetry hillshade, and it was left unrecoloured for exactly that reason. A veil
   * dims all of it together and keeps the structure, where a flat fill would erase the
   * reason to offer the style. And because it is a fill over the water polygon it
   * cannot touch land, whatever the opacity.
   */
  seaVeil?: { color: string; maxOpacity: number }
  /**
   * Layers removed as soon as the style loads.
   *
   * MapTiler's ocean styles carry a geographic graticule: `Grid`, `Major parallels`
   * and their two label layers. Over a wind field they are not decoration, they are
   * a second coordinate system drawn on top of the first, and a reader has no way to
   * tell which one the particle streaks are sitting in. Ids are read off the served
   * style rather than guessed, and a missing id is ignored, so a provider renaming
   * one costs a grid line and not a blank map.
   */
  hiddenLayerIds?: string[]
}

/** The graticule MapTiler's ocean styles draw, light and dark. */
const MAPTILER_GRATICULE = ['Grid', 'Major parallels', 'Grid labels', 'Major parallels labels']

const OPENFREEMAP_STYLE = (style: string) => `https://tiles.openfreemap.org/styles/${style}`
const MAPTILER_STYLE = (style: string, key: string) =>
  `https://api.maptiler.com/maps/${style}/style.json?key=${encodeURIComponent(key)}`

/** The sea colour the field is drawn over. Deep, so a pale ramp stays readable. */
const DEEP_WATER_COLOR = 'rgb(24, 66, 149)'

/**
 * Deep navy rather than a neutral dark, and the reason is the ramp.
 *
 * The HKO scale's amber stop is close in luminance to a mid sea, so on a darkened but
 * still blue sea the 41-55 km/h band is carried by hue rather than by brightness. Grey
 * would leave that band to luminance alone, and it is the band a cyclone spends most of
 * its life in.
 */
const SEA_VEIL_COLOR = 'rgb(9, 28, 54)'

/** The ceiling on the veil. Enough to take the sea most of the way down, not to black. */
const SEA_VEIL_MAX_OPACITY = 0.5

/**
 * OpenFreeMap's styles all come off the same two sources and the same sprite, and
 * all three name their sea `water` inside a vector source called `openmaptiles`.
 */
const OPENFREEMAP_SOURCES = {
  coastline: { source: 'openmaptiles', sourceLayer: 'water' },
  waterLayerId: 'water',
}

/**
 * MapTiler's styles put the same geometry under a different name: the source is
 * `maptiler_planet_v4`, the source-layer is `water`, and the fill layer is called
 * `Water`. Confirmed against the served style for each of the three below rather than
 * assumed, since a layer id that does not exist is silently ignored by MapLibre and
 * would have left the sea un-recoloured with nothing to show why.
 */
const MAPTILER_COASTLINE = { source: 'maptiler_planet_v4', sourceLayer: 'water' }

const ALL_BASEMAPS: BasemapOption[] = [
  {
    id: 'liberty',
    labelKey: 'basemap.liberty',
    styleUrl: OPENFREEMAP_STYLE('liberty'),
    requiresKey: false,
    ...OPENFREEMAP_SOURCES,
    waterColor: DEEP_WATER_COLOR,
  },
  {
    // A pale grey basemap. It is the one to use when reading a field rather than the
    // ground, because nothing in it competes with the ramp for attention.
    id: 'positron',
    labelKey: 'basemap.positron',
    styleUrl: OPENFREEMAP_STYLE('positron'),
    requiresKey: false,
    ...OPENFREEMAP_SOURCES,
    waterColor: DEEP_WATER_COLOR,
  },
  {
    id: 'bright',
    labelKey: 'basemap.bright',
    styleUrl: OPENFREEMAP_STYLE('bright'),
    requiresKey: false,
    ...OPENFREEMAP_SOURCES,
    waterColor: DEEP_WATER_COLOR,
  },
  {
    // Bathymetry contours rather than a flat sea. The reason it is worth a key.
    id: 'ocean-v4',
    labelKey: 'basemap.ocean',
    styleUrl: null,
    requiresKey: true,
    coastline: MAPTILER_COASTLINE,
    // Deliberately not recoloured flat. On this style the sea colour *is* the data: the
    // shading and depth contours are what the basemap is for, and painting it flat navy
    // would remove the reason to offer it.
    //
    // Veiled rather than recoloured, because the sea here is hsl(210, 94%, 88%) — 88%
    // lightness, effectively white — and the wind ramp's own low end is not far above
    // it. A veil keeps the bathymetry and takes the sea down to something the field can
    // be read against.
    waterLayerId: null,
    waterColor: DEEP_WATER_COLOR,
    seaVeil: { color: SEA_VEIL_COLOR, maxOpacity: SEA_VEIL_MAX_OPACITY },
    hiddenLayerIds: MAPTILER_GRATICULE,
  },
  {
    id: 'ocean-v4-dark',
    labelKey: 'basemap.oceanDark',
    styleUrl: null,
    requiresKey: true,
    coastline: MAPTILER_COASTLINE,
    waterLayerId: null,
    waterColor: DEEP_WATER_COLOR,
    hiddenLayerIds: MAPTILER_GRATICULE,
  },
  {
    // Built for this: a categorical palette designed not to fight overlaid data.
    id: 'dataviz-v4-light',
    labelKey: 'basemap.dataviz',
    styleUrl: null,
    requiresKey: true,
    coastline: MAPTILER_COASTLINE,
    // Recoloured, unlike the ocean styles: this one's sea is flat and pale, and the
    // style is built to sit under overlaid data, so it gets the same deep water the
    // OpenFreeMap styles do. Its style also carries a 'Water shadow' layer, which is
    // left alone; it is a drop shadow under the coast, not part of the fill.
    waterLayerId: 'Water',
    waterColor: DEEP_WATER_COLOR,
  },
]

/** Which MapTiler style id each keyed option points at, resolved once a key exists. */
const MAPTILER_STYLE_IDS: Record<string, string> = {
  'ocean-v4': 'ocean-v4',
  'ocean-v4-dark': 'ocean-v4-dark',
  'dataviz-v4-light': 'dataviz-v4-light',
}

export const DEFAULT_BASEMAP = 'ocean-v4'

const maptilerKey = (): string | null => {
  const key = import.meta.env.MAPTILER_API_KEY
  return typeof key === 'string' && key.trim() !== '' ? key.trim() : null
}

/**
 * The basemaps that can actually be loaded, with their style URLs resolved.
 *
 * Resolving here rather than at use means the rest of the app never has to ask
 * whether a key exists, and a caller cannot end up with a null style URL.
 */
export const basemaps = (): BasemapOption[] => {
  const key = maptilerKey()
  return ALL_BASEMAPS.flatMap((basemap) => {
    if (!basemap.requiresKey) return [basemap]
    if (!key) return []
    const styleId = MAPTILER_STYLE_IDS[basemap.id]
    if (!styleId) return []
    return [{ ...basemap, styleUrl: MAPTILER_STYLE(styleId, key) }]
  })
}

export const isBasemap = (id: string): boolean => basemaps().some((basemap) => basemap.id === id)

/**
 * The basemap to use, given a preference that may be absent, stale, or name a
 * provider whose key is not configured. Anything unusable falls back to the
 * default, so a bad value costs the reader their choice and not the map.
 */
export const resolveBasemap = (preferred: string | null | undefined): BasemapOption => {
  const available = basemaps()
  return (
    available.find((basemap) => basemap.id === preferred) ??
    available.find((basemap) => basemap.id === DEFAULT_BASEMAP) ??
    available[0]
  )
}
