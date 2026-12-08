// Every field a run can publish has to reach an article.
//
// This exists because the lookup used to be an exact key against a table of quantity names,
// and the two had nothing to do with each other: a run publishes `msl`, `gh500`, `t850`,
// `q850`, `shear200to850`, `prate` and `tcc`, and the table held `pressure`, `height`,
// `temperature`, `humidity`, `shear`, `rain` and `cloud`. Five keys resolved and the rest of
// the layer menu opened nothing at all. A pattern-based resolver fixes the symptom; this is
// what stops the model gaining a level and quietly reintroducing it.

import { describe, expect, it } from 'vitest'

import {
  LAYER_ARTICLE_KEYS,
  LAYER_GROUPS,
  hasLayerArticle,
  layerArticle,
  layerGroupIntro,
  layerHoverSummary,
} from './layers'
import { LANGUAGES } from '../lib/i18n'
import { LAYER_HOVER_SUMMARIES } from './layerHoverSummaries'

/**
 * The field names the pipeline publishes, from `pipeline/archive.py`'s CHEAP_FIELDS and
 * FULL_FIELDS, plus the frontend's own synthetic keys. Copied rather than imported because
 * that module is Python and this is a test about a mapping, not about the pipeline.
 */
const CHEAP_FIELDS = [
  'msl', 'gh925', 'gh850', 'gh500', 't925', 't850', '2t', 'skt', '2d',
  '10u', '10v', '100u', '100v', 'tcc', 'prate',
]

const FULL_ONLY_FIELDS = [
  'gh300', 'gh250', 'gh700', 'gh200',
  'q925', 'q700', 'q500',
  't700', 't500', 't300', 't250',
  'w925', 'w700', 'w500',
]

const DERIVED_FIELDS = ['shear200to850', 'shear200to500', 'shear850to925', 'sst']

const SYNTHETIC_FIELDS = ['wind', 'steer_lo', 'steer_mid', 'steer_deep']

/** The extra keys the picker offers, which are not in the pipeline's cheap/full lists. */
const PICKER_FIELDS = ['tp', 'cp', 'tp6h', 'cp6h', 'tcw', 'lcc', 'mcc', 'hcc']

const PUBLISHED = [
  ...CHEAP_FIELDS,
  ...FULL_ONLY_FIELDS,
  ...DERIVED_FIELDS,
  ...SYNTHETIC_FIELDS,
  ...PICKER_FIELDS,
]

describe('every published field reaches an article', () => {
  it('resolves, including vertical velocity and every picker-only key', () => {
    const unresolved = PUBLISHED.filter((key) => !hasLayerArticle(key))
    expect(
      unresolved,
      'these fields can be selected but lead nowhere. Add a rule, or add an article.',
    ).toEqual([])
  })

  it('has an article in both languages for everything it claims to cover', () => {
    for (const key of PUBLISHED.filter(hasLayerArticle)) {
      expect(layerArticle(key, 'en')?.title, `${key} has no English article`).toBeTruthy()
      expect(layerArticle(key, 'zh-Hant')?.title, `${key} has no Chinese article`).toBeTruthy()
    }
  })

  it('covers vertical velocity, which used to be the one deliberate gap', () => {
    expect(layerArticle('w850', 'en')?.title).toMatch(/vertical motion/i)
    expect(layerArticle('w850', 'zh-Hant')?.title).toBe('垂直運動')
  })
})

describe('the articles say how each layer relates to a cyclone', () => {
  it('gives every article the fields the dialog renders', () => {
    for (const language of LANGUAGES) {
      for (const key of LAYER_ARTICLE_KEYS) {
        const article = layerArticle(key, language)
        expect(article, `${key}.${language} is missing`).toBeDefined()
        expect(article?.title.trim().length, `${key}.${language}.title`).toBeGreaterThan(1)
        for (const field of ['what', 'when', 'lookFor'] as const) {
          expect(article?.[field]?.trim().length ?? 0, `${key}.${language}.${field}`).toBeGreaterThan(
            40,
          )
        }
        expect(layerGroupIntro(article!.group, language).trim().length, `${key}.${language}.intro`)
          .toBeGreaterThan(40)
      }
    }
  })

  it('places every article in a family the menu can render', () => {
    const groups = new Set(LAYER_GROUPS.map((group) => group.key))
    for (const key of LAYER_ARTICLE_KEYS) {
      const article = layerArticle(key, 'en')
      expect(article, `${key} has no article`).toBeDefined()
      expect(groups.has(article!.group), `${key} names group ${article!.group}`).toBe(true)
    }
  })

  it('serves one steering article for all three bands', () => {
    for (const key of ['steer_lo', 'steer_mid', 'steer_deep']) {
      const article = layerArticle(key, 'en')
      expect(article?.group).toBe('steering')
      expect(article?.title).toBe('Steering flow')
    }
    // The introduction is where the three depths are explained, so the reader meets the
    // relationship between the bands and the vortex before the article's own detail.
    const intro = layerGroupIntro('steering', 'en')
    for (const depth of ['850\u2013700', '850\u2013500', '850\u2013200']) {
      expect(intro).toContain(depth)
    }
  })
})

