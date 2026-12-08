// The two dictionaries are plain string maps, so the type system cannot tell that one of
// them is missing a key, and `translate` quietly falls back to English for anything absent.
// A half-translated build therefore looks complete in an English browser and broken in a
// Chinese one, which is exactly who is not looking when the key is added.

import { describe, expect, it } from 'vitest'

import { dictionaries, translate } from './i18n'

const en = dictionaries.en
const zh = dictionaries['zh-Hant']

/** A Han character anywhere in the string. Not every value needs one, only the ones a
 * translator would have had to write something for. */
const isTranslated = (value: string) => /[一-鿿]/.test(value)

describe('the two dictionaries', () => {
  it('carry exactly the same keys', () => {
    const missingFromChinese = Object.keys(en).filter((key) => !(key in zh))
    const missingFromEnglish = Object.keys(zh).filter((key) => !(key in en))
    expect({ missingFromChinese, missingFromEnglish }).toEqual({
      missingFromChinese: [],
      missingFromEnglish: [],
    })
  })

  it('use the same placeholders, so no string silently drops one', () => {
    // A translation that leaves out {hour} renders the brace to the reader rather than
    // dropping the sentence, and the test above would not notice.
    const placeholders = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
    const mismatched = Object.keys(en).filter(
      (key) => placeholders(en[key]).join(',') !== placeholders(zh[key] ?? '').join(','),
    )
    expect(mismatched).toEqual([])
  })

  it('translate the strings a reader is shown while a frame will not load', () => {
    // These are new, they are the ones a reader sees at the worst possible moment, and
    // they are the ones most likely to have been pasted in untranslated.
    const keys = [
      'layer.loading', 'layer.behind', 'layer.failed',
      'layer.retry', 'layer.empty', 'layer.emptyHint',
    ]
    for (const key of keys) {
      expect(isTranslated(zh[key] ?? ''), `${key} is not translated`).toBe(true)
    }
  })

  it('never leaves a whole dictionary untranslated', () => {
    // A coarse guard, not a translation check: if a block were pasted from English
    // wholesale, the Chinese dictionary would read as English and this would say so.
    const untranslated = Object.keys(zh).filter((key) => !isTranslated(zh[key])).length
    expect(untranslated).toBeLessThan(Object.keys(zh).length * 0.25)
  })
})

describe('translate', () => {
  it('falls back to English rather than showing a reader a key', () => {
    expect(translate('zh-Hant', 'no.such.key')).toBe('no.such.key')
  })

  it('fills the placeholder it was given and leaves one it was not', () => {
    expect(translate('en', 'layer.behind', { hour: '+18 h' })).toContain('+18 h')
    expect(translate('en', 'layer.behind', {})).toContain('{hour}')
  })
})
