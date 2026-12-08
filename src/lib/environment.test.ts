import { describe, expect, it } from 'vitest'
import {
  environmentForStorm,
  isEnvironmentDocument,
  tourEnvironment,
  type EnvironmentDocument,
} from './environment'

const base = {
  schemaVersion: 2,
  status: 'ok',
  runTime: '2026-10-31T00:00:00Z',
  storm: { id: '37W', name: 'In-fa' },
  steps: [
    {
      step: 1,
      offsetHours: 6,
      validTime: '2026-10-31T06:00:00Z',
      latitude: 23.2,
      longitude: 143.7,
      headingDeg: 29,
      speedKmh: 10.6,
    },
  ],
  causes: [
    {
      step: 1,
      offsetHours: 6,
      shear_state: 'low',
      shear_trend: 'steady',
      sst_state: 'warm',
      sst_trend: 'steady',
      moisture_state: 'ample',
      moisture_trend: 'steady',
      midlevel_state: 'not_dry',
      midlevel_trend: 'steady',
      land_state: 'at_sea',
    },
  ],
  result: {
    key_steps: [{ step: 1, role: 'start', why: 'baseline' }],
  },
  segments: [
    {
      fromStep: 1,
      toStep: 1,
      fromOffsetHours: 6,
      toOffsetHours: 6,
      heading: 'N',
      trackFactors: ['ridge_north_of_storm'],
      intensityFactors: ['shear_low'],
      intensityEnvironment: 'favourable',
      confidence: 'high',
      textZh: '風暴向北移動。',
      textEn: 'The storm moves north.',
    },
  ],
  summary: { 'zh-Hant': '整體。', en: 'Overview.' },
}

const documentOf = (value: unknown): EnvironmentDocument => {
  expect(isEnvironmentDocument(value)).toBe(true)
  return value as EnvironmentDocument
}

describe('environment document', () => {
  it('normalises schema-2 steps, segments and causes', () => {
    const document = documentOf(structuredClone(base))
    expect(document.steps[0].offsetHours).toBe(6)
    expect(document.segments[0].trackFactors).toEqual(['ridge_north_of_storm'])
    expect(document.causes[0].shearState).toBe('low')
    expect(document.keySteps[0].role).toBe('start')
  })

  it('normalises schema-1 fields and accepts the result', () => {
    const value = structuredClone(base) as Record<string, unknown>
    value.schemaVersion = 1
    delete value.causes
    const document = documentOf(value)
    expect(document.causes).toEqual([])
    expect(document.segments[0].textZh).toBe('風暴向北移動。')
  })

  it('normalises an optional flow table', () => {
    const value = structuredClone(base) as Record<string, unknown>
    value.flow = [{
      step: 1,
      offset_hours: 6,
      upper_state: 'present',
      upper_direction: 'poleward-west',
      upper_channels: 1,
      upper_breadth: 'broad',
      upper_trend: 'steady',
      lower_state: 'weak',
      lower_direction: null,
      lower_channels: 1,
      lower_breadth: 'narrow',
      lower_trend: 'steady',
      channel: 'partial',
      channel_trend: 'steady',
      env_speed_ms: 12,
      env_direction: 'NW',
      env_component: 'easterly',
      env_alignment: 'aligned',
      shear_relation: 'cross',
    }]
    const document = documentOf(value)
    expect(document.flow?.[0].upperState).toBe('present')
    expect(document.flow?.[0].upperDirection).toBe('poleward-west')
    expect(document.flow?.[0].channel).toBe('partial')
  })

  it('matches only the storm the document describes', () => {
    const document = documentOf(structuredClone(base))
    expect(environmentForStorm(document, '37W')).not.toBeNull()
    expect(environmentForStorm(document, '07L')).toBeNull()
  })

  it('does not allow a needs-review document to drive the tour', () => {
    const value = structuredClone(base)
    value.status = 'needs_review'
    expect(tourEnvironment(documentOf(value))).toBeNull()
  })

  it('rejects a document with no steps', () => {
    const value = structuredClone(base) as Record<string, unknown>
    value.steps = []
    expect(isEnvironmentDocument(value)).toBe(false)
  })
})
