import { describe, expect, it } from 'vitest'

import { FIELD_GROUPS } from './fieldGroups'
import { LANGUAGES, translate } from './i18n'
import { LAYER_CATEGORIES, layerCategoryForGroup } from './layerCategories'

// Satellite and radar are extra groups rather than field palettes, so they are not in
// FIELD_GROUPS. The forecast-track group is an extra overlay on the ensemble field group
// and deliberately shares its key.
const EXTRA_GROUP_KEYS = ['satellite', 'radar']

describe('the layer picker categories', () => {
  it('assigns every layer group to exactly one category', () => {
    const expected = [
      ...FIELD_GROUPS.map((group) => group.key),
      ...EXTRA_GROUP_KEYS,
    ]
    const assigned = LAYER_CATEGORIES.flatMap((category) => category.groupKeys)

    expect(new Set(assigned).size).toBe(assigned.length)
    expect(new Set(assigned)).toEqual(new Set(expected))
  })

  it('keeps the category and group order the menu relies on', () => {
    expect(LAYER_CATEGORIES.map((category) => category.key)).toEqual([
      'storm',
      'steering',
      'intensity',
      'observations',
      'spread',
    ])

    expect(layerCategoryForGroup('satellite').key).toBe('observations')
    expect(layerCategoryForGroup('radar').key).toBe('observations')
    expect(layerCategoryForGroup('shear').key).toBe('intensity')
    expect(layerCategoryForGroup('outflowHigh').key).toBe('intensity')
    expect(layerCategoryForGroup('inflowLow').key).toBe('intensity')
    expect(layerCategoryForGroup('humidity').key).toBe('intensity')
    expect(layerCategoryForGroup('temperature').key).toBe('intensity')
    expect(layerCategoryForGroup('verticalMotion').key).toBe('intensity')
    expect(layerCategoryForGroup('steering').key).toBe('steering')
    expect(layerCategoryForGroup('height').key).toBe('steering')
    expect(layerCategoryForGroup('pressure').key).toBe('steering')
    expect(layerCategoryForGroup('wind').key).toBe('storm')
    expect(layerCategoryForGroup('rain').key).toBe('storm')
    expect(layerCategoryForGroup('cloud').key).toBe('storm')
    expect(layerCategoryForGroup('ensemble').key).toBe('spread')

    expect(
      LAYER_CATEGORIES.find((category) => category.key === 'intensity')?.groupKeys,
    ).toEqual([
      'shear',
      'outflowHigh',
      'inflowLow',
      'humidity',
      'temperature',
      'verticalMotion',
    ])
  })

  it('has full labels, short labels and descriptions in both languages', () => {
    for (const category of LAYER_CATEGORIES) {
      for (const language of LANGUAGES) {
        expect(translate(language, category.labelKey), `${category.key}.${language}`).toBeTruthy()
        expect(
          translate(language, category.shortLabelKey),
          `${category.key}.short.${language}`,
        ).toBeTruthy()
        expect(
          translate(language, category.descriptionKey),
          `${category.key}.description.${language}`,
        ).toBeTruthy()
      }
    }
  })
})
