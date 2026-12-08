import { describe, expect, it } from 'vitest'

import {
  chooseRulerStep,
  formatRulerLatitude,
  formatRulerLongitude,
  normalizeRulerLongitude,
  rulerValues,
  safeRulerFrame,
} from './edgeRuler'

describe('the desktop edge ruler', () => {
  it('chooses a step that leaves a readable gap', () => {
    expect(chooseRulerStep(10)).toBe(10)
    expect(chooseRulerStep(40)).toBe(5)
    expect(chooseRulerStep(200)).toBe(0.5)
  })

  it('formats longitudes compactly and wraps across the dateline', () => {
    expect(formatRulerLongitude(120)).toBe('120°E')
    expect(formatRulerLongitude(-120)).toBe('120°W')
    expect(formatRulerLongitude(0)).toBe('0°')
    expect(formatRulerLongitude(180)).toBe('180°')
    expect(normalizeRulerLongitude(190)).toBe(-170)
  })

  it('formats latitudes without an unnecessary decimal', () => {
    expect(formatRulerLatitude(20)).toBe('20°N')
    expect(formatRulerLatitude(-20)).toBe('20°S')
    expect(formatRulerLatitude(0)).toBe('0°')
    expect(formatRulerLatitude(20.5)).toBe('20.5°N')
  })

  it('does not emit a tick outside the requested range', () => {
    expect(rulerValues(116.2, 128.8, 5)).toEqual([120, 125])
  })

  it('keeps the top ruler below the title and the right ruler clear of the panel', () => {
    const frame = safeRulerFrame(1440, 900, {
      titleBottom: 46,
      panelLeft: 1076,
      bottomTop: 790,
    })
    expect(frame.top).toBe(0)
    expect(frame.right).toBe(1070)
    expect(frame.bottom).toBe(780)
    expect(frame.left).toBe(0)
  })

  it('uses the full width when the advisory is closed', () => {
    const frame = safeRulerFrame(1440, 900, { titleBottom: 46, panelLeft: null, bottomTop: null })
    expect(frame.right).toBe(1434)
    expect(frame.bottom).toBe(890)
  })
})
