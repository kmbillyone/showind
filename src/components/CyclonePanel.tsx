import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  LocateFixed,
  Maximize2,
  Minus,
  X,
} from 'lucide-react'
import type { TropicalStorm } from '../types/weather'
import { translate } from '../lib/i18n'
import type { Language } from '../lib/i18n'
import { advisoryMatchesTrack, stormCode, stormName, stormsAtOffset } from '../lib/storms'
import { displayName } from '../lib/stormRegions'
import { categoryLabel, hkoCategory } from '../lib/hkoCategory'
import { currentAuthority } from '../lib/forecast'
import { StormPicker } from './StormPicker'
import { AdvisoryPanel } from './AdvisoryPanel'
import { advisoryReport, advisoryStepAt } from '../lib/advisory'
import type { Advisory, AdvisoryRendered } from '../lib/advisory'
import { formatAdvisoryUpdateTime } from '../lib/advisoryMeta'

/**
 * The panel shell. `glass-card` is still the hand-written class that gives the
 * blur and the theme-aware surface, because that is what the map's other floating
 * cards use and two glass treatments would not match. Everything inside is Tailwind.
 */
const PANEL = [
  'glass-card cyclone-panel pointer-events-auto flex w-[344px] max-w-full flex-col',
  'gap-2.5 overflow-y-auto p-3.5 backdrop-blur-sm',
].join(' ')


interface CyclonePanelProps {
  storms: TropicalStorm[]
  selected: TropicalStorm | null
  advisory: Advisory | null
  /** The position the run detected, used to attach the advisory to its own track. */
  detectedCentre: { longitude: number; latitude: number } | null
  /** The six-hour step currently on screen. */
  offsetHours: number
  /**
   * The published step either side of the playhead, and null where the run has no further
   * step that way.
   *
   * Passed rather than derived from `offsetHours - 6` because the playhead is continuous and
   * the run's steps are not: adding six to an hour that is already between two steps and
   * rounding the result is what made these buttons move by three hours, or by seven, while
   * claiming six. Null is also what disables a button.
   */
  previousOffsetHours: number | null
  nextOffsetHours: number | null
  onSelect: (storm: TropicalStorm) => void
  /** Which way to step, not where to: the step itself is the app's to resolve. */
  onStep: (direction: 1 | -1) => void
  /** Return the camera to the selected storm at the wider recenter scale. */
  onRecenter?: () => void
  /** The recenter control appears only after the reader has moved the map. */
  showRecenter?: boolean
  language: Language
  /**
   * Opening a field from the advisory, and which one is open.
   *
   * Threaded down rather than reached for: the advisory promises that clicking a factor
   * opens the field it was read from, and without these the promise is made to a panel that
   * has no way to keep it. The clause reads `onSelectLayer` to decide whether it is
   * clickable at all, so an advisory rendered without them is not merely inert -- every
   * factor reads as plain text and the affordance is absent rather than broken.
   */
  activeLayer?: string
  onSelectLayer?: (key: string, offsetHours?: number, observedAt?: string) => void
  onOpenSatelliteImage?: (image: NonNullable<AdvisoryRendered['sections']>[number]['image']) => void
  /**
   * Jump the playhead to an hour named in the advisory.
   *
   * The advisory's "about 21 hours later" is a control, and it belongs to the panel that
   * wrote it; the application owns the clock. Optional because the panel is also rendered
   * without a timeline in tests and stories.
   */
  onJumpToTime?: (offsetHours: number) => void
  /** The run's own base time, for the gap between the advisory base and the timeline. */
  runTime?: string | null
  /** The run's manifest URL, used to resolve narration published beside the advisory. */
  audioBaseUrl?: string
  /**
   * The newest clock behind the panel: authority analysis, satellite observation or the
   * model manifest. When absent the advisory's own issue time is used.
   */
  publishedAt?: string | null
  /**
   * Open the guided storm tour, and whether it can be opened.
   *
   * The panel is the storm's detail view, so it is the natural entry point. A disabled
   * status carries the reason inline rather than leaving a dead button.
   */
  onStartTour?: () => void
  tourStatus?: { enabled: boolean; reason?: string }
  /**
   * Close the panel.
   *
   * Closing removes the panel. The separate minimize control folds it to its header so
   * the map is visible; that folded state is local to this panel. Held by the parent
   * because the panel owns no copy of the visibility, and because opening it again
   * happens from the map.
   */
  onClose: () => void
  /**
   * Whether the run itself is still arriving.
   *
   * Held by the parent rather than inferred from an empty storm list, because an empty list
   * is also what a run with no cyclones looks like. Showing "no cyclones tracked" while the
   * tracks are still on their way states a conclusion the app has not earned yet; a loading
   * state says it is still looking.
   */
  loading?: boolean
}

