import { Fragment } from 'react'
import { createPortal } from 'react-dom'
import { Layers, Loader2, Pause, Play, Volume2 } from 'lucide-react'
import type { Advisory, AdvisoryClause, AdvisoryRendered } from '../lib/advisory'
import { advisoryAt, advisoryReport, advisoryVisibleParts } from '../lib/advisory'
import { advisoryBaseOffsetHours, splitAdvisoryTimeLinks } from '../lib/advisoryTimeLinks'
import { splitAdvisoryLinks } from '../lib/advisoryLinks'
import { advisorySpeechParagraphs, type SpeechParagraph } from '../lib/advisorySpeech'
import {
  useAdvisorySpeech,
  type AdvisorySpeech,
  type ProvidedSpeechAudio,
} from '../lib/useAdvisorySpeech'
import { ADVISORY_TTS_VOICES, type TtsVoice } from '../lib/tts'

type Translate = (key: string, params?: Record<string, string | number>) => string

/** Resolve a published audio path against the run that carries the advisory. */
const resolveAudioUrl = (baseUrl: string | undefined, url: string): string => {
  if (!baseUrl || typeof window === 'undefined') return url
  try {
    return new URL(url, new URL(baseUrl, window.location.href)).toString()
  } catch {
    return url
  }
}

/**
 * The advisory's text, with each factor's name one click away.
 *
 * The prose is written by code and carries no figures — a sentence saying the vertical wind
 * shear is low is the thing to read, and "2.2 m/s over 200–500 hPa" is the thing to want
 * only sometimes. Two icon buttons used to sit beside each clause to show it, and a third
 * opened an article. All three are gone: a row of small icons down the side of a paragraph
 * is a second thing to read, and every one of them was optional to the sentence it sat in.
 * The measurement is still in the packet; it is simply not something the reader has to be
 * shown to get through the advisory.
 *
 * What is left is the interaction that was promised and cannot be said in words: the
 * factor's own name opens the map layer it was measured from. A clause with no name in it —
 * the position, the size, the movement — is plain text, because it names no factor and there
 * is nothing on the map that corresponds to it.
 *
 * Falls back to the joined text when a run carries no sections, which is every run published
 * before this existed.
 */
const AdvisoryBody = ({
  rendered,
  activeLayer,
  onSelectLayer,
  onJumpToTime,
  onOpenSatelliteImage,
  baseOffsetHours,
  audio,
  t,
}: {
  rendered: AdvisoryRendered
  activeLayer?: string
  onSelectLayer?: (key: string, offsetHours?: number, observedAt?: string) => void
  onJumpToTime?: (offsetHours: number) => void
  onOpenSatelliteImage?: (image: NonNullable<AdvisoryRendered['sections']>[number]['image']) => void
  /** Hours from the model run to the advisory's own base. */
  baseOffsetHours: number
  /** Narration state, so a paragraph can carry its own play control once it is ready. */
  audio?: Pick<AdvisorySpeech, 'byId' | 'playingId' | 'toggle'>
  t: Translate
}) => {
  if (!rendered.sections || rendered.sections.length === 0) {
    return (
      <p className="advisory-text">
        <TimeLinkedText
          text={rendered.text}
          onJumpToTime={onJumpToTime}
          baseOffsetHours={baseOffsetHours}
        />
      </p>
    )
  }
  return (
    <div className="advisory-body">
      {rendered.sections.map((section) => {
        const parts = advisoryVisibleParts(section)
        const audioItem = audio?.byId.get(section.id)
        const playing = audioItem?.status === 'ready' && audio?.playingId === section.id
        return (
          <p className="advisory-text" key={section.id}>
            {parts.map((clause, index) => (
              <Fragment key={`${section.id}-${clause.id}-${index}`}>
                {/*
                  One space between clauses, and only between.

                  The parts are separate elements, so the browser sees no whitespace between
                  them and "on its own," ran straight into "a moderate". The pipeline's own
                  joined text has the spaces -- it is only the rendering that lost them. HTML
                  collapses a run of whitespace to one, so the trailing space some clauses
                  already carry and this one together still come out as a single gap.
                */}
                {index > 0 ? ' ' : null}
                <Clause
                  clause={clause}
                  activeLayer={activeLayer}
                  onSelectLayer={onSelectLayer}
                  onJumpToTime={onJumpToTime}
                  baseOffsetHours={baseOffsetHours}
                  t={t}
                />
              </Fragment>
            ))}
            {section.sources?.length ? (
              <span className="advisory-source-badges">
                {section.sources.map((source) => (
                  <span className="advisory-source-badge" key={source}>
                    {source}
                  </span>
                ))}
              </span>
            ) : null}
            {section.image && onOpenSatelliteImage ? (
              <button
                type="button"
                className="advisory-evidence-link"
                onClick={() => onOpenSatelliteImage(section.image)}
              >
                {t('replay.satelliteImage')}
              </button>
            ) : null}
            {audio && audioItem?.status === 'ready' ? (
              <button
                type="button"
                className="advisory-audio-button"
                onClick={() => audio.toggle(section.id)}
                aria-label={
                  playing ? t('advisory.pauseParagraph') : t('advisory.playParagraph')
                }
                title={playing ? t('advisory.pauseParagraph') : t('advisory.playParagraph')}
              >
                {playing ? (
                  <Pause aria-hidden="true" size={12} />
                ) : (
                  <Volume2 aria-hidden="true" size={12} />
                )}
              </button>
            ) : null}
          </p>
        )
      })}
    </div>
  )
}

