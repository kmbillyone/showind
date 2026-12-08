import { describe, expect, it } from 'vitest'

import { categoryLabel } from './hkoCategory'

describe('category labels', () => {
  it('names an official extratropical cyclone by its phase, not as a low', () => {
    expect(categoryLabel('extratropical', 'zh-Hant')).toBe('溫帶氣旋')
    expect(categoryLabel('extratropical', 'en')).toBe('Extratropical Cyclone')
  })
})
