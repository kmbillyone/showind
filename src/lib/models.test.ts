import { describe, expect, it } from 'vitest'

import {
  fallbackFieldModels,
  isModelAgnosticLayer,
  layerFields,
  modelSupportsLayer,
  modelsForLayer,
} from './models'

const byId = (id: string) => fallbackFieldModels().find((model) => model.id === id)!

describe('field model capabilities', () => {
  it('offers AIFS for every layer, including synthetic ones', () => {
    const aifs = byId('aifs')
    expect(modelSupportsLayer(aifs, 'wind')).toBe(true)
    expect(modelSupportsLayer(aifs, 'msl')).toBe(true)
    expect(modelSupportsLayer(aifs, 'gh500')).toBe(true)
    expect(modelSupportsLayer(aifs, 'steer_mid')).toBe(true)
    expect(modelSupportsLayer(aifs, 'div200')).toBe(true)
    expect(modelSupportsLayer(aifs, 'div850')).toBe(true)
  })

  it('offers AIGFS for every field it publishes, including pressure levels', () => {
    const aigfs = byId('aigfs')
    expect(modelSupportsLayer(aigfs, 'wind')).toBe(true)
    expect(modelSupportsLayer(aigfs, 'msl')).toBe(true)
    expect(modelSupportsLayer(aigfs, 'tp')).toBe(true)
    expect(modelSupportsLayer(aigfs, 'tp6h')).toBe(true)
    expect(modelSupportsLayer(aigfs, '2t')).toBe(true)
    expect(modelSupportsLayer(aigfs, 'gh500')).toBe(true)
    expect(modelSupportsLayer(aigfs, 't850')).toBe(true)
    expect(modelSupportsLayer(aigfs, 'q700')).toBe(true)
    expect(modelSupportsLayer(aigfs, 'w500')).toBe(true)
    expect(modelSupportsLayer(aigfs, 'sst')).toBe(false)
    expect(modelSupportsLayer(aigfs, 'div200')).toBe(false)
    expect(layerFields('div200')).toBeNull()
  })

  it('offers the derived layers the AIGFS trial publishes', () => {
    const aigfs = byId('aigfs')
    expect(modelSupportsLayer(aigfs, 'steer_mid')).toBe(true)
    expect(modelSupportsLayer(aigfs, 'shear200to850')).toBe(true)
    expect(modelSupportsLayer(aigfs, 'shear850to925')).toBe(true)
  })

  it('does not lend AIFS the extra layers introduced by the full AIGFS trial', () => {
    const aifs = byId('aifs')
    expect(modelSupportsLayer(aifs, 'gh925')).toBe(false)
    expect(modelSupportsLayer(aifs, 't500')).toBe(false)
    expect(modelSupportsLayer(aifs, 'u200')).toBe(false)
    expect(modelSupportsLayer(aifs, 'gh500')).toBe(true)
  })

  it('returns both models for wind and height', () => {
    const models = fallbackFieldModels()
    expect(modelsForLayer(models, 'wind').map((model) => model.id)).toEqual([
      'aifs',
      'aigfs',
    ])
    expect(modelsForLayer(models, 'gh500').map((model) => model.id)).toEqual([
      'aifs',
      'aigfs',
    ])
    expect(modelsForLayer(models, 'steer_mid').map((model) => model.id)).toEqual([
      'aifs',
      'aigfs',
    ])
    expect(modelsForLayer(models, 'gh925').map((model) => model.id)).toEqual([
      'aigfs',
    ])
    expect(modelsForLayer(models, 't500').map((model) => model.id)).toEqual([
      'aigfs',
    ])
  })

  it('treats probability as model-agnostic rather than model-unavailable', () => {
    expect(isModelAgnosticLayer('storm-probability')).toBe(true)
    expect(isModelAgnosticLayer('strikeProbability')).toBe(true)
    expect(isModelAgnosticLayer('forecastTracks')).toBe(true)
    expect(layerFields('storm-probability')).toBeNull()
    expect(layerFields('strikeProbability')).toBeNull()
    expect(modelsForLayer(fallbackFieldModels(), 'storm-probability')).toEqual([])
    expect(modelsForLayer(fallbackFieldModels(), 'strikeProbability')).toEqual([])
  })
})
