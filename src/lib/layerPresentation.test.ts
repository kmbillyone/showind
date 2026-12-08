import { describe, expect, it } from 'vitest'

import {
  LAYER_PRESENTATIONS,
  layerFamilyFor,
  layerPresentationFor,
} from './layerPresentation'

describe('how each layer family is drawn', () => {
  it('keeps the full particle field on ordinary forecast layers', () => {
    for (const key of ['wind', 'gh500', 'tp6h', 'sst', 'q925', 'storm-probability']) {
      const presentation = layerPresentationFor(key)
      expect(presentation.family).toBe('field')
      expect(presentation.particlesVisible).toBe(true)
      expect(presentation.particleDensityScale).toBe(1)
      expect(presentation.streamlines).toBe(false)
      expect(presentation.arrows).toBe(false)
    }
  })

  it('keeps the lighter particles and the arrows on the flow layers', () => {
    for (const key of ['div150', 'div200', 'div250', 'div850']) {
      const presentation = layerPresentationFor(key)
      expect(presentation.family).toBe('flow')
      expect(presentation.particlesVisible).toBe(true)
      expect(presentation.particleDensityScale).toBe(0.35)
      expect(presentation.streamlines).toBe(true)
      expect(presentation.arrows).toBe(true)
    }
  })

  it('keeps the half-density particles and the arrows on the steering layers', () => {
    for (const key of ['steer_lo', 'steer_mid', 'steer_deep']) {
      const presentation = layerPresentationFor(key)
      expect(presentation.family).toBe('steering')
      expect(presentation.particlesVisible).toBe(true)
      expect(presentation.particleDensityScale).toBe(0.5)
      expect(presentation.streamlines).toBe(true)
      expect(presentation.arrows).toBe(true)
    }
  })

  it('hides the overlay on observation and track layers', () => {
    for (const key of ['sat:himawari-ir', 'radar:best', 'forecast-tracks']) {
      expect(layerPresentationFor(key).family).toBe('observation')
      expect(layerPresentationFor(key).particlesVisible).toBe(false)
    }
    expect(layerPresentationFor('gh500', true).family).toBe('observation')
    expect(layerPresentationFor(null).particlesVisible).toBe(false)
  })

  it('keeps the family table internally consistent', () => {
    // A missing family would make a layer fall back to a default that nobody chose.
    for (const family of ['field', 'flow', 'steering', 'observation'] as const) {
      const presentation = LAYER_PRESENTATIONS[family]
      expect(presentation.family).toBe(family)
      expect(presentation.streamlines || !presentation.arrows).toBe(true)
      expect(presentation.particleDensityScale).toBeGreaterThanOrEqual(0)
      expect(presentation.particleDensityScale).toBeLessThanOrEqual(1)
    }
    expect(layerFamilyFor('div200')).toBe('flow')
    expect(layerFamilyFor('steer_deep')).toBe('steering')
  })
})
