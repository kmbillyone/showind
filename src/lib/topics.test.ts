// The info dialog's menu: what is in it, and which entry the dialog opens on.
//
// The list is built from the article files rather than written out here, so this cannot go
// stale against them. What it does pin is the two things that define the dialog now: About
// ShoWIND 風報 leads, and every map-layer article is reachable from the flat list.

import { describe, expect, it } from 'vitest'

import { ABOUT_TOPIC, DATA_UPDATES_TOPIC, LAYER_TOPIC, allTopics, initialTopicId } from './topics'
import { LAYER_ARTICLE_KEYS } from '../content/layers'
import type { Language } from './i18n'

const LANGUAGES: Language[] = ['en', 'zh-Hant']

describe('the topic list', () => {
  it('offers every layer article', () => {
    for (const language of LANGUAGES) {
      const ids = new Set(allTopics(language).map((topic) => topic.id))
      expect(
        LAYER_ARTICLE_KEYS.filter((key) => !ids.has(LAYER_TOPIC(key))),
        `${language}: layer articles missing from the menu`,
      ).toEqual([])
    }
  })

  it('leads with About ShoWIND 風報, then data updates, then the layer articles', () => {
    const topics = allTopics('en')
    expect(topics[0]?.id).toBe(ABOUT_TOPIC)
    expect(topics[0]?.title).toMatch(/about showind/i)
    expect(topics[1]?.id).toBe(DATA_UPDATES_TOPIC)
    expect(topics[1]?.title).toMatch(/data updates/i)
    expect(topics.slice(2).map((topic) => topic.id)).toEqual(
      LAYER_ARTICLE_KEYS.map((key) => LAYER_TOPIC(key)),
    )
  })

  it('names every topic in the reader\u2019s language', () => {
    for (const language of LANGUAGES) {
      for (const topic of allTopics(language)) {
        expect(topic.title.trim(), `${language}: ${topic.id} has no title`).not.toBe('')
      }
    }
  })

  it('gives a topic a title that differs between languages', () => {
    // A Chinese menu reading in English is the failure `i18n.test.ts` guards for the
    // dictionary; this is the same guard on content that lives outside it.
    const english = allTopics('en').map((topic) => topic.title)
    const chinese = allTopics('zh-Hant').map((topic) => topic.title)
    expect(chinese).not.toEqual(english)
  })

  it('never repeats a topic id', () => {
    // The id is what selection state is keyed on, so a duplicate would make one of the two
    // rows unreachable rather than merely redundant.
    for (const language of LANGUAGES) {
      const ids = allTopics(language).map((topic) => topic.id)
      expect(new Set(ids).size, `${language}: duplicate topic id`).toBe(ids.length)
    }
  })

  it('lists one topic per layer article rather than every published field', () => {
    // Listing fields would show the same paragraph fifteen times: every height, temperature
    // and humidity level resolves to one of these. The extra two are About and Data updates.
    expect(allTopics('en').length).toBe(LAYER_ARTICLE_KEYS.length + 2)
  })

  it('offers the three steering bands as one article', () => {
    // They are one physical concept at three depths, and the combined article says which
    // depth belongs to which stage of a cyclone. Three menu rows implied three subjects.
    const steering = allTopics('en').filter((topic) => /steering/i.test(topic.title))
    expect(steering).toHaveLength(1)
    for (const key of ['steer_lo', 'steer_mid', 'steer_deep']) {
      expect(initialTopicId(key, 'en')).toBe(LAYER_TOPIC('steering'))
    }
  })
})

describe('initialTopicId', () => {
  it('opens on the article for the layer on screen', () => {
    expect(initialTopicId('wind', 'en')).toBe(LAYER_TOPIC('wind'))
    expect(initialTopicId('shear', 'en')).toBe(LAYER_TOPIC('shear'))
  })

  it('resolves a published field to its article, not to nothing', () => {
    // The case that was broken: the reader selects the 500 hPa height, and the dialog
    // opened on About because the field's own name is not an article key.
    expect(initialTopicId('gh500', 'en')).toBe(LAYER_TOPIC('height'))
    expect(initialTopicId('msl', 'en')).toBe(LAYER_TOPIC('pressure'))
    expect(initialTopicId('t850', 'en')).toBe(LAYER_TOPIC('temperature'))
    expect(initialTopicId('shear200to850', 'en')).toBe(LAYER_TOPIC('shear'))
    expect(initialTopicId('shear850to925', 'en')).toBe(LAYER_TOPIC('shear'))
    expect(initialTopicId('w850', 'en')).toBe(LAYER_TOPIC('verticalMotion'))
    expect(initialTopicId('tcw', 'en')).toBe(LAYER_TOPIC('humidity'))
  })

  it('opens the satellite article for a satellite product key', () => {
    expect(initialTopicId('satellite', 'en')).toBe(LAYER_TOPIC('satellite'))
    expect(initialTopicId('sat:himawari-ir', 'zh-Hant')).toBe(LAYER_TOPIC('satellite'))
  })

  it('opens on About for a key that is not a layer rather than an unrelated one', () => {
    expect(initialTopicId('not_a_field', 'en')).toBe(ABOUT_TOPIC)
  })

  it('always names a topic the menu actually offers', () => {
    const ids = allTopics('en').map((topic) => topic.id)
    for (const key of ['wind', 'gh500', 'msl', 'steer_mid', 'sst', 'w850', 'nonsense']) {
      expect(ids, `${key} resolved to an unoffered topic`).toContain(initialTopicId(key, 'en'))
    }
  })
})
