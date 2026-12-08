import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'

import type { Language } from '../lib/i18n'
import { translate } from '../lib/i18n'
import type { ForecastData, TropicalStorm } from '../types/weather'
import type { FieldModel } from '../lib/models'
import { ABOUT_TOPIC, DATA_UPDATES_TOPIC, LAYER_TOPIC_PREFIX, allTopics } from '../lib/topics'
import { layerArticle, layerGroupIntro } from '../content/layers'
import { AboutBody } from './AboutBody'
import { DataUpdatesBody } from './DataUpdatesBody'
import { MarkdownArticle } from './MarkdownArticle'

/**
 * The menu beside the layer's name: what this site is, and what each map layer shows about
 * a tropical cyclone.
 *
 * The button opens on the article for the layer on screen, so it still means what it always
 * did; the rest of the layers and About ShoWIND 風報 are one click away. The menu is a flat list
 * rather than a set of families: the reader is scanning a page of explanations, and a heading
 * over one or two rows was a table of contents for a different control. The layer picker still
 * groups its fields; this list follows the same order without printing the group names twice.
 *
 * Centred rather than anchored to the icon, as the layer article always was: what is on the
 * other side of this button is a page of prose, and a page squeezed into a corner is a page
 * nobody reads. Escape and the backdrop both close it, because a reader who opened it by
 * accident should not have to find a control to get out.
 */
export const InfoDialog = ({
  topicId,
  onSelect,
  onClose,
  language,
  forecast,
  storms,
  radarLatestTime = null,
  fieldModels = [],
  replay = false,
}: {
  topicId: string
  onSelect: (topicId: string) => void
  onClose: () => void
  language: Language
  forecast: ForecastData | null
  storms: TropicalStorm[]
  radarLatestTime?: string | null
  fieldModels?: readonly FieldModel[]
  replay?: boolean
}) => {
  const t = (key: string) => translate(language, key)
  const topics = useMemo(() => allTopics(language), [language])
  const paneRef = useRef<HTMLDivElement>(null)
  const [topicOpen, setTopicOpen] = useState(false)
  const topicButtonRef = useRef<HTMLButtonElement>(null)
  const topicMenuRef = useRef<HTMLDivElement>(null)
  const selectedTopic = topics.find((topic) => topic.id === topicId) ?? topics[0]

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // The article pane, not the dialog, is the scroller. A new topic therefore starts at the
  // top of the pane rather than at the previous article's scroll position. Laid out before
  // paint, so the new article never flashes at the old scroll offset.
  useLayoutEffect(() => {
    if (paneRef.current) paneRef.current.scrollTop = 0
  }, [topicId])

  // The mobile picker is a listbox like the layer picker, not a native select. Its menu
  // sits inside the dialog so the reader keeps the article behind it; outside clicks and
  // Escape close it without closing the whole information centre.
  useEffect(() => {
    if (!topicOpen) return undefined
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (
        topicButtonRef.current?.contains(target) ||
        topicMenuRef.current?.contains(target)
      ) {
        return
      }
      setTopicOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setTopicOpen(false)
      topicButtonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [topicOpen])

  useLayoutEffect(() => {
    if (!topicOpen) return
    const selected = topicMenuRef.current?.querySelector<HTMLButtonElement>(
      '[role="option"][aria-selected="true"]',
    )
    selected?.focus()
  }, [topicOpen, topicId])

  return (
    <div className="article-backdrop" role="presentation" onClick={onClose} data-testid="info-backdrop">
      <div
        className="article-dialog info-dialog glass-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('info.title')}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="article-header">
          <h2 className="article-title">{t('info.title')}</h2>
          <button
            type="button"
            className="article-close"
            aria-label={t('advisory.close')}
            onClick={onClose}
          >
            <X aria-hidden="true" size={16} />
          </button>
        </header>
        <div className="info-body">
          <div className="info-topic-controls">
            <div className="info-topic-picker">
              <button
                ref={topicButtonRef}
                type="button"
                className="info-topic-button"
                aria-haspopup="listbox"
                aria-expanded={topicOpen}
                aria-controls="info-topic-menu"
                onClick={() => setTopicOpen((current) => !current)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    setTopicOpen(true)
                  }
                }}
              >
                <span>{selectedTopic?.title ?? t('info.title')}</span>
                <ChevronDown aria-hidden="true" size={17} />
              </button>
              {topicOpen ? (
                <div
                  ref={topicMenuRef}
                  id="info-topic-menu"
                  className="info-topic-menu"
                  role="listbox"
                  aria-label={t('info.title')}
                >
                  {topics.map((topic) => (
                    <button
                      type="button"
                      key={topic.id}
                      role="option"
                      aria-selected={topic.id === topicId}
                      className={`info-topic-option${topic.id === topicId ? ' is-selected' : ''}`}
                      onClick={() => {
                        onSelect(topic.id)
                        setTopicOpen(false)
                        topicButtonRef.current?.focus()
                      }}
                    >
                      {topic.title}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <nav className="info-menu" aria-label={t('info.title')}>
              {topics.map((topic) => (
                <button
                  type="button"
                  key={topic.id}
                  className={`info-menu-item${topic.id === topicId ? ' is-selected' : ''}`}
                  aria-current={topic.id === topicId ? 'true' : undefined}
                  onClick={() => onSelect(topic.id)}
                >
                  {topic.title}
                </button>
              ))}
            </nav>
          </div>
          <div className="info-pane" ref={paneRef}>
            {renderPane(topicId, language, t, forecast, storms, radarLatestTime, fieldModels, replay)}
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * One topic's content.
 *
 * A layer article is the shared introduction for its family, then the part that belongs to
 * the selected layer: what it shows, when to use it, and how to read it. About and Data
 * updates are the two topics that are not layer articles.
 */
const renderPane = (
  topicId: string,
  language: Language,
  t: (key: string) => string,
  forecast: ForecastData | null,
  storms: TropicalStorm[],
  radarLatestTime: string | null,
  fieldModels: readonly FieldModel[],
  replay: boolean,
) => {
  if (topicId === ABOUT_TOPIC) return <AboutBody language={language} />
  if (topicId === DATA_UPDATES_TOPIC) {
    return (
      <DataUpdatesBody
        forecast={forecast}
        storms={storms}
        radarLatestTime={radarLatestTime}
        fieldModels={fieldModels}
        language={language}
        replay={replay}
      />
    )
  }
  const article = topicId.startsWith(LAYER_TOPIC_PREFIX)
    ? layerArticle(topicId.slice(LAYER_TOPIC_PREFIX.length), language)
    : undefined
  if (!article) return null
  if (article.body) {
    return (
      <>
        <h2 className="article-title">{article.title}</h2>
        <MarkdownArticle markdown={article.body} />
      </>
    )
  }
  return (
    <>
      <h2 className="article-title">{article.title}</h2>
      <p className="article-body">{layerGroupIntro(article.group, language)}</p>
      <p className="article-body">{article.what}</p>
      <section className="article-section">
        <h4 className="article-section-title">{t('info.article.when')}</h4>
        <p className="article-body">{article.when}</p>
      </section>
      <section className="article-section">
        <h4 className="article-section-title">{t('advisory.lookAtLayer')}</h4>
        <p className="article-body">{article.lookFor}</p>
      </section>
      {article.caveat ? <p className="article-caveat">{article.caveat}</p> : null}
    </>
  )
}
