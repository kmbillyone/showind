import type { Language } from './i18n'
import { translate } from './i18n'
import { LAYER_ARTICLE_KEYS, layerArticle, layerArticleKey } from '../content/layers'

/**
 * What the info dialog offers: About ShoWIND 風報 first, then Data updates, then one topic
 * for each map layer.
 *
 * The layer list is built from the articles rather than typed out, so it cannot drift from
 * the content: an article added to `layers.ts` appears here without anyone remembering to
 * add a menu row, and one removed disappears. The list is flat -- the reader is scanning a
 * page of explanations, not a table of contents for the layer picker -- and each article
 * carries its own title.
 *
 * The list is the layer article keys and not the thirty-odd fields a run publishes. Every
 * published height, temperature and humidity level resolves to one of these -- `gh500`,
 * `gh925` and `gh250` are all the height article -- so listing the fields would show the
 * same paragraph fifteen times under fifteen names. The field a reader is looking at is
 * what selects the default topic, not what the menu lists; that is `initialTopicId`'s job.
 */

export interface Topic {
  /** An article key, or `about`. Unique across the whole dialog. */
  id: string
  /** The row's label, in the reader's language. */
  title: string
}

/** The one entry that is not a layer article, and the data-freshness page below it. */
export const ABOUT_TOPIC = 'about'
export const DATA_UPDATES_TOPIC = 'data-updates'

/**
 * Topic ids are namespaced so a layer article can never collide with About, and so the
 * lookup behind the icon can be keyed on the same id the menu uses.
 */
export const LAYER_TOPIC_PREFIX = 'layer:'
export const LAYER_TOPIC = (key: string): string => `${LAYER_TOPIC_PREFIX}${key}`

/**
 * The topic list, in order. About leads because a reader who opened the icon without a
 * particular layer in mind is more likely to want to know what the site is than to want
 * the shear article. Data updates comes next because it is a fact about the whole run,
 * and the articles follow in the same order as the layer picker.
 */
export const allTopics = (language: Language): Topic[] => {
  const t = (key: string) => translate(language, key)
  const about: Topic = { id: ABOUT_TOPIC, title: t('info.topic.about') }
  // Directly below About rather than with the layer articles: it answers a question
  // about the site's data as a whole, not about what one layer draws.
  const updates: Topic = {
    id: DATA_UPDATES_TOPIC,
    title: t('info.topic.dataUpdates'),
  }
  const layers = LAYER_ARTICLE_KEYS.flatMap((key) => {
    const article = layerArticle(key, language)
    return article ? [{ id: LAYER_TOPIC(key), title: article.title }] : []
  })
  return [about, updates, ...layers]
}

/**
 * Where the dialog opens: the article for the layer on screen.
 *
 * Falls back to About, because a layer with no article is a real state -- an unrecognised
 * field -- and opening on an arbitrary article instead would put a paragraph on screen
 * that has nothing to do with the layer the reader is looking at.
 */
export const initialTopicId = (layerKey: string, language: Language): string => {
  const resolved = layerArticleKey(layerKey)
  if (!resolved) return ABOUT_TOPIC
  const wanted = LAYER_TOPIC(resolved)
  const offered = allTopics(language).some((topic) => topic.id === wanted)
  return offered ? wanted : ABOUT_TOPIC
}
