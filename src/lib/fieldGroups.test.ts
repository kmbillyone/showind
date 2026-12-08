import { describe, expect, it } from 'vitest'
import { FIELD_GROUPS, fieldDisplayName, fieldGroupFor } from './fieldGroups'
import { translate, type Language } from './i18n'
import { fieldPalettes, registerFieldDisplay } from './windHeatmap'

// The group predicates read the global palette registry, and a test has no manifest to
// populate it. Registering the two surface fields is what the app does when it reads a
// run, and it lets the SST membership assertion use the same lookup the picker uses.
registerFieldDisplay('msl', { min: 950, max: 1030, ramp: 'sequential' })
registerFieldDisplay('sst', { min: 0, max: 35, ramp: 'thermal' })

const t =
  (language: Language) =>
  (key: string, params?: Record<string, string | number>): string =>
    translate(language, key, params)

describe('the layer picker vocabulary', () => {
  it('names the probability group and its ensemble product', () => {
    expect(translate('en', 'group.ensemble')).toBe('Forecast tracks')
    expect(translate('zh-Hant', 'group.ensemble')).toBe('預報路徑')
    expect(translate('en', 'field.strikeProbability')).toBe(
      'AIFS ensemble track probability',
    )
    expect(translate('zh-Hant', 'field.strikeProbability')).toBe('AIFS 集合路徑概率')
  })

  it('names the shear family for the environmental calculation it shows', () => {
    expect(translate('en', 'group.shear')).toBe('Vertical wind shear')
    expect(translate('zh-Hant', 'group.shear')).toBe('垂直風切變')
  })

  it('splits the flow layers into upper and low groups with short level names', () => {
    expect(translate('en', 'group.outflowHigh')).toBe('Upper-level outflow')
    expect(translate('zh-Hant', 'group.outflowHigh')).toBe('高層外流')
    expect(translate('en', 'group.inflowLow')).toBe('Low-level inflow')
    expect(translate('zh-Hant', 'group.inflowLow')).toBe('低層流入')
    expect(translate('en', 'field.div200')).toBe('200 hPa')
    expect(translate('zh-Hant', 'field.div850')).toBe('850 百帕')
  })

  it('uses short family names for the surface groups', () => {
    expect(translate('en', 'group.wind')).toBe('Wind')
    expect(translate('zh-Hant', 'group.wind')).toBe('風速')
    expect(translate('en', 'group.pressure')).toBe('Pressure')
    expect(translate('zh-Hant', 'group.pressure')).toBe('氣壓')
  })

  it('does not repeat the steering group inside its items', () => {
    expect(translate('en', 'field.steer_lo')).toBe('Low - 850-700 hPa')
    expect(translate('zh-Hant', 'field.steer_lo')).toBe('低層 - 850-700百帕')
  })
})

describe('fieldDisplayName', () => {
  it('shows the group and the item for a grouped field', () => {
    expect(fieldDisplayName('storm-probability', t('en'))).toBe(
      'Forecast tracks (AIFS ensemble track probability)',
    )
    expect(fieldDisplayName('storm-probability', t('zh-Hant'))).toBe(
      '預報路徑（AIFS 集合路徑概率）',
    )
    expect(fieldDisplayName('steer_lo', t('en'))).toBe(
      'Steering flow (Low - 850-700 hPa)',
    )
    expect(fieldDisplayName('gh500', t('zh-Hant'))).toBe('位勢高度（500 百帕）')
  })

  it('files sea surface temperature under temperature', () => {
    expect(fieldGroupFor('sst')?.key).toBe('temperature')
    expect(fieldDisplayName('sst', t('en'))).toBe('Temperature (Sea surface temperature)')
    expect(fieldDisplayName('sst', t('zh-Hant'))).toBe('溫度（海面溫度）')
  })

  it('shows a standalone field by its own name, without parentheses', () => {
    expect(fieldDisplayName('wind', t('en'))).toBe('10 m wind')
    expect(fieldDisplayName('wind', t('zh-Hant'))).toBe('10 米風速')
    expect(fieldDisplayName('msl', t('en'))).toBe('Mean sea level pressure')
    expect(fieldDisplayName('msl', t('zh-Hant'))).toBe('海平面氣壓')
  })
})

describe('the layer group order', () => {
  it('puts the probability last, where a reader reaches for it after a storm', () => {
    expect(FIELD_GROUPS[FIELD_GROUPS.length - 1].key).toBe('ensemble')
  })

  it('marks the single-field groups standalone', () => {
    const standalone = FIELD_GROUPS.filter((group) => group.standalone).map((group) => group.key)
    expect(standalone).toEqual(['wind', 'pressure'])
  })

  it('finds the group a key belongs to', () => {
    expect(fieldGroupFor('steer_mid')?.key).toBe('steering')
    expect(fieldGroupFor('storm-probability')?.key).toBe('ensemble')
    expect(fieldGroupFor('wind')?.key).toBe('wind')
    expect(fieldGroupFor('sst')?.key).toBe('temperature')
    expect(fieldGroupFor('div200')?.key).toBe('outflowHigh')
    expect(fieldGroupFor('div850')?.key).toBe('inflowLow')
    expect(fieldDisplayName('div200', t('en'))).toBe(
      'Upper-level outflow (200 hPa)',
    )
    expect(fieldDisplayName('div850', t('zh-Hant'))).toBe('低層流入（850 百帕）')
  })

  it('stacks the two flow groups in one picker column', () => {
    const high = FIELD_GROUPS.find((group) => group.key === 'outflowHigh')
    const low = FIELD_GROUPS.find((group) => group.key === 'inflowLow')
    expect(high?.column).toBe('outflow')
    expect(low?.column).toBe('outflow')
    expect(high?.members(fieldPalettes()).map((palette) => palette.key)).toEqual([
      'div200',
      'div250',
      'div150',
    ])
    expect(low?.members(fieldPalettes()).map((palette) => palette.key)).toEqual(['div850'])
  })
})
