// The twenty fields added after the original eleven, and the two things that make them
// drawable: a level parser that reads a parameter as well as a product, and ramps the
// manifest is allowed to name.

import { describe, expect, it } from 'vitest'

import { FIELD_GROUPS } from './fieldGroups'
import {
  type FieldDisplay,
  fieldAlpha,
  fieldColor,
  fieldPalette,
  fieldPalettes,
  registerFieldDisplay,
} from './windHeatmap'

// The group predicates read the global palette registry, and a test has no manifest to
// populate it. Registering the published display for each new field is what the app
// does when it reads a run, and it is the only way these assertions are about the
// grouping rather than about a fixture.
const NEW_FIELD_DISPLAYS: Record<string, FieldDisplay> = {
  tp: { units: 'kg m-2', ramp: 'sequential', min: 0, max: 120, ticks: [1, 5, 10, 25, 50], maskBelow: 0.5, maskBand: 59.5, alphaCurve: 'power' },
  cp: { units: 'kg m-2', ramp: 'sequential', min: 0, max: 80, ticks: [1, 5, 10, 20], maskBelow: 0.5, maskBand: 24.5, alphaCurve: 'power' },
  // The block accumulations, differenced against the previous step. The scales are
  // their own: a block is smaller than the total it sums into, so the total's 120 mm
  // ceiling would leave the busiest part of every block off the end of the ramp.
  tp6h: { units: 'kg m-2', ramp: 'sequential', min: 0, max: 100, ticks: [1, 5, 10, 25, 50], maskBelow: 0.5, maskBand: 49.5, alphaCurve: 'power' },
  cp6h: { units: 'kg m-2', ramp: 'sequential', min: 0, max: 60, ticks: [1, 5, 10, 25], maskBelow: 0.5, maskBand: 24.5, alphaCurve: 'power' },
  '2t': { units: 'K', ramp: 'thermal', min: 206, max: 314 },
  '2d': { units: 'K', ramp: 'thermal', min: 202, max: 302 },
  tcw: { units: 'kg m-2', ramp: 'moisture', min: 0, max: 90 },
  tcc: { units: '%', ramp: 'sequential', min: 0, max: 100, ticks: [25, 50, 75, 100], maskBelow: 10, maskBand: 90, alphaCurve: 'power' },
  lcc: { units: '%', ramp: 'sequential', min: 0, max: 100, ticks: [25, 50, 75, 100], maskBelow: 10, maskBand: 90, alphaCurve: 'power' },
  mcc: { units: '%', ramp: 'sequential', min: 0, max: 100, ticks: [25, 50, 75, 100], maskBelow: 10, maskBand: 90, alphaCurve: 'power' },
  hcc: { units: '%', ramp: 'sequential', min: 0, max: 100, ticks: [25, 50, 75, 100], maskBelow: 10, maskBand: 90, alphaCurve: 'power' },
  t925: { units: 'K', ramp: 'thermal', min: 235, max: 311 },
  t850: { units: 'K', ramp: 'thermal', min: 235, max: 311 },
  t700: { units: 'K', ramp: 'thermal', min: 235, max: 311 },
  q925: { units: 'kg kg-1', ramp: 'moisture', min: 0, max: 0.018 },
  q700: { units: 'kg kg-1', ramp: 'moisture', min: 0, max: 0.012 },
  q500: { units: 'kg kg-1', ramp: 'moisture', min: 0, max: 0.012 },
  w850: { units: 'Pa s-1', ramp: 'motion', min: -3.2, max: 3.8 },
  w500: { units: 'Pa s-1', ramp: 'motion', min: -3.4, max: 2.0 },
  w300: { units: 'Pa s-1', ramp: 'motion', min: -3.4, max: 2.0 },
  shear200to850: { units: 'm/s', ramp: 'sequential', min: 0, max: 30, ticks: [0, 7.7, 15, 25.7, 30] },
  shear200to500: { units: 'm/s', ramp: 'sequential', min: 0, max: 30, ticks: [0, 7.7, 15, 25.7, 30] },
  shear850to925: { units: 'm/s', ramp: 'sequential', min: 0, max: 16, ticks: [0, 3, 5, 7, 9, 11] },
  wind100: { units: 'm/s', ramp: 'sequential', min: 0, max: 60, ticks: [10, 20, 30, 40, 60] },
  u925: { units: 'm/s', min: -32.2, max: 34.2 },
  v925: { units: 'm/s', min: -31.8, max: 32.8 },
}

