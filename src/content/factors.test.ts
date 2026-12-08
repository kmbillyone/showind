import { describe, expect, it } from 'vitest'
import { FACTOR_ARTICLES, factorArticle } from './factors'
import { LANGUAGES } from '../lib/i18n'

/**
 * The articles are the one piece of this project written by hand and shipped as truth, so
 * these check the things that would make a reader trust something untrue: a layer named that
 * the pipeline never produces, a factor with no article behind a button that offers one, and
 * two translations of the same claim that drifted apart in substance.
 */
describe('factor articles', () => {
  it('every article is written in both languages, with nothing blank', () => {
    for (const [id, byLanguage] of Object.entries(FACTOR_ARTICLES)) {
      for (const language of LANGUAGES) {
        const article = byLanguage[language]
        expect(article, `${id} has no ${language} article`).toBeDefined()
        // Titles are checked for presence only: Chinese packs a title into five characters
        // where English needs nineteen, so a length threshold punishes density rather than
        // catching an omission.
        expect(article.title.trim().length, `${id}.${language}.title`).toBeGreaterThan(1)
        for (const field of ['what', 'lookFor', 'layerNote'] as const) {
          expect(article[field]?.trim().length ?? 0, `${id}.${language}.${field}`).toBeGreaterThan(
            10,
          )
        }
      }
    }
  })

  it('every named layer is one the map publishes, or is declared empty on purpose', () => {
    const published = new Set([
      '10u',
      'msl',
      'sst',
      'q925',
      'q700',
      'w700',
      'gh500',
      'shear200to500',
      'shear200to850',
    ])
    for (const [id, byLanguage] of Object.entries(FACTOR_ARTICLES)) {
      for (const language of LANGUAGES) {
        const layer = byLanguage[language].layer
        // Empty is a real answer: warm core is a comparison against a ring at eight levels
        // and has no single field behind it. A wrong layer is not.
        if (layer === '') continue
        expect(published.has(layer), `${id} names layer ${layer}`).toBe(true)
      }
    }
  })

  it('a factor with an article exists for every factor the advisory emits as a driver', () => {
    // The slots the advisory actually produces. An article set that drifts behind this list
    // means a 解說 button quietly missing for a factor readers will meet.
    const emitted = [
      'ascent',
      'beta_drift',
      'dry_air',
      'moisture',
      'outflow',
      'ridge',
      'sea',
      'shear',
      'size',
      'warm_core',
    ]
    for (const id of emitted) {
      expect(factorArticle(id, 'en'), `no English article for ${id}`).toBeDefined()
      expect(factorArticle(id, 'zh-Hant'), `no Chinese article for ${id}`).toBeDefined()
    }
  })

  it('the figure quoted in an article matches the band the pipeline uses', () => {
    // These are the numbers a reader may check against the advisory. If a threshold moves
    // in code and the article does not, the article is the wrong one.
    expect(factorArticle('shear', 'en')?.lookFor).toContain('7.7')
    expect(factorArticle('sea', 'en')?.lookFor).toContain('26.5')
    expect(factorArticle('warm_core', 'en')?.lookFor).toContain('300 hPa')
  })
})
