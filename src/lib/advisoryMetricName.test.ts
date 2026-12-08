import { describe, expect, it } from 'vitest'
import { metricName } from './metricName'
import { ADVISORY_METRIC_LABELS_ZH } from './i18n'

describe('metricName', () => {
  it('uses the Chinese name for a Traditional Chinese reader', () => {
    expect(metricName('seaSurfaceTemperature', 'Sea surface temperature', 'zh-Hant')).toBe(
      ADVISORY_METRIC_LABELS_ZH.seaSurfaceTemperature,
    )
  })

  it('never answers in Chinese to an English reader', () => {
    // The regression that matters: English used to come out of a second table in the
    // interface strings, and moving it to the packet made it possible to hand back the
    // Chinese name by accident.
    expect(metricName('seaSurfaceTemperature', 'Sea surface temperature', 'en')).toBe(
      'Sea surface temperature',
    )
  })

  it('falls back to the packet label rather than to a raw metric key', () => {
    // A metric with no Chinese name must not put "seaSurfaceTemperature" on screen for a
    // Traditional Chinese reader.
    expect(metricName('someNewMetric', 'Some new metric', 'zh-Hant')).toBe('Some new metric')
  })

  it('leaves every Chinese name distinct from its own key', () => {
    for (const [key, value] of Object.entries(ADVISORY_METRIC_LABELS_ZH)) {
      expect(value, key).not.toBe(key)
      expect(value.trim(), key).not.toBe('')
    }
  })
})