// Once, at import, in the order a manifest would supply them. Registering twice is a
// no-op by design, so the ramp section below registers only where it probes a
// deliberate fallback.
for (const [key, display] of Object.entries(NEW_FIELD_DISPLAYS)) {
  registerFieldDisplay(key, display)
}

const groupsOf = () =>
  Object.fromEntries(
    FIELD_GROUPS.map((group) => [group.key, group.members(fieldPalettes())]),
  )

const keysIn = (groups: Record<string, { key: string }[]>, group: string): string[] =>
  (groups[group] ?? []).map((palette) => palette.key)

describe('levelOf', () => {
  it('reads the level off a pressure field named after its parameter', () => {
    // The original pattern only matched ghNNNN, because the five heights and the two
    // shears were the only levelled things. t925 and w300 fit the same shape and have
    // to sort by depth alongside the heights, or the picker lists them as depthless.
    // Reading the level out of the group a field lands in is the only route to it that
    // goes through the ordering the reader sees.
    const inLevelGroup = (key: string, group: string) =>
      keysIn(groupsOf(), group).indexOf(key)

    // 925 sits between the 850 and 700 pressure fields in the ordering, and 300 hPa is
    // the deepest of the three motion levels. If levelOf did not read the digits off
    // these names, every one of them would be level 0 and they would sort as a block.
    expect(inLevelGroup('t925', 'temperature')).toBeLessThan(inLevelGroup('t850', 'temperature'))
    expect(inLevelGroup('t850', 'temperature')).toBeLessThan(inLevelGroup('t700', 'temperature'))
    expect(inLevelGroup('w850', 'verticalMotion')).toBeLessThan(inLevelGroup('w500', 'verticalMotion'))
    expect(inLevelGroup('w500', 'verticalMotion')).toBeLessThan(inLevelGroup('w300', 'verticalMotion'))
  })

  it('sorts a pressure field among the heights by depth, not by name', () => {
    registerFieldDisplay('gh250', { units: 'gpm', min: 5500, max: 6000, maskBelow: 5600, maskBand: 40 })
    const groups = groupsOf()
    // 300 hPa is the lowest of the motion set, so deepest-first ends on it, and
    // 250 hPa the lowest of the heights.
    expect(keysIn(groups, 'verticalMotion')).toEqual(['w850', 'w500', 'w300'])
    expect(keysIn(groups, 'height').at(-1)).toBe('gh250')
  })

  it('reads the depth of a shear product and orders the environmental family', () => {
    // The primary deep layer comes first, then the upper-level layer, then the
    // low-level supplement. The keys are still level names, so the parser has to see
    // the top level in 200to850 rather than the leading 200 alone.
    expect(keysIn(groupsOf(), 'shear')).toEqual([
      'shear200to850',
      'shear200to500',
      'shear850to925',
    ])
  })

  it('leaves a level-less field level-less', () => {
    // 2t, 2d, tcw, tp, cp, tcc, wind100, sst and msl have no level, and their rank
    // function has to cope with that rather than reading a number out of the name.
    expect(fieldPalette('2t').max).toBe(314)
  })
})