describe('the resolver does not guess', () => {
  it('sends a cloud layer to the cloud article and a temperature level to temperature', () => {
    // `t` is a temperature level and `tcc` is total cloud cover. A loose prefix rule for `t`
    // would answer a reader reading cloud cover that it is looking at temperature.
    expect(layerArticle('tcc', 'en')?.title).toMatch(/cloud/i)
    expect(layerArticle('hcc', 'en')?.title).toMatch(/cloud/i)
    expect(layerArticle('t850', 'en')?.title).toMatch(/temperature/i)
  })

  it('sends mean sea level pressure to the pressure article', () => {
    // Filed as `pressure` in the table while the published field is `msl`, which is the
    // single key most readers will want.
    expect(layerArticle('msl', 'en')?.title).toMatch(/pressure/i)
  })

  it('sends the rain windows to the rainfall article', () => {
    for (const key of ['prate', 'tp', 'cp', 'tp6h', 'cp6h']) {
      expect(layerArticle(key, 'en')?.title).toMatch(/rainfall/i)
    }
  })

  it('sends every satellite product to the satellite article', () => {
    for (const key of ['satellite', 'sat:himawari-ir', 'sat:goes-east-geocolor']) {
      expect(layerArticle(key, 'en')?.title).toMatch(/satellite imagery/i)
      expect(layerArticle(key, 'zh-Hant')?.title).toBe('衛星影像')
    }
  })

  it('sends every radar product to the radar article', () => {
    for (const key of ['radar', 'radar:rainviewer-nwp', 'radar:hko-radar-256']) {
      expect(layerArticle(key, 'en')?.title).toMatch(/radar/i)
      expect(layerArticle(key, 'zh-Hant')?.title).toBe('雷達')
    }
  })

  it('uses the long-form satellite article for the Chinese body', () => {
    expect(layerArticle('satellite', 'zh-Hant')?.body).toContain('## 一覽')
    expect(layerArticle('satellite', 'zh-Hant')?.body).toContain('NASA GIBS')
  })

  it('uses the long-form radar article for the Chinese body', () => {
    expect(layerArticle('radar', 'zh-Hant')?.body).toContain('## 一覽')
    expect(layerArticle('radar', 'zh-Hant')?.body).toContain('香港天文台')
    expect(layerArticle('radar', 'zh-Hant')?.body).toContain('3 公里高度')
  })

  it('says nothing for a key it does not recognise', () => {
    expect(layerArticle('not_a_field', 'en')).toBeUndefined()
    expect(hasLayerArticle('not_a_field')).toBe(false)
  })

  it('falls back to a family summary where a layer has no exact sentence', () => {
    for (const key of [...LAYER_ARTICLE_KEYS, 'forecast-tracks']) {
      for (const language of LANGUAGES) {
        expect(
          layerHoverSummary(key, language).trim(),
          `${key}.${language}`,
        ).not.toBe('')
      }
    }

    // gh200 is a published level but not in this run's picker, so it falls back to the
    // height family rather than losing its hover card.
    expect(LAYER_HOVER_SUMMARIES.gh200).toBeUndefined()
    expect(layerHoverSummary('gh200', 'en')).toBe(
      layerHoverSummary('height', 'en'),
    )
  })

  it('gives every menu layer its own hover sentence in both languages', () => {
    const entries = Object.entries(LAYER_HOVER_SUMMARIES)
    expect(entries).toHaveLength(52)

    for (const [key, summary] of entries) {
      for (const language of LANGUAGES) {
        expect(summary[language].trim(), `${key}.${language}`).not.toBe('')
      }
    }

    expect(layerHoverSummary('t850', 'zh-Hant')).toBe(
      LAYER_HOVER_SUMMARIES.t850['zh-Hant'],
    )
  })
})
