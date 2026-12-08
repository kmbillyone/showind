import { describe, expect, it } from 'vitest'
import { FIELD_GROUPS } from './fieldGroups'
import {
  blendFieldGrids,
  createFieldGrid,
  DEFAULT_WIND_COLOR_SCALE,
  fieldAlpha,
  fieldColor,
  fieldGradientCss,
  fieldGradientHasTransparentMiddle,
  fieldGradientStartsTransparent,
  fieldPalette,
  fieldPalettes,
  HEATMAP_MAX_SPEED_KMH,
  HKO_WIND_THRESHOLDS_KMH,
  layoutVerticalLegendTicks,
  lutKey,
  registerFieldDisplay,
  removeZonalMean,
  steeringPalette,
  STEERING_SPEED_MAX_KMH,
  STRIKE_PROBABILITY_KEY,
  withWindColorScale,
  WIND_COLOR_SCALES,
  type FieldPalette,
  type WindColorScale,
} from './windHeatmap'

describe('the strike probability palette', () => {
  it('is a percentage ramp of its own, not a wind scale', () => {
    const probability = fieldPalette(STRIKE_PROBABILITY_KEY)

    expect(probability.units).toBe('%')
    expect(probability.min).toBe(0)
    expect(probability.max).toBe(100)
    expect(probability.ticks).toEqual([0, 25, 50, 75, 100])
    expect(probability.source).toBe('ensemble')
    // A scale, not a single hue: the two ends must differ, or the map is the wash this
    // replaced with a legend pretending otherwise.
    expect(fieldColor(probability, 0)).not.toEqual(fieldColor(probability, 100))
    expect(fieldAlpha(probability, 0)).toBe(0)
    expect(fieldAlpha(probability, 100)).toBe(255)
  })

  it('is listed under its own group rather than under wind', () => {
    const ensemble = FIELD_GROUPS.find((group) => group.key === 'ensemble')
    const wind = FIELD_GROUPS.find((group) => group.key === 'wind')

    expect(ensemble?.members(fieldPalettes()).map((palette) => palette.key)).toEqual([
      STRIKE_PROBABILITY_KEY,
    ])
    expect(wind?.members(fieldPalettes())).not.toContainEqual(
      expect.objectContaining({ key: STRIKE_PROBABILITY_KEY }),
    )
  })
})

const SEVERE = HKO_WIND_THRESHOLDS_KMH.no8
const HURRICANE = HKO_WIND_THRESHOLDS_KMH.hurricane
const MAX = HEATMAP_MAX_SPEED_KMH

/**
 * Hue in degrees, or null for a grey.
 *
 * The boundary is where a colour stops being distinguishable from red *as red*
 * rather than as a warm colour generally. Amber at hue 28 and orange at hue 11 are
 * warm but read as caution, not as the severe-wind band, so they are excluded. Only
 * hues within about 10 degrees of pure red count, which puts the cut just clear of
 * the oranges on either side and well inside the reds.
 */
const hueOf = ([red, green, blue]: [number, number, number]): number | null => {
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  if (max === min) return null
  const delta = max - min
  let hue: number
  if (max === red) hue = ((green - blue) / delta) % 6
  else if (max === green) hue = (blue - red) / delta + 2
  else hue = (red - green) / delta + 4
  return (hue * 60 + 360) % 360
}

/** Within 10 degrees of pure red, and saturated enough to read as a colour at all. */
const isRedBand = (color: [number, number, number]): boolean => {
  const hue = hueOf(color)
  if (hue === null) return false
  return Math.min(hue, 360 - hue) <= 10
}

/** The wind palette on a given colour scale. */
const spec = (scaleId: string) => withWindColorScale(fieldPalette('wind'), scaleId)