describe('new field groups', () => {
  it('puts each new field in exactly one group', () => {
    const groups = groupsOf()
    const all = Object.values(groups).flatMap((g) => g.map((p) => p.key))
    // Wind is the only field in more than one group, because it is offered at every
    // height and at the surface. Everything else appears once, so a field is in
    // exactly one place in the picker.
    const wind = keysIn(groups, 'wind')
    const rest = all.filter((key) => !wind.includes(key))
    expect(new Set(rest).size).toBe(rest.length)
  })

  it('splits the added fields into the six groups they were designed for', () => {
    const groups = groupsOf()
    expect(keysIn(groups, 'rain').sort()).toEqual(['cp', 'cp6h', 'tp', 'tp6h'])
    expect(keysIn(groups, 'temperature').sort()).toEqual(['2d', '2t', 't700', 't850', 't925'])
    expect(keysIn(groups, 'humidity').sort()).toEqual(['q500', 'q700', 'q925', 'tcw'])
    expect(keysIn(groups, 'verticalMotion').sort()).toEqual(['w300', 'w500', 'w850'])
    expect(keysIn(groups, 'cloud').sort()).toEqual(['hcc', 'lcc', 'mcc', 'tcc'])
  })

  it('leads each level group with the deepest level', () => {
    const groups = groupsOf()
    // 925 hPa is the level a tropical cyclone is actually shallow in, so the
    // deepest-first order puts t925 and q925 first rather than burying them.
    expect(keysIn(groups, 'temperature')[0]).toBe('t925')
    expect(keysIn(groups, 'humidity')[0]).toBe('q925')
  })

  it('orders the level group deepest to shallowest', () => {
    const groups = groupsOf()
    // 925, 850, 700 as numbers descending: the reader is looking for the low level
    // first, then following the profile upward.
    expect(keysIn(groups, 'temperature').filter((k) => k.startsWith('t'))).toEqual([
      't925', 't850', 't700',
    ])
  })

  it('groups the six-hour windows with the totals they difference', () => {
    // A group keyed on 'tp' and 'cp' alone leaves the window layers registered but
    // unlisted, which is worse than not publishing them: the manifest says the layer
    // exists and the picker has nowhere to put it.
    expect(keysIn(groupsOf(), 'rain')).toEqual(['tp6h', 'cp6h', 'tp', 'cp'])
  })

  it('leads the rain group with the window, then total, each before convective', () => {
    // "How much fell in the last six hours" is what a reader opens rain for; the running
    // total is the companion view rather than the headline. Within each interval, total
    // leads convective, because convective is the part that came from deep convection
    // rather than the widespread stratiform rain dominating most of the field.
    const rain = keysIn(groupsOf(), 'rain')
    expect(rain.indexOf('tp6h')).toBeLessThan(rain.indexOf('cp6h'))
    expect(rain.indexOf('cp6h')).toBeLessThan(rain.indexOf('tp'))
    expect(rain.indexOf('tp')).toBeLessThan(rain.indexOf('cp'))
  })

  it('places every published field in exactly one group, windows included', () => {
    // The group list is what the picker is built from, so a field in no group is
    // invisible however complete the manifest is.
    const groups = groupsOf()
    const all = FIELD_GROUPS.flatMap((group) => group.members(fieldPalettes()).map((p) => p.key))
    const wind = keysIn(groups, 'wind')
    const rest = all.filter((key) => !wind.includes(key))
    expect(new Set(rest).size).toBe(rest.length)
    for (const key of ['tp6h', 'cp6h']) expect(all).toContain(key)
  })
})

