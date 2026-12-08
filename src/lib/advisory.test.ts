// Which advisory step answers for an hour on a continuous timeline.
//
// An advisory is written for the run's base and forecast steps. The playhead is not: the
// slider moves in tenths and playback advances by tenths, so most hours a reader visits are
// between two steps and have no advisory of their own. Both the text and the issue time are
// resolved from one search here, because when they each did their own the panel described
// two different steps at the same moment -- the body from the nearest, the issue time from
// nothing at all.

import { describe, expect, it } from 'vitest'

import { advisoryAt, advisoryReport, advisoryStepAt, advisoryVisibleParts, isAdvisory } from './advisory'
import type { Advisory } from './advisory'

const step = (offsetHours: number) => ({
  offsetHours,
  source: 'forecast',
  translations: {
    en: {
      locale: 'en',
      text: `text at +${offsetHours}`,
      drivers: {},
      slots: [],
      suppressed: [],
      issuedLocal: `issued +${offsetHours}`,
    },
  },
})

const advisory: Advisory = {
  status: 'ok',
  locales: ['en'],
  storm: {
    nameEn: 'SURIGAE',
    nameZh: '舒力基',
    internationalNumber: '2641',
    nearestKm: 34,
    matched: true,
  },
  observationErrors: [],
  // The run's own steps, six-hourly from the base step.
  steps: [0, 6, 12, 18, 24].map(step),
}

describe('advisoryStepAt', () => {
  it('uses the step itself when the hour is one', () => {
    expect(advisoryStepAt(advisory, 12)?.offsetHours).toBe(12)
    expect(advisoryStepAt(advisory, 0)?.offsetHours).toBe(0)
  })

  it('resolves an hour between two steps to the nearer one', () => {
    // The playhead is routinely between steps, so most of the run has no advisory of its
    // own. Half a step is the ceiling on the disagreement: three hours on a six-hourly run.
    expect(advisoryStepAt(advisory, 1)?.offsetHours).toBe(0)
    expect(advisoryStepAt(advisory, 5)?.offsetHours).toBe(6)
    expect(advisoryStepAt(advisory, 8.9)?.offsetHours).toBe(6)
    expect(advisoryStepAt(advisory, 9.1)?.offsetHours).toBe(12)
    expect(advisoryStepAt(advisory, 17)?.offsetHours).toBe(18)
  })

  it('clamps to the ends rather than to some step in the middle', () => {
    expect(advisoryStepAt(advisory, -6)?.offsetHours).toBe(0)
    expect(advisoryStepAt(advisory, 96)?.offsetHours).toBe(24)
  })

  it('answers null when the advisory has no steps at all', () => {
    const empty = { ...advisory, steps: [] }
    expect(advisoryStepAt(empty, 12)).toBeNull()
    expect(advisoryAt(empty, 12, 'en')).toBeNull()
  })
})

describe('advisoryAt', () => {
  it('renders the text of the step it resolved', () => {
    expect(advisoryAt(advisory, 12, 'en')?.text).toBe('text at +12')
    // The same step the issue time is read from, so the two cannot disagree.
    expect(advisoryAt(advisory, 9.1, 'en')?.text).toBe('text at +12')
    expect(advisoryStepAt(advisory, 9.1)?.translations.en.issuedLocal).toBe('issued +12')
  })

  it('falls back to the advisory\u2019s own locale when the reader\u2019s has none', () => {
    const chinese: Advisory = {
      ...advisory,
      locales: ['zh-Hant'],
      steps: advisory.steps!.map((entry) => ({
        ...entry,
        translations: { 'zh-Hant': { ...entry.translations.en, locale: 'zh-Hant' } },
      })),
    }
    expect(advisoryAt(chinese, 6, 'en')?.locale).toBe('zh-Hant')
  })
})

describe('advisoryReport', () => {
  const rendered = (locale: string) => ({
    locale,
    text: `run text in ${locale}`,
    drivers: {},
    slots: [],
    suppressed: [],
    issuedLocal: '2026-10-18 14:00',
  })

  const runLevel: Advisory = {
    ...advisory,
    steps: undefined,
    report: { en: rendered('en'), 'zh-Hant': rendered('zh-Hant') },
  }

  it('returns the one document written for the run, whatever the hour', () => {
    expect(advisoryReport(runLevel, 'en')?.text).toBe('run text in en')
    expect(advisoryReport(runLevel, 'en')?.issuedLocal).toBe('2026-10-18 14:00')
  })

  it('falls back to a locale the run does carry', () => {
    expect(advisoryReport(runLevel, 'ja')?.locale).toBe('en')
  })

  it('is null for a packet that carries only the older per-step entries', () => {
    expect(advisoryReport(advisory, 'en')).toBeNull()
  })
})

describe('advisoryVisibleParts', () => {
  const part = (id: string, text = id) => ({ id, kind: 'text', text, influence: 0 })

  it('shows only the combined summary when a section still carries old segment parts', () => {
    const section = {
      id: 'track',
      text: 'summary segment one segment two',
      parts: [
        part('environment_summary', 'summary'),
        part('environment_segment_1', 'segment one'),
        part('environment_segment_2', 'segment two'),
      ],
    }
    expect(advisoryVisibleParts(section).map((entry) => entry.id)).toEqual([
      'environment_summary',
    ])
  })

  it('keeps every part of a section that has no combined summary', () => {
    const section = {
      id: 'track',
      text: 'one two',
      parts: [part('one'), part('two')],
    }
    expect(advisoryVisibleParts(section).map((entry) => entry.id)).toEqual(['one', 'two'])
  })
})

describe('isAdvisory', () => {
  it('accepts a run-level report with no steps', () => {
    const runLevel: Advisory = {
      ...advisory,
      steps: undefined,
      report: {
        en: { locale: 'en', text: 'run text', drivers: {}, slots: [], suppressed: [] },
      },
    }
    expect(isAdvisory(runLevel)).toBe(true)
  })

  it('still accepts an older packet that carries steps', () => {
    expect(isAdvisory(advisory)).toBe(true)
  })

  it('rejects a status with neither form to render', () => {
    expect(
      isAdvisory({
        status: 'unavailable',
        locales: [],
        storm: {},
        observationErrors: [],
      }),
    ).toBe(false)
  })
})