describe('the severe-wind boundary', () => {
  it('is where red starts, in every scale', () => {
    // The rule the whole selection is built around: a reader who has learned one
    // scale can read another, because red always means the same speed. Enforced as a
    // test rather than left to convention, since a scale edited to look better can
    // quietly move it.
    for (const scale of WIND_COLOR_SCALES) {
      const firstRed = scale.stops.find((stop) => isRedBand(stop.color))
      expect(firstRed, `${scale.id} has no red at all`).toBeDefined()
      expect(firstRed?.value, `${scale.id} starts red at the wrong speed`).toBe(SEVERE)
    }
  })

  it('is red at the threshold itself and just above it', () => {
    // The stop test above says where red is *declared*. This says what the map
    // actually paints at and just past the boundary, which is the point a reader
    // checks a wind speed against.
    //
    // Hurricane force is not asserted to be red: the scales are free to leave the red
    // band after the severe threshold, and several of them do. What matters is that
    // severe is red.
    for (const scale of WIND_COLOR_SCALES) {
      const windSpec = spec(scale.id)
      for (const speed of [SEVERE, SEVERE + 5]) {
        expect(isRedBand(fieldColor(windSpec, speed)), `${scale.id} is not red at ${speed} km/h`).toBe(
          true,
        )
      }
    }
  })

  it('gives the reference scale distinct high-wind bands', () => {
    // 63 remains the start of the red band; the scale then separates gale, storm,
    // hurricane and severe-typhoon winds into different colours rather than clamping
    // everything above 63 into a single red-to-purple interpolation.
    const windSpec = spec('hko')
    const colours = [SEVERE, 80, HURRICANE - 30, HURRICANE - 13, HURRICANE, MAX].map(
      (speed) => fieldColor(windSpec, speed).join(','),
    )
    expect(new Set(colours).size).toBe(colours.length)
  })

  it('declares no red below the threshold, in any scale', () => {
    // Checked against the declared stops rather than interpolated values. Colour is
    // blended between stops, so a segment that runs from a warm colour towards a red
    // one necessarily passes through hues near red slightly before the red stop is
    // reached. Where exactly depends on the neighbouring stops and differs per scale;
    // it is a property of the blend, not of the scale's meaning. What can be pinned
    // is the declaration, and that is what this and the first test together cover:
    // no scale marks a speed below 63 as red, and every scale does mark 63.
    for (const scale of WIND_COLOR_SCALES) {
      for (const stop of scale.stops) {
        if (stop.value >= SEVERE) continue
        expect(isRedBand(stop.color), `${scale.id} marks ${stop.value} km/h as red`).toBe(false)
      }
    }
  })

  it('holds for the reference scale the app has always drawn', () => {
    // The HKO scale is what the published legend text and the advisory thresholds
    // were written against, so it is pinned directly rather than only through the
    // shared rule above.
    const stops = WIND_COLOR_SCALES.find((s) => s.id === 'hko')?.stops
    expect(stops?.find((stop) => isRedBand(stop.color))?.value).toBe(SEVERE)
  })
})