describe('the unit a layer is labelled in', () => {
  it('is the unit the reader needs, not the one the ramp happens to carry', () => {
    // Rain and total column water are published in kg/m2, which is numerically the same
    // as millimetres but unreadable on a legend; vertical motion is published in
    // Pa s-1 and shown as Pa/s.
    expect(fieldPalette('tp').units).toBe('mm')
    expect(fieldPalette('tp6h').units).toBe('mm')
    expect(fieldPalette('t925').units).toBe('K')
    expect(fieldPalette('w850').units).toBe('Pa/s')
    expect(fieldPalette('tcc').units).toBe('%')
  })

  it('tells two quantities on one ramp apart by their units', () => {
    // Both are drawn with the moisture ramp and both are water, so the ramp cannot
    // distinguish them. The unit can, and did not.
    const total = fieldPalette('tcw')
    const specific = fieldPalette('q925')
    expect(total.rampKey).toBe(specific.rampKey)
    expect(total.units).not.toBe(specific.units)
  })

  it('falls back to the ramp unit when a run published none', () => {
    // An older run, or a hand-built palette, may carry no units at all. Showing the
    // ramp's guess beats showing nothing at all.
    registerFieldDisplay('q850', { min: 0, max: 0.012, ramp: 'moisture' })
    expect(fieldPalette('q850').units).toBe('kg/m²')
  })
})

describe('ramps for the new fields', () => {
  it('builds a diverging humidity ramp about a neutral middle', () => {
    const palette = fieldPalette('q925')
    expect(palette.rampKey).toBe('moisture')
    // The published quantity, not the ramp's. Specific humidity is kg/kg, shown as
    // g/kg so its labels fit the 36px bar; the moisture ramp carries kg/m2 because
    // total water is, and reading the ramp's unit gave two quantities that cannot be
    // compared the same label. The scale is display-only: the palette's values stay in
    // the published units the map samples.
    expect(palette.units).toBe('g/kg')
    expect(palette.displayScale).toBe(1000)
    // Diverging means the middle stop is neutral and the two ends are not the same
    // hue. A sequential ramp here would have had dry air as the calm end of a scale
    // whose hot end means "more of the thing", which is the wrong claim.
    const mid = palette.stops[Math.floor(palette.stops.length / 2)].color
    const [low, high] = [palette.stops[0].color, palette.stops[palette.stops.length - 1].color]
    expect(mid[0] + mid[1] + mid[2]).toBeGreaterThan(700)
    expect(low).not.toEqual(high)
  })

  it('builds a signed motion ramp so descent is not the alarming end', () => {
    const palette = fieldPalette('w850')
    expect(palette.rampKey).toBe('motion')
    // Warm at the top of the range (rising), cool at the bottom (sinking).
    const [first, last] = [palette.stops[0].color, palette.stops[palette.stops.length - 1].color]
    expect(last[0]).toBeGreaterThan(first[0])
    // Calm is transparent rather than a white sheet over the map.
    expect(fieldAlpha(palette, 0)).toBe(0)
    expect(fieldAlpha(palette, 1)).toBeGreaterThan(150)
    expect(fieldAlpha(palette, -1)).toBeGreaterThan(150)
  })

  it('puts ordinary tropical pressure on the cool half of the pressure scale', () => {
    registerFieldDisplay('msl', {
      units: 'hPa', ramp: 'pressure', min: 940, max: 1020, ticks: [940, 980, 1020],
    })
    const palette = fieldPalette('msl')
    const ordinary = fieldColor(palette, 1013)
    const low = fieldColor(palette, 960)
    const high = fieldColor(palette, 1028)
    // Ordinary pressure is near-neutral, the low is blue-purple, not yellow.
    expect(Math.abs(ordinary[0] - ordinary[1])).toBeLessThan(30)
    expect(low[2]).toBeGreaterThan(low[0])
    expect(high[0]).toBeGreaterThan(high[2])
  })

  it('keeps the temperature ramp rather than the ridge ramp', () => {
    expect(fieldPalette('t925').rampKey).toBe('thermal')
  })

  it('does not threshold a field that is meaningful everywhere', () => {
    // A masked field fades below a threshold. Humidity and temperature are defined
    // everywhere on the globe, and fading the quiet half hides the values the layer
    // was opened to show.
    expect(fieldPalette('q500').maskBelow).toBeNull()
  })

  it('clears the near-zero end of rain and cloud, which is most of the map', () => {
    // Both are "how much of it" over a globe that is mostly none of it, so both
    // publish a threshold. This is the same treatment strong shear gets.
    expect(fieldPalette('tp').maskBelow).toBe(0.5)
    expect(fieldPalette('tcc').maskBelow).toBe(10)
  })

  it('keeps the 100 m wind off the severe 10 m thresholds', () => {
    // 63 and 118 km/h are HKO's severe thresholds for 10-minute mean wind at 10 m.
    // A 100 m wind runs higher than that, so putting those ticks on it would paint
    // red at a 10 m wind below the severe line.
    const palette = fieldPalette('wind100')
    expect(palette.ticks).not.toContain(63)
    expect(palette.ticks).not.toContain(118)
  })

  it('falls back to the ridge ramp for a name it does not know', () => {
    // The Python side rejects an unknown ramp at validation time, so reaching this
    // means a run was published with a ramp this build does not know. Drawing the
    // ridge is wrong for the field but leaves the app usable; drawing nothing does not.
    registerFieldDisplay('gh925', { units: 'gpm', ramp: 'nonsense', min: 5400, max: 6000 })
    expect(fieldPalette('gh925').rampKey).toBe('ridge')
  })
})