/**
 * The one panel on screen by default: which cyclone, and what is known about it.
 *
 * It floats over the map rather than sitting beside it, because a column beside the
 * map is a column that has to be given a width, and on a phone that width is the
 * whole screen. Floating it keeps the map full-bleed on every size, and the panel
 * only covers the right-hand edge, which is where a cyclone is not.
 */
const CyclonePanel = ({
  storms,
  selected,
  advisory,
  detectedCentre,
  offsetHours,
  previousOffsetHours,
  nextOffsetHours,
  onSelect,
  onStep,
  onRecenter,
  showRecenter = false,
  language,
  activeLayer,
  onSelectLayer,
  onJumpToTime,
  onOpenSatelliteImage,
  runTime,
  audioBaseUrl,
  publishedAt,
  onClose,
  onStartTour,
  tourStatus,
  loading = false,
}: CyclonePanelProps) => {
    const t = (key: string, params?: Record<string, string | number>) =>
      translate(language, key, params)
  const selectorRef = useRef<HTMLButtonElement>(null)

  /**
   * The storms to offer, which are the ones that exist at the hour on screen. A run's track
   * list is the whole forecast, so it holds systems that have not started yet and systems
   * that have stopped, and listing those beside the storms at the playhead offers cyclones
   * that have no marker on the map at that hour and no advisory. So the list follows the
   * timeline, and a storm appears as the playhead reaches its track and leaves when it
   * passes the end.
   *
   * The same filter the map applies to a click, so the two cannot offer different sets.
   */
  const atThisHour = useMemo(() => stormsAtOffset(storms, offsetHours), [storms, offsetHours])
  const sorted = useMemo(
    () => [...atThisHour].sort((left, right) => left.id.localeCompare(right.id)),
    [atThisHour],
  )
  const shownAdvisory = useMemo(
    () => (selected && advisoryMatchesTrack(selected, advisory, detectedCentre) ? advisory : null),
    [selected, advisory, detectedCentre],
  )
  const [pickerOpen, setPickerOpen] = useState(false)
  const [audioActionSlot, setAudioActionSlot] = useState<HTMLDivElement | null>(null)
  // The mobile metadata line says only "automated, for reference"; this opens the full
  // advisory disclaimer without putting the long sentence in a 344px header.
  const [disclaimerOpen, setDisclaimerOpen] = useState(false)
  useEffect(() => {
    if (!disclaimerOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDisclaimerOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [disclaimerOpen])
  // Track the storm the collapse belongs to rather than clearing a boolean in an effect.
  // A different storm makes `minimized` false in the same render, and the state catches
  // up with that id so the new panel cannot open in the old storm's collapsed mode.
  const [panelState, setPanelState] = useState({
    stormId: selected?.id ?? null,
    minimized: false,
  })
  const selectedId = selected?.id ?? null
  const stormChanged = panelState.stormId !== selectedId
  const minimized = stormChanged ? false : panelState.minimized
  if (stormChanged) {
    // This is the supported "adjust state when a prop changes" pattern, not a render
    // side effect: the condition is false again on the re-render it schedules.
    setPanelState({ stormId: selectedId, minimized: false })
  }

  // The header states what the agency currently measures, not the strength at the
  // playhead. The model's forecast is a different claim, and switching the label at
  // every step made one storm appear to change category as the reader scrubbed. A
  // category the agency did not publish stays absent; the forecast's wind is never
  // promoted into its place.
  const current = useMemo(() => currentAuthority(selected), [selected])
  const categoryText = current
    ? categoryLabel(current.category, language) ||
      (current.windKmh !== undefined ? hkoCategory(current.windKmh, language) : '')
    : ''

  // The advisory's own issue time. A run-level advisory was written once, so its stamp does
  // not move with the playhead; a run carrying the older per-step entries still resolves the
  // nearest step, which is what the body beside it reads.
  const issuedAt = useMemo(() => {
    if (!shownAdvisory) return ''
    const runLevel = advisoryReport(shownAdvisory, language)
    if (runLevel) return runLevel.issuedLocal ?? ''
    const step = advisoryStepAt(shownAdvisory, offsetHours)
    return step?.translations?.[language]?.issuedLocal ?? ''
  }, [shownAdvisory, offsetHours, language])

  const updateTime =
    (publishedAt && formatAdvisoryUpdateTime(publishedAt, language)) || issuedAt
  const updateTimeShort =
    (publishedAt &&
      formatAdvisoryUpdateTime(publishedAt, language, { includeDate: false })) ||
    issuedAt.split(' ').pop() ||
    issuedAt
  const updateSentence = translate(language, 'cyclone.updated', { time: updateTime })
  const updateSentenceShort = translate(language, 'cyclone.updatedMobile', {
    time: updateTimeShort,
  })

  if (!selected) {
    return (
      <section className={PANEL} aria-label={language === 'zh-Hant' ? '熱帶氣旋' : 'Tropical cyclone'}>
        {loading ? (
          <p className="cyclone-loading" role="status">
            <svg className="cyclone-loading-spinner" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="8" r="6.5" fill="none" strokeWidth="2.5" stroke="currentColor" strokeDasharray="30 12" strokeLinecap="round" />
            </svg>
            {language === 'zh-Hant' ? '載入熱帶氣旋…' : 'Loading cyclones…'}
          </p>
        ) : (
          <p className="m-0 text-[11.5px] text-ink-dim">
            {language === 'zh-Hant' ? '此執行階段未追蹤氣旋。' : 'No cyclones tracked in this run.'}
          </p>
        )}
      </section>
    )
  }

  const code = stormCode(selected)
  const name = stormName(selected, language)
  // Minimized has no category row, so the title keeps the full label instead of losing
  // the T-number with the row that normally carries it.
  const titleName = minimized ? displayName(selected, language) : name
  const showCode = !minimized && code !== name

  return (
    <>
    <section
      className={`${PANEL}${minimized ? ' is-minimized' : ''}`}
      aria-label={language === 'zh-Hant' ? '熱帶氣旋' : 'Tropical cyclone'}
    >
      {/*
        One title row: the name and a chevron that means "this opens something". The step
        controls are in the foot now, at both widths.

        The chevron is drawn over the select rather than beside it, and does not take
        pointer events, so tapping it taps the select underneath. A chevron rendered as
        a sibling would look like it opens the menu and would not.
      */}
      {/*
        Two lines: the category and the agency designation above, the storm's name below.
        A reader glancing at the panel needs to know which cyclone and how strong it is;
        keeping the T-number beside the category leaves the name as the heading it looks
        like, instead of a name with a code in brackets attached to it.

        The chevron opens a picker rather than a select. The storms are grouped by sea and a
        native select cannot group -- it would flatten a dozen systems into one list, and the
        grouping is the only thing that makes a list of that many navigable.

        The lead time is no longer stated here. The advisory says the time in words, in both
        languages, and a second copy above it is the kind of thing that drifts out of step
        with the first.
      */}
      <header className="cyclone-header">
        {!minimized && (categoryText || showCode) ? (
          <p className="cyclone-category">
            {categoryText}
            {showCode ? (
              <span className={`cyclone-category-code${categoryText ? '' : ' is-only'}`}>
                {code}
              </span>
            ) : null}
          </p>
        ) : null}
        {/* The way out and the collapse control share the panel's corner. The minimize
            button sits one place left of the close button so the pair reads as window
            controls rather than as two unrelated actions. */}
        <div className="cyclone-header-actions">
          <button
            type="button"
            className="cyclone-minimize"
            aria-label={t(minimized ? 'cyclone.maximize' : 'cyclone.minimize')}
            title={t(minimized ? 'cyclone.maximize' : 'cyclone.minimize')}
            aria-expanded={!minimized}
            onClick={() =>
              setPanelState((state) => ({ ...state, minimized: !state.minimized }))
            }
          >
            {minimized ? (
              <Maximize2 aria-hidden="true" size={15} />
            ) : (
              <Minus aria-hidden="true" size={16} />
            )}
          </button>
          {/* The way out hides the whole panel, not just the prose; the map markers are
              how a reader comes back. */}
          <button
            type="button"
            className="cyclone-close"
            aria-label={language === 'zh-Hant' ? '收起建議' : 'Hide the advisory'}
            title={language === 'zh-Hant' ? '收起建議' : 'Hide the advisory'}
            onClick={onClose}
          >
            <X aria-hidden="true" size={16} />
          </button>
        </div>
        <div className="cyclone-title-row">
          {/*
            The whole row opens the picker -- the name, the chevron, the space between them.

            It was the chevron alone, and a chevron is the smallest thing on the panel: a
            16px target that has to be hit, while the name beside it is 15px of type that
            looks like the most tappable thing on the screen. On a phone it is worse, where
            the whole widget is the reader's way back to a different storm once they have
            closed the sheet.

            One button rather than the name inside a button: the chevron is drawn inside it
            rather than beside it, because a caret that is not part of the thing it belongs to
            is a caret that can be missed.
          */}
          <button
            ref={selectorRef}
            type="button"
            className="cyclone-selector"
            aria-label={language === 'zh-Hant' ? '選擇熱帶氣旋' : 'Choose a tropical cyclone'}
            aria-haspopup="listbox"
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((open) => !open)}
          >
            <h2 className="cyclone-name">{titleName}</h2>
            <ChevronDown aria-hidden="true" size={18} className="cyclone-chevron" />
          </button>
          {showRecenter && onRecenter ? (
            <button
              type="button"
              className="cyclone-recenter"
              aria-label={t('cyclone.recenter')}
              title={t('cyclone.recenter')}
              onClick={onRecenter}
            >
              <LocateFixed aria-hidden="true" size={17} />
            </button>
          ) : null}
          {/* The narration control is rendered here by AdvisoryPanel through a portal, so
              its playback state stays with the advisory while its button sits on the
              storm's name row. */}
          <div className="cyclone-audio-slot" ref={setAudioActionSlot} />
        </div>
      </header>

      {/* Everything below the header, and the only part that scrolls.

          One scroll container rather than the panel itself: a reader who scrolls the
          advisory on a phone used to take the storm's name off the top of the sheet with
          it, and then had to scroll back to find out which cyclone they were reading about.
          The header and the foot are the panel's fixed frame -- which storm, and how to move
          through its hours -- so they stay where they are and only the prose moves between
          them. The issue stamp and disclaimer are part of the prose: they scroll away with
          the advisory instead of taking a fixed strip at the top of the card. */}
      <div className="cyclone-scroll">
        {shownAdvisory && updateTime ? (
          <div className="cyclone-meta">
            <span className="cyclone-meta-desktop">{updateSentence}</span>
            <button
              type="button"
              className="cyclone-meta-mobile"
              aria-haspopup="dialog"
              aria-expanded={disclaimerOpen}
              onClick={() => setDisclaimerOpen(true)}
            >
              {updateSentenceShort}
            </button>
          </div>
        ) : null}
        {shownAdvisory ? (
        <AdvisoryPanel
          advisory={shownAdvisory}
          offsetHours={offsetHours}
          language={language}
          t={t}
          activeLayer={activeLayer}
          onSelectLayer={onSelectLayer}
          onJumpToTime={onJumpToTime}
          onOpenSatelliteImage={onOpenSatelliteImage}
          runTime={runTime}
          audioBaseUrl={audioBaseUrl}
          audioActionTarget={audioActionSlot}
          compact
        />
      ) : null}

      {/*
       * Said here rather than nowhere, because the alternative is a panel with a hole in it.
       *
       * A storm outside the northwest Pacific has no agency writing analysis for it, so
       * there is nothing for `AdvisoryPanel` to render and the panel below the header went
       * blank -- which reads as the storm being broken rather than as its basin having no
       * advisory. One sentence says which, and says it once, for every storm that lacks
       * one. Not a substitute for the advisory: the wind, the pressure and the track are
       * still on the panel and on the map.
       */}
      {!shownAdvisory ? (
        <p className="cyclone-issued">
          {t('cyclone.noAdvisory')}
        </p>
      ) : null}

      {onStartTour && shownAdvisory ? (
        <div className="cyclone-tour">
          <button
            type="button"
            id="cyclone-tour-start"
            className="cyclone-tour-button"
            onClick={onStartTour}
            disabled={!tourStatus?.enabled}
            aria-describedby={tourStatus?.reason ? 'cyclone-tour-reason' : undefined}
          >
            <Compass aria-hidden="true" size={15} />
            <span>{t('tour.start')}</span>
          </button>
          {tourStatus && !tourStatus.enabled ? (
            <p id="cyclone-tour-reason" className="cyclone-tour-hint is-disabled">
              {tourStatus.reason ?? t('tour.unavailable')}
            </p>
          ) : null}
        </div>
      ) : null}
      </div>

      {/*
        The foot of the desktop panel: the two buttons that move the playhead.

        On a phone the foot is hidden. The timeline is on screen below the card now, with
        its own playhead clock and a scrubber, so a second pair of six-hour controls and a
        second copy of the hour would be a bar of chrome over the prose. On a desktop the
        timeline is also on screen, but the panel is tall and the buttons at its foot are
        where they have always been.

        Outside the scroller, so the controls stay put while the prose moves under them.
        The issue stamp and disclaimer scroll with the prose, so the foot no longer
        depends on where they happen to be.
      */}
      <div className="cyclone-foot">
        <div className="cyclone-steps">
          <button
            type="button"
            className="cyclone-step-button"
            onClick={() => onStep(-1)}
            disabled={previousOffsetHours === null}
            aria-label={language === 'zh-Hant' ? '前六小時' : 'Six hours earlier'}
          >
            <ChevronLeft aria-hidden="true" size={14} />
            <span>{language === 'zh-Hant' ? '6 小時' : '6 hour'}</span>
          </button>
          <button
            type="button"
            className="cyclone-step-button"
            onClick={() => onStep(1)}
            disabled={nextOffsetHours === null}
            aria-label={language === 'zh-Hant' ? '後六小時' : 'Six hours later'}
          >
            <span>{language === 'zh-Hant' ? '6 小時' : '6 hour'}</span>
            <ChevronRight aria-hidden="true" size={14} />
          </button>
        </div>
      </div>
    </section>

    {disclaimerOpen && shownAdvisory && !minimized
      ? createPortal(
          <div
            className="cyclone-disclaimer-backdrop"
            role="presentation"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) setDisclaimerOpen(false)
            }}
          >
            <div
              className="cyclone-disclaimer-dialog glass-card"
              role="dialog"
              aria-modal="true"
              aria-label={t('advisory.disclaimerTitle')}
            >
              <button
                type="button"
                className="cyclone-disclaimer-close"
                aria-label={t('advisory.close')}
                onClick={() => setDisclaimerOpen(false)}
              >
                <X aria-hidden="true" size={14} />
              </button>
              <p className="cyclone-disclaimer-body">{updateSentence}</p>
            </div>
          </div>,
          document.body,
        )
      : null}

    {pickerOpen ? (
      <StormPicker
        storms={sorted}
        selected={selected}
        language={language}
        anchorRef={selectorRef}
        onSelect={onSelect}
        onClose={() => setPickerOpen(false)}
      />
    ) : null}
    </>
  )
  }


export default CyclonePanel