const Clause = ({
  clause,
  activeLayer,
  onSelectLayer,
  onJumpToTime,
  baseOffsetHours,
  t,
}: {
  clause: AdvisoryClause
  activeLayer?: string
  onSelectLayer?: (key: string, offsetHours?: number, observedAt?: string) => void
  onJumpToTime?: (offsetHours: number) => void
  baseOffsetHours: number
  t: Translate
}) => {
  const hasLayer = Boolean(clause.layer && onSelectLayer)
  const links = clause.links ?? []
  const linkedPieces = links.length > 0 ? splitAdvisoryLinks(clause.text, links) : []
  const hasLinkedTerm = linkedPieces.some((piece) => piece.link && onSelectLayer)
  if (hasLinkedTerm) {
    return (
      <span
        className={[
          'advisory-clause',
          'advisory-clause-clickable',
          links.some((link) => link.layer === activeLayer) ? 'advisory-clause-active' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {linkedPieces.map((piece, index) => {
          const link = piece.link
          if (!link || !onSelectLayer) {
            return (
              <TimeLinkedText
                key={`${index}-${piece.text}`}
                text={piece.text}
                onJumpToTime={onJumpToTime}
                baseOffsetHours={baseOffsetHours}
              />
            )
          }
          const targetOffset =
            link.offsetHours === undefined ? undefined : link.offsetHours + baseOffsetHours
          return (
            <button
              key={`${index}-${piece.text}`}
              type="button"
              className="advisory-factor-label"
              onClick={() => onSelectLayer(link.layer, targetOffset, link.observedAt)}
              aria-label={`${t('advisory.openLayer')}: ${piece.text}`}
            >
              {piece.text}
            </button>
          )
        })}
      </span>
    )
  }
  // Where in the clause the factor's own name sits, so the name can be the control and the
  // sentence around it cannot. Cut here rather than in the pipeline because the pipeline
  // writes the label for its own reasons and this is a different question: where it falls in
  // the text a given locale produced.
  //
  // A clause with no name in it -- the position, the size, the movement -- is plain text.
  // It used to fall back to making the whole sentence a button, which put a link across a
  // paragraph and asked the reader to guess which two words were the affordance. Being a
  // fact rather than a factor, there is nothing to go and look at.
  const cut = clause.label
    ? clause.text.toLowerCase().indexOf(clause.label.toLowerCase())
    : -1
  const before = cut === -1 ? clause.text : clause.text.slice(0, cut)
  const after = cut === -1 ? '' : clause.text.slice(cut + clause.label!.length)
  // Use the spelling the sentence actually has. The English label is capitalised while
  // a mid-sentence mention is not, and replacing one with the other changes the prose.
  const matched = cut === -1 ? '' : clause.text.slice(cut, cut + clause.label!.length)
  const name = t(`advisory.factor.${clause.id}`)
  const targetOffset =
    clause.offsetHours === undefined ? undefined : clause.offsetHours + baseOffsetHours
  const openLayer = () => {
    if (clause.layer && onSelectLayer) {
      onSelectLayer(clause.layer, targetOffset, clause.observedAt)
    }
  }
  return (
    <span
      className={[
        'advisory-clause',
        cut !== -1 ? 'advisory-clause-clickable' : '',
        clause.layer && clause.layer === activeLayer ? 'advisory-clause-active' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {cut === -1 || !hasLayer ? (
        <TimeLinkedText
          text={clause.text}
          onJumpToTime={onJumpToTime}
          baseOffsetHours={baseOffsetHours}
        />
      ) : (
        <>
          <TimeLinkedText
            text={before}
            onJumpToTime={onJumpToTime}
            baseOffsetHours={baseOffsetHours}
          />
          <button
            type="button"
            className="advisory-factor-label"
            onClick={openLayer}
            aria-label={`${t('advisory.openLayer')}: ${matched || name}`}
          >
            {matched}
          </button>
          <TimeLinkedText
            text={after}
            onJumpToTime={onJumpToTime}
            baseOffsetHours={baseOffsetHours}
          />
        </>
      )}
    </span>
  )
}

/**
 * The prose around the controls, with the times as links.
 *
 * The factor name opens the layer it was measured from; a phrase such as "約3小時後" moves
 * the playhead to that hour. Both are controls inside the same sentence, so both carry the
 * advisory's link treatment rather than one looking like prose and the other like a button.
 * Without a jump handler the phrases stay plain text, which keeps this component usable
 * where no timeline is present.
 */
const TimeLinkedText = ({
  text,
  onJumpToTime,
  baseOffsetHours,
}: {
  text: string
  onJumpToTime?: (offsetHours: number) => void
  baseOffsetHours: number
}) => {
  if (!onJumpToTime) return <>{text}</>
  const jump = onJumpToTime
  return (
    <>
      {splitAdvisoryTimeLinks(text).map((segment, index) => {
        const hours = segment.offsetHours
        const key = `${index}-${segment.text}`
        return hours === undefined ? (
          <Fragment key={key}>{segment.text}</Fragment>
        ) : (
          <button
            type="button"
            key={key}
            className="advisory-time-link"
            onClick={() => jump(hours + baseOffsetHours)}
          >
            {segment.text}
          </button>
        )
      })}
    </>
  )
}

/**
 * The single narration control. In the cyclone panel it is portalled into the storm
 * header, so the reader starts the voice from the storm's name rather than from a second
 * control above the prose.
 */
const AdvisoryAudioAction = ({ speech, t }: { speech: AdvisorySpeech; t: Translate }) => {
  if (!speech.available || speech.total === 0) return null
  // A partially published advisory is not idle: the pipeline is still working on the
  // missing paragraphs. Say so and disable the top action rather than starting a second
  // run in the development studio.
  const pipelinePending = speech.provided && speech.phase !== 'ready'
  const preparing = speech.phase === 'preparing' || pipelinePending
  const playingAll = speech.phase === 'ready' && speech.playingAll
  const stateLabel = speech.playbackFailed
    ? t('advisory.audioPlaybackFailed')
    : preparing
      ? t('advisory.audioPreparing', { done: speech.readyCount, total: speech.total })
      : speech.phase === 'ready'
        ? playingAll
          ? t('advisory.pause')
          : t('advisory.listenAll')
        : speech.phase === 'error'
          ? t('advisory.audioRetry')
          : t('advisory.listen')
  const Icon = preparing ? Loader2 : playingAll ? Pause : speech.phase === 'ready' ? Play : Volume2
  return (
    <button
      type="button"
      className="advisory-audio-action cyclone-audio-action"
      onClick={speech.phase === 'ready' ? speech.toggleAll : speech.start}
      disabled={preparing}
      aria-label={`${t('advisory.voiceReport')} · ${stateLabel}`}
      title={stateLabel}
      aria-busy={preparing}
    >
      <Icon
        aria-hidden="true"
        size={14}
        className={preparing ? 'advisory-audio-spin' : undefined}
      />
      <span>{t('advisory.voiceReport')}</span>
      {preparing ? (
        <span className="cyclone-audio-count">
          {speech.readyCount}/{speech.total}
        </span>
      ) : null}
    </button>
  )
}

interface AdvisoryContentProps {
  paragraphs: SpeechParagraph[]
  rendered: AdvisoryRendered
  activeLayer?: string
  onSelectLayer?: (key: string, offsetHours?: number, observedAt?: string) => void
  onJumpToTime?: (offsetHours: number) => void
  onOpenSatelliteImage?: (image: NonNullable<AdvisoryRendered['sections']>[number]['image']) => void
  baseOffsetHours: number
  audioBaseUrl?: string
  audioActionTarget?: HTMLElement | null
  compact?: boolean
  t: Translate
}

/**
 * The narration state and the prose.
 *
 * The action lives in the storm header when a portal target is supplied; the per-section
 * buttons stay in the prose. The parent keys this by the paragraphs' text, so selecting
 * another storm starts with a fresh set of items.
 */
const AdvisorySpeech = ({
  voice,
  paragraphs,
  rendered,
  activeLayer,
  onSelectLayer,
  onJumpToTime,
  onOpenSatelliteImage,
  baseOffsetHours,
  audioActionTarget,
  compact,
  t,
  published,
}: AdvisoryContentProps & {
  voice: TtsVoice
  published: ReadonlyMap<string, ProvidedSpeechAudio>
}) => {
  const speech = useAdvisorySpeech(paragraphs, voice, published)
  const action = <AdvisoryAudioAction speech={speech} t={t} />
  return (
    <>
      {audioActionTarget
        ? createPortal(action, audioActionTarget)
        : compact
          ? null
          : <div className="advisory-audio">{action}</div>}
      <AdvisoryBody
        rendered={rendered}
        activeLayer={activeLayer}
        onSelectLayer={onSelectLayer}
        onJumpToTime={onJumpToTime}
        onOpenSatelliteImage={onOpenSatelliteImage}
        baseOffsetHours={baseOffsetHours}
        audio={speech}
        t={t}
      />
    </>
  )
}

/**
 * The advisory's prose and narration together.
 *
 * A separate component because the narration hook has to run once per advisory, and the
 * panel above returns early for an advisory with nothing to render. The parent keys this
 * by the paragraphs' text, so selecting another storm starts a fresh set of jobs instead
 * of leaving the previous storm's audio attached to the new prose.
 */
const AdvisoryContent = (props: AdvisoryContentProps) => {
  const voice = ADVISORY_TTS_VOICES[0]
  const published = new Map<string, ProvidedSpeechAudio>()
  for (const section of props.rendered.sections ?? []) {
    if (section.audio?.url) {
      published.set(section.id, {
        url: resolveAudioUrl(props.audioBaseUrl, section.audio.url),
        duration: section.audio.duration,
      })
    }
  }
  return <AdvisorySpeech key={voice.id} {...props} published={published} voice={voice} />
}

/**
 * The advisory for the run.
 *
 * Written by code from the packet rather than by a model, so it is present
 * whether or not an AI narrative exists. A current run carries one document describing
 * the whole forecast, so the text no longer changes with the slider; a run
 * published before that still carries per-step entries, and the panel follows the
 * timeline for those alone.
 */
interface AdvisoryPanelProps {
  advisory: Advisory
  offsetHours: number
  language: 'en' | 'zh-Hant'
  activeLayer?: string
  onSelectLayer?: (key: string, offsetHours?: number, observedAt?: string) => void
  /**
   * Move the playhead to a time named in the advisory. Optional for the same reason as
   * `onSelectLayer`: without a timeline the time phrases are prose, not dead controls.
   */
  onJumpToTime?: (offsetHours: number) => void
  /** Open the raw satellite image saved with this advisory section. */
  onOpenSatelliteImage?: (image: NonNullable<AdvisoryRendered['sections']>[number]['image']) => void
  /** The run's own base time; the advisory may be anchored to a later analysis. */
  runTime?: string | null
  /** The run's manifest URL, used to resolve narration published beside the advisory. */
  audioBaseUrl?: string
  /** The storm-header element the narration button is portalled into, in the cyclone panel. */
  audioActionTarget?: HTMLElement | null
  t: Translate
  /**
   * Inside the floating cyclone panel there is no room for a section heading, the
   * step label or the layer buttons, because the panel already says which cyclone it
   * is and the reader chose the step two rows above. The text is the advisory.
   */
  compact?: boolean
}



export const AdvisoryPanel = ({
  advisory,
  offsetHours,
  language,
  activeLayer,
  onSelectLayer,
  onJumpToTime,
  onOpenSatelliteImage,
  runTime,
  audioBaseUrl,
  audioActionTarget,
  t,
  compact = false,
}: AdvisoryPanelProps) => {
  if (advisory.status !== 'ok') return null
  const runLevel = advisoryReport(advisory, language)
  const rendered: AdvisoryRendered | null =
    runLevel ?? advisoryAt(advisory, offsetHours, language)
  if (!rendered || !rendered.text) return null
  const name = language === 'zh-Hant' ? advisory.storm.nameZh : advisory.storm.nameEn
  // A run-level advisory is written for its own analysis, which can be hours after the
  // model run. Per-step entries carry their own offsets and need no shift.
  const baseOffsetHours = runLevel
    ? advisoryBaseOffsetHours(rendered.issuedIso, runTime)
    : 0
  // The text is the identity of the narration: the same paragraphs are the same jobs,
  // and a different storm or lead time has to start with a different set.
  const speechParagraphs = advisorySpeechParagraphs(rendered)
  const speechKey =
    speechParagraphs
      .map((paragraph) => `${paragraph.id}\u0000${paragraph.text}`)
      .join('\u0001') +
    '\u0002' +
    (rendered.sections ?? []).map((section) => section.audio?.url ?? '').join('|')

  if (compact) {
    return (
      <div className="advisory-compact" aria-label={t('advisory.title')}>
        {/* No heading, and no "Agency analysis".

            The panel above says which cyclone this is and the words below are the advisory;
            a line reading "Advisory" between them told the reader nothing they did not
            already know, and truncated to "Advis" in a 300px panel besides.

            The source is now a badge at the end of each paragraph rather than a heading:
            the current section is agency-observed and the forecast sections are model
            guidance, and the reader can see where one ends and the other begins without
            reading a sentence about provenance. */}
        <AdvisoryContent
          key={speechKey}
          paragraphs={speechParagraphs}
          rendered={rendered}
          activeLayer={activeLayer}
          onSelectLayer={onSelectLayer}
          onJumpToTime={onJumpToTime}
          onOpenSatelliteImage={onOpenSatelliteImage}
          baseOffsetHours={baseOffsetHours}
          audioBaseUrl={audioBaseUrl}
          audioActionTarget={audioActionTarget}
          compact
          t={t}
        />
      </div>
    )
  }

  return (
    <section className="briefing advisory-panel glass-card" aria-label={t('advisory.title')}>
      <header className="briefing-header">
        <h2 className="briefing-title">
          <Layers aria-hidden="true" size={16} />
          {t('advisory.title')}
        </h2>
        <p className="briefing-subtitle">
          {runLevel
            ? rendered.issuedLocal
              ? `${t('advisory.issued')} ${rendered.issuedLocal}`
              : null
            : `${t('advisory.step')} +${offsetHours}h`}
          {name ? (
            <>
              {' · '}
              <strong>{name}</strong>
            </>
          ) : null}
        </p>
        <p className="briefing-subtitle advisory-disclaimer">
          {t('advisory.disclaimer')}
        </p>
      </header>

        <AdvisoryContent
          key={speechKey}
          paragraphs={speechParagraphs}
          rendered={rendered}
          activeLayer={activeLayer}
          onSelectLayer={onSelectLayer}
          onJumpToTime={onJumpToTime}
          onOpenSatelliteImage={onOpenSatelliteImage}
          baseOffsetHours={baseOffsetHours}
          audioBaseUrl={audioBaseUrl}
          audioActionTarget={audioActionTarget}
          t={t}
        />


      {rendered.slots.length > 0 ? (
        <div className="advisory-metrics">
          {rendered.slots
            .filter((slot) => slot.kind === 'factor')
            .map((slot) => {
              // The layer the derivation sampled, not one this file guesses.
              const layer = slot.layer
              if (!layer) return null
              const key = `advisory.factor.${slot.id}`
              const translated = t(key)
              return (
                <button
                  key={slot.id}
                  type="button"
                  className={`brief-metric${activeLayer === layer ? ' is-active' : ''}`}
                  onClick={() => onSelectLayer?.(layer)}
                >
                  {translated === key ? slot.id : translated}
                </button>
              )
            })}
        </div>
      ) : null}

    </section>
  )
}