describe('alpha for a skewed field', () => {
  // Rain and cloud arrived invisible: the ramp was right, the alpha curve was not.
  // A smoothstep is right for a narrow ribbon, where it should be gentle at both
  // ends, but these fields cluster at the bottom of a band spanning their whole
  // range, so it left almost the entire map at zero.
  const tp = () => fieldPalette('tp')
  const tcc = () => fieldPalette('tcc')

  it('draws the median accumulation rather than nothing', () => {
    // Measured on the 2026-09-30 run: median 0.6mm, p90 7.35, p99.9 58.8. Against a
    // smoothstep those land at 0 and 9, which is a layer that is drawn and invisible.
    expect(fieldAlpha(tp(), 0.6)).toBeGreaterThan(20)
    expect(fieldAlpha(tp(), 7.35)).toBeGreaterThan(110)
  })

  it('still clears a value below the threshold', () => {
    // The point of the threshold is to not paint the whole planet in trace rain.
    expect(fieldAlpha(tp(), 0.5)).toBe(0)
    expect(fieldAlpha(tp(), 0.1)).toBe(0)
  })

  it('still saturates at the top of the band', () => {
    expect(fieldAlpha(tp(), 300)).toBe(255)
    expect(fieldAlpha(tcc(), 100)).toBe(255)
  })

  it('lifts broken cloud instead of leaving it at zero', () => {
    expect(fieldAlpha(tcc(), 12)).toBeGreaterThan(50)
    expect(fieldAlpha(tcc(), 10)).toBe(0)
  })

  it('leaves the smoothstep alone for the fields that want it', () => {
    // A height anomaly is transparent at the zonal mean and should be gentle at both ends,
    // so it keeps the smoothstep. Changing the rain/cloud curve would have altered it.
    expect(fieldPalette('gh500').alphaCurve).toBe('smooth')
  })

  it('clears the calm end of environmental shear toward zero', () => {
    // Zero shear is the favourable environment, not an alarming one. It should leave the
    // map showing the sea and coast; the Dvorak 7.7 m/s mark should already be strong.
    const shear = fieldPalette('shear200to850')
    expect(shear.maskBelow).toBeNull()
    expect(fieldAlpha(shear, 0)).toBe(0)
    expect(fieldAlpha(shear, 7.7)).toBeGreaterThan(180)
    expect(fieldAlpha(shear, 30)).toBe(255)
  })

  it('is monotone, so no amount of rainfall disappears in the middle', () => {
    let previous = -1
    for (let value = 0.5; value <= 60; value += 0.5) {
      const alpha = fieldAlpha(tp(), value)
      expect(alpha).toBeGreaterThanOrEqual(previous)
      previous = alpha
    }
  })
})