describe('every wind colour scale', () => {
  const ids = WIND_COLOR_SCALES.map((s) => s.id)

  it('has a unique id and a label', () => {
    expect(new Set(ids).size).toBe(ids.length)
    for (const scale of WIND_COLOR_SCALES) {
      expect(scale.labelKey).toMatch(/^scale\./)
    }
  })

  it('offers the default', () => {
    expect(ids).toContain(DEFAULT_WIND_COLOR_SCALE)
  })

  it('runs from calm through hurricane force to the shared ceiling', () => {
    for (const scale of WIND_COLOR_SCALES) {
      const speeds = scale.stops.map((stop) => stop.value)
      expect(Math.min(...speeds), `${scale.id} does not start at zero`).toBe(0)
      expect(speeds, `${scale.id} skips hurricane force`).toContain(HURRICANE)
      expect(Math.max(...speeds), `${scale.id} does not reach the shared ceiling`).toBe(MAX)
    }
  })

  it('is sorted and has no duplicate stops', () => {
    // A stop out of order makes the linear scan in fieldColor pick the wrong pair,
    // which shows up as a band drawn at the wrong speed rather than as an error.
    for (const scale of WIND_COLOR_SCALES) {
      const speeds = scale.stops.map((stop) => stop.value)
      const sorted = [...speeds].sort((a, b) => a - b)
      expect(speeds, `${scale.id} has unsorted stops`).toEqual(sorted)
      expect(new Set(speeds).size, `${scale.id} has a duplicate stop`).toBe(speeds.length)
    }
  })

  it('has at least two stops, or nothing can be interpolated', () => {
    for (const scale of WIND_COLOR_SCALES) {
      expect(scale.stops.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('offers scales with different colour resolution', () => {
    // The point of offering a choice: some ramps spend more stops than others, and a
    // reader who wants a smoother or a blockier field should be able to pick one.
    const counts = new Set(WIND_COLOR_SCALES.map((scale) => scale.stops.length))
    expect(counts.size).toBeGreaterThan(1)
  })
})

describe('choosing a scale', () => {
  it('changes the stops and records which scale they came from', () => {
    const chosen = spec('noaa')
    const noaa = WIND_COLOR_SCALES.find((s) => s.id === 'noaa')?.stops
    // By value rather than by identity: the point is that the palette is drawn from
    // the chosen scale, not that it happens to share an array reference.
    expect(chosen.stops).toEqual(noaa)
    expect(chosen.stops).not.toEqual(fieldPalette('wind').stops)
    expect(chosen.rampKey).toBe('noaa')
  })

  it('leaves the palette key alone, so the field is still the field', () => {
    // Several places identify the wind layer by palette.key: the field select's
    // grouping, and the legend's HKO reference caption. Changing the scale must not
    // make the layer stop looking like the wind layer.
    expect(spec('noaa').key).toBe('wind')
  })

  it('returns the palette untouched for an unknown scale', () => {
    // A stale value in localStorage should cost the reader their chosen scale, not
    // the map.
    const base = fieldPalette('wind')
    expect(withWindColorScale(base, 'not-a-scale')).toBe(base)
  })

  it('returns the palette untouched for a field with no selectable scale', () => {
    // Height, shear, temperature and pressure keep their own ramps, so asking for a
    // wind scale on one is a no-op rather than an error.
    const height = fieldPalette('gh500')
    expect(withWindColorScale(height, 'noaa')).toBe(height)
    expect(withWindColorScale(height, 'hko')).toBe(height)
  })
})

describe('the colour lookup cache key', () => {
  it('differs between scales, so a switch really repaints', () => {
    // This is the whole mechanism by which the map notices: updateHeatmap compares
    // the key each frame and repaints when it changes. Two scales sharing a key
    // would leave the map on the old scale while the legend showed the new one, and
    // nothing would report an error.
    const keys = WIND_COLOR_SCALES.map((scale) => lutKey(spec(scale.id)))
    expect(new Set(keys).size).toBe(WIND_COLOR_SCALES.length)
  })

  it('is stable for the same scale, so an unrelated frame does not repaint', () => {
    expect(lutKey(spec('noaa'))).toBe(lutKey(spec('noaa')))
  })

  it('still separates fields and mask settings', () => {
    const hko = lutKey(fieldPalette('wind'))
    const gh = lutKey(fieldPalette('gh500'))
    expect(hko).not.toBe(gh)
  })
})

describe('the legend gradient', () => {
  it('includes every stop of the chosen scale', () => {
    // The legend is drawn from the same palette the layer is painted with. A
    // gradient built from anything else is a legend that lies about the map.
    for (const scale of WIND_COLOR_SCALES) {
      const css = fieldGradientCss(withWindColorScale(fieldPalette('wind'), scale.id))
      for (const stop of scale.stops) {
        expect(css).toContain(`rgb(${stop.color[0]}, ${stop.color[1]}, ${stop.color[2]})`)
      }
    }
  })

  it('produces one colour per stop, so the bar matches the ramp', () => {
    const css = fieldGradientCss(spec('noaa'))
    const colours = css.match(/rgb\(/g) ?? []
    const noaa = WIND_COLOR_SCALES.find((s) => s.id === 'noaa') as WindColorScale
    expect(colours.length).toBe(noaa.stops.length)
  })

  it('runs from the low end at the top to the high end at the bottom', () => {
    // A vertical ramp: the first colour is the cool end and the last is the warm end,
    // which is the order the labels read in.
    expect(fieldGradientCss(spec('noaa'))).toMatch(/^linear-gradient\(180deg,/)
  })

  it('starts transparent on a masked single-hue ramp, and says so', () => {
    // The fallback for an unrecognised height is the ridge ramp: one hue at varying
    // opacity, zero alpha at the threshold. The legend's unit header is the low end of
    // this gradient, so the caller has to know that the low end is not a colour it can
    // paint a header with.
    const ridge: FieldPalette = {
      ...fieldPalette('wind'),
      key: 'gh999',
      field: 'gh999',
      labelKey: 'field.gh999',
      min: 5000,
      max: 6000,
      stops: [
        { value: 5000, color: [233, 145, 66] },
        { value: 6000, color: [233, 145, 66] },
      ],
      transparentBelow: null,
      ticks: [5000, 5500, 6000],
      maskBelow: 5000,
      maskBand: 100,
      rampKey: 'ridge',
      solidColor: [233, 145, 66],
    }
    expect(fieldGradientStartsTransparent(ridge)).toBe(true)
    expect(fieldGradientCss(ridge)).toMatch(
      /^linear-gradient\(180deg, rgba\(233, 145, 66, 0\) 0%, rgba\(233, 145, 66, 1\) 100%\)$/,
    )

    // A wind ramp is a colour scale from the first stop; it is not an opacity ramp even
    // though the map fades the calmest water out.
    expect(fieldGradientStartsTransparent(spec('noaa'))).toBe(false)
    expect(fieldGradientStartsTransparent(fieldPalette(STRIKE_PROBABILITY_KEY))).toBe(false)
  })

  it('draws the transparent band of a height anomaly in the middle of the bar', () => {
    // The height palette is a signed anomaly: both ends are real colours and the bar is
    // empty at the zonal mean. Drawing only the stops would show an opaque middle.
    const height = fieldPalette('gh500')
    expect(fieldGradientHasTransparentMiddle(height)).toBe(true)
    expect(fieldGradientStartsTransparent(height)).toBe(false)

    const css = fieldGradientCss(height)
    expect(css).toMatch(/^linear-gradient\(180deg,/)
    expect(css).toContain('rgba(0, 80, 95, 1.000) 0.00%')
    // Zero anomaly is at 300/420 of the asymmetric scale, not at 50%.
    expect(css).toContain('rgba(247, 247, 247, 0.000) 71.43%')
    expect(css).toContain('rgba(110, 10, 25, 1.000) 100.00%')
  })
})

describe('the vertical legend labels', () => {
  it('orders the numbers from the low end at the top to the high end at the bottom', () => {
    const ticks = layoutVerticalLegendTicks([0, 25, 50, 75, 100], 0, 100, 132, null)

    expect(ticks.map((tick) => tick.value)).toEqual([0, 25, 50, 75, 100])
    expect(ticks[0].position).toBeGreaterThan(0)
    expect(ticks[0].position).toBeLessThan(10)
    expect(ticks.at(-1)?.position).toBeGreaterThan(90)
    expect(ticks.at(-1)?.position).toBeLessThan(100)
    for (let index = 1; index < ticks.length; index += 1) {
      expect(ticks[index].position).toBeGreaterThan(ticks[index - 1].position)
    }
  })

  it('drops a palette tick that would sit on the live threshold', () => {
    const ticks = layoutVerticalLegendTicks([0, 50, 51, 100], 0, 100, 132, 50)

    expect(ticks.find((tick) => tick.value === 50)?.isThreshold).toBe(true)
    expect(ticks.some((tick) => tick.value === 51)).toBe(false)
  })

  it('keeps every tick before the bar has been measured', () => {
    const ticks = layoutVerticalLegendTicks([0, 25, 50, 75, 100], 0, 100, 0, null)
    expect(ticks).toHaveLength(5)
  })
})

describe('fieldAlpha', () => {
  const spec = (transparentBelow: number | null, max: number) =>
    ({
      key: 'wind',
      field: 'wind',
      labelKey: 'scale.hko',
      stops: [],
      max,
      units: 'km/h',
      transparentBelow,
      maskBelow: null,
      maskBand: 0,
    }) as unknown as FieldPalette

  it('is zero at and below the calm threshold, and never above the maximum', () => {
    const calm = spec(5, 118)
    expect(fieldAlpha(calm, 4)).toBe(0)
    expect(fieldAlpha(calm, 5)).toBe(0)
    expect(fieldAlpha(calm, 118)).toBe(255)
    expect(fieldAlpha(calm, 400)).toBe(255)
  })

  it('rises monotonically, which is the only property the ramp actually needs', () => {
    const calm = spec(5, 118)
    let previous = -1
    for (let speed = 6; speed <= 118; speed += 2) {
      const value = fieldAlpha(calm, speed)
      expect(value).toBeGreaterThanOrEqual(previous)
      previous = value
    }
  })

  it('paints light wind firmly enough to read, not as a wash on the sea', () => {
    // The square root this replaced put 20 km/h at 0.36 alpha, so most of the pixel
    // was still the basemap. Measured against the light ocean style's sea, everything
    // from 10 to 41 km/h sat within 14 to 23 luminance units of the background.
    const calm = spec(5, 118)
    expect(fieldAlpha(calm, 20) / 255).toBeGreaterThan(0.45)
    // The severe band has to gain too, or a veil over the sea would flatten the very
    // winds it is meant to make stand out. 63 km/h is 0.79 here; the square root it
    // replaced gave 0.72, which is the comparison that matters.
    const severe = fieldAlpha(calm, 63) / 255
    expect(severe).toBeGreaterThan(Math.sqrt((63 - 5) / (118 - 5)))
    expect(severe).toBeGreaterThan(0.75)
  })

  it('does not reach full opacity until the top of the range', () => {
    // A curve that saturates early paints the whole map solid and the calm threshold
    // stops meaning anything.
    const calm = spec(5, 118)
    expect(fieldAlpha(calm, 20) / 255).toBeLessThan(1)
    expect(fieldAlpha(calm, 55) / 255).toBeLessThan(1)
  })

  it('leaves the mask branch alone', () => {
    // The mask path is a smoothstep over a band and is not the curve that was changed.
    const masked = {
      key: 'wind',
      field: 'wind',
      labelKey: 'scale.hko',
      stops: [],
      max: 118,
      units: 'km/h',
      transparentBelow: null,
      maskBelow: 100,
      maskBand: 10,
    } as unknown as FieldPalette
    expect(fieldAlpha(masked, 100)).toBe(0)
    expect(fieldAlpha(masked, 105)).toBe(128)
    expect(fieldAlpha(masked, 110)).toBe(255)
  })

  it('clears the zonal mean and rises with distance from it', () => {
    // A height anomaly is transparent at zero and symmetric about it: a trough and a
    // ridge of the same magnitude carry the same weight.
    const height = fieldPalette('gh500')
    expect(fieldAlpha(height, 0)).toBe(0)
    expect(fieldAlpha(height, 5)).toBe(0)
    expect(fieldAlpha(height, 10)).toBeGreaterThan(0)
    expect(fieldAlpha(height, 40)).toBeGreaterThan(0)
    // The trough side is wider, so a +40 ridge is much closer to full opacity than a
    // -40 trough is.
    expect(fieldAlpha(height, 40)).toBeGreaterThan(fieldAlpha(height, -40))
    expect(fieldAlpha(height, 120)).toBe(255)
    expect(fieldAlpha(height, -300)).toBe(255)
  })

  it('is fully opaque when there is neither a threshold nor a mask', () => {
    expect(fieldAlpha(spec(null, 118), 0)).toBe(255)
  })

  it('is not a number when the value is not', () => {
    expect(fieldAlpha(spec(5, 118), Number.NaN)).toBe(0)
  })
})

/**
 * A steering layer shades the field its lines are drawn from.
 *
 * It used to shade geopotential height behind contours while the travelling dashes came from the
 * wind: two quantities in one picture with nothing saying so. One drawing now, so the shading is
 * that drawing, and a colour means a speed.
 */
describe('the height raster', () => {
  it('subtracts the zonal mean from every row', () => {
    const grid = new Float32Array([1, 2, 3, 4, 10, 20, 30, 40])
    removeZonalMean(grid, 4, 2)
    expect([...grid]).toEqual([-1.5, -0.5, 0.5, 1.5, -15, -5, 5, 15])
  })

  it('skips missing cells rather than treating them as zero', () => {
    // The mean of the finite values is 3, so 1 becomes -2 and 5 becomes 2. A NaN that
    // were counted as zero would pull the whole row's anomaly towards the missing cell.
    const grid = new Float32Array([1, Number.NaN, 3, 5])
    removeZonalMean(grid, 4, 1)
    expect(grid[0]).toBe(-2)
    expect(Number.isNaN(grid[1])).toBe(true)
    expect(grid[2]).toBe(0)
    expect(grid[3]).toBe(2)
  })

  it('applies the zonal mean only to a height palette', () => {
    const sample = (longitude: number, latitude: number) => latitude + longitude
    const height = createFieldGrid(fieldPalette('gh500'), sample, 0, 4, 3)
    const wind = createFieldGrid(fieldPalette('wind'), sample, 0, 4, 3)
    // The first row's four cell-centre longitudes; the latitude cancels out.
    expect([...height.slice(0, 4)].map((value) => Math.round(value))).toEqual([
      -135, -45, 45, 135,
    ])
    // Wind keeps the absolute sampled value, which includes the row's latitude.
    expect(wind[0]).toBeGreaterThan(height[0] + 50)
  })
})

describe('scalar raster smoothing', () => {
  it('softens the single-cell speckle in cloud and rain, without filling gaps', () => {
    registerFieldDisplay('tcc', {
      min: 0,
      max: 100,
      ramp: 'sequential',
      ticks: [0, 50, 100],
      maskBelow: 10,
      maskBand: 90,
      alphaCurve: 'power',
    })
    const checkerboard = (longitude: number, latitude: number) =>
      (Math.floor(longitude * 2) + Math.floor(latitude * 2)) % 2 === 0 ? 100 : 0
    const grid = createFieldGrid(fieldPalette('tcc'), checkerboard, 0, 32, 16)
    const values = [...grid].filter((value) => Number.isFinite(value))
    expect(Math.max(...values)).toBeLessThan(100)
    expect(Math.min(...values)).toBeGreaterThan(0)
  })
})

describe('the steering shading', () => {
  const KEY = 'steer_mid'

  it('is the speed of the band, not a height', () => {
    const palette = steeringPalette(KEY)
    expect(palette.field).toBeNull()
    expect(palette.source).toBe('steering')
    expect(palette.units).toBe('km/h')
  })

  it('is not read as the wind layer by the picker', () => {
    // A speed palette has no manifest field, which is what told the groups this was synthetic wind.
    // Without the exclusion the steering layers would appear twice: once under wind, once here.
    const members = FIELD_GROUPS.find((group) => group.key === 'steering')?.members([
      steeringPalette('steer_lo'), steeringPalette('steer_mid'), steeringPalette('steer_deep'),
      fieldPalette('wind'),
    ])
    expect(members?.map((palette) => palette.key)).toEqual(['steer_lo', 'steer_mid', 'steer_deep'])
    const wind = FIELD_GROUPS.find((group) => group.key === 'wind')?.members([
      steeringPalette('steer_lo'), fieldPalette('wind'),
    ])
    expect(wind?.map((palette) => palette.key)).toEqual(['wind'])
  })

  it('resolves a steering key the same way every other palette does', () => {
    // Including one it has never heard of: an unknown key is not a steering band, and the
    // fallback belongs to the registry rather than to this one function.
    expect(steeringPalette('steer_mid')).toBe(fieldPalette('steer_mid'))
    expect(steeringPalette('steer_future')).toBe(fieldPalette('steer_future'))
  })

  it("is coloured by the reader's chosen scale, like the wind layer", () => {
    const base = steeringPalette(KEY)
    const other = WIND_COLOR_SCALES.find((scale) => scale.id !== base.rampKey)
    const recoloured = withWindColorScale(base, other?.id ?? '')
    expect(recoloured.rampKey).toBe(other?.id)
    expect(recoloured.stops).toEqual(other?.stops)
    // And a height layer still is not touched by a wind scale.
    expect(withWindColorScale(fieldPalette('gh500'), other?.id ?? '').stops)
      .toEqual(fieldPalette('gh500').stops)
  })

  it('puts every band on the same scale, so one colour means one speed everywhere', () => {
    const tops = ['steer_lo', 'steer_mid', 'steer_deep'].map(
      (key) => steeringPalette(key).max,
    )
    expect(new Set(tops).size).toBe(1)
    expect(tops[0]).toBe(STEERING_SPEED_MAX_KMH)
  })

  it('has ticks inside its own range', () => {
    const palette = steeringPalette(KEY)
    for (const tick of palette.ticks) expect(tick).toBeLessThanOrEqual(palette.max)
    expect(palette.ticks.length).toBeGreaterThan(1)
  })
})


describe('the outflow/inflow divergence palette', () => {
  it('is a signed scale, transparent at zero', () => {
    const palette = fieldPalette('div200')
    expect(palette.source).toBe('flow')
    expect(palette.units).toBe('10\u207b\u2076 s\u207b\u00b9')
    expect(palette.legendUnits).toBe('10\u207b\u2076/s')
    expect(palette.min).toBe(-120)
    expect(palette.max).toBe(120)
    expect(palette.legendLowKey).toBe('divergence.convergence')
    expect(palette.legendHighKey).toBe('divergence.divergence')
    expect(fieldAlpha(palette, 0)).toBe(0)
    expect(fieldAlpha(palette, 60)).toBe(255)
    expect(fieldColor(palette, -30)).not.toEqual(fieldColor(palette, 30))
  })

  it('keeps each level on a fixed scale, with a lower ceiling at 850', () => {
    for (const key of ['div150', 'div200', 'div250']) {
      const palette = fieldPalette(key)
      expect(palette.source).toBe('flow')
      expect(palette.min).toBe(-120)
      expect(palette.max).toBe(120)
      expect(palette.stops).toEqual(fieldPalette('div200').stops)
    }
    // Low-level inflow is weaker than an upper-level jet; the upper ceiling would
    // wash its convergence ring out.
    const low = fieldPalette('div850')
    expect(low.source).toBe('flow')
    expect(low.min).toBe(-60)
    expect(low.max).toBe(60)
    expect(low.stops).not.toEqual(fieldPalette('div200').stops)
  })
})

describe('storm-relative heatmap blending', () => {
  it('applies the warp without losing the field', () => {
    const width = 360
    const height = 180
    const count = width * height
    const from = new Float32Array(count).fill(50)
    const to = new Float32Array(count).fill(50)
    const data = new Uint8ClampedArray(count * 4)
    blendFieldGrids(
      from,
      to,
      0.5,
      width,
      height,
      data,
      fieldPalette('wind'),
      {
        alignment: {
          lowerOffset: 0,
          upperOffset: 6,
          lower: { latitude: 16, longitude: 150 },
          upper: { latitude: 17, longitude: 151 },
          innerRadiusKm: 600,
          outerRadiusKm: 1500,
        },
      },
    )
    expect(data.some((channel) => channel > 0)).toBe(true)
  })
})
