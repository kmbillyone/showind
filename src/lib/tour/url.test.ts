import { describe, expect, it } from 'vitest'
import { clampTourSlide, clearTourRequest, readTourRequest, writeTourRequest } from './url'

describe('tour URL', () => {
  it('reads a storm and slide while leaving unrelated parameters alone', () => {
    expect(readTourRequest('?lang=zh-Hant&tour=07L&slide=3')).toEqual({
      stormId: '07L',
      slide: 3,
    })
  })

  it('treats a missing or malformed slide as the first slide', () => {
    expect(readTourRequest('?tour=07L')).toEqual({ stormId: '07L', slide: null })
    expect(readTourRequest('?tour=07L&slide=abc')).toEqual({ stormId: '07L', slide: null })
    expect(clampTourSlide(null, 6)).toBe(1)
    expect(clampTourSlide(Number.NaN, 6)).toBe(1)
  })

  it('writes and clears only the tour parameters', () => {
    const written = writeTourRequest('?lang=en&theme=dark', '07L', 4)
    expect(written).toContain('lang=en')
    expect(written).toContain('theme=dark')
    expect(written).toContain('tour=07L')
    expect(written).toContain('slide=4')
    const cleared = clearTourRequest(written)
    expect(cleared).toBe('?lang=en&theme=dark')
  })

  it('clamps out-of-range slides to the existing tour', () => {
    expect(clampTourSlide(-3, 5)).toBe(1)
    expect(clampTourSlide(99, 5)).toBe(5)
    expect(clampTourSlide(2.6, 5)).toBe(3)
    expect(clampTourSlide(1, 0)).toBe(0)
  })
})
