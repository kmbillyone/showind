import { useState } from 'react'
import { ChevronLeft, ChevronRight, LoaderCircle, TriangleAlert } from 'lucide-react'
import { useI18n } from '../../lib/LanguageProvider'
import {
  copyFor,
  formatTourMoment,
  formatTourNodeTime,
} from '../../lib/tour/format'
import type { Language } from '../../lib/i18n'
import type { SatelliteObservation } from '../../types/weather'
import { satelliteAnnotationModel } from '../../lib/satelliteAnnotations'
import type { Tour, TourSlide } from '../../lib/tour/types'
import { splitAdvisoryLinks } from '../../lib/advisoryLinks'

const text = copyFor

const TOUR_LINKS: Record<Language, { term: string; layer: string }[]> = {
  'zh-Hant': [
    { term: '副熱帶高壓脊', layer: 'gh500' },
    { term: '副高邊緣', layer: 'gh500' },
    { term: '脊線', layer: 'gh500' },
    { term: '高壓脊', layer: 'gh500' },
    { term: '西風槽', layer: 'gh500' },
    { term: '槽前脊', layer: 'gh500' },
    { term: '鞍區', layer: 'gh500' },
    { term: '位勢高度', layer: 'gh500' },
    { term: '高層外流', layer: 'div200' },
    { term: '高層流出', layer: 'div200' },
    { term: '低層流入', layer: 'div850' },
    { term: '低層入流', layer: 'div850' },
    { term: '垂直風切', layer: 'shear200to850' },
    { term: '風切', layer: 'shear200to850' },
    { term: '海面溫度', layer: 'sst' },
    { term: '海溫', layer: 'sst' },
    { term: '水氣', layer: 'tcw' },
    { term: '濕度', layer: 'tcw' },
    { term: '雨量', layer: 'tp6h' },
  ],
  en: [
    { term: 'subtropical high edge', layer: 'gh500' },
    { term: 'subtropical ridge', layer: 'gh500' },
    { term: 'ridge line', layer: 'gh500' },
    { term: 'ridge', layer: 'gh500' },
    { term: 'midlatitude trough', layer: 'gh500' },
    { term: 'trough', layer: 'gh500' },
    { term: 'westerlies', layer: 'gh500' },
    { term: 'upper-level outflow', layer: 'div200' },
    { term: 'upper outflow', layer: 'div200' },
    { term: 'low-level inflow', layer: 'div850' },
    { term: 'vertical wind shear', layer: 'shear200to850' },
    { term: 'shear', layer: 'shear200to850' },
    { term: 'sea surface temperature', layer: 'sst' },
    { term: 'sst', layer: 'sst' },
    { term: 'moisture', layer: 'tcw' },
    { term: 'humidity', layer: 'tcw' },
    { term: 'rainfall', layer: 'tp6h' },
  ],
}

const LinkedText = ({
  value,
  language,
  onOpenLayer,
}: {
  value: string
  language: Language
  onOpenLayer?: (layer: string) => void
}) => {
  if (!onOpenLayer) return <>{value}</>
  const pieces = splitAdvisoryLinks(value, TOUR_LINKS[language])
  return (
    <>
      {pieces.map((piece, index) =>
        piece.link ? (
          <button
            key={`${index}-${piece.text}`}
            type="button"
            className="tour-link"
            onClick={() => onOpenLayer(piece.link!.layer)}
          >
            {piece.text}
          </button>
        ) : (
          <span key={`${index}-${piece.text}`}>{piece.text}</span>
        ),
      )}
    </>
  )
}

export const TourPanel = ({
  tour,
  slide,
  satelliteObservation,
  onOpenLayer,
  loading,
  layerError,
  isLast,
  onReplay,
  onReturnAdvisory,
}: {
  tour: Tour
  slide: TourSlide
  loading: boolean
  layerError: boolean
  isLast: boolean
  satelliteObservation?: SatelliteObservation | null
  onOpenLayer: (layer: string) => void
  onReplay: () => void
  onReturnAdvisory: () => void
}) => {
  const { t, language } = useI18n()
  const moment = formatTourMoment(slide.validTime, language)
  const body = slide.body.map((part) => text(part, language)).filter(Boolean)
  const [expanded, setExpanded] = useState(false)
  const [statsOpen, setStatsOpen] = useState(false)
  const satelliteModel =
    slide.satellite && satelliteObservation
      ? satelliteAnnotationModel(satelliteObservation, language)
      : null
  return (
    <aside
      className={`tour-panel flex flex-col${expanded ? ' tour-sheet-expanded' : ''}`}
      role="dialog"
      aria-modal="false"
      aria-labelledby="tour-slide-title"
    >
      <button
        type="button"
        className="tour-sheet-handle"
        aria-label={expanded ? t('tour.collapse') : t('tour.expand')}
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        <span aria-hidden="true" />
      </button>
      <div className="tour-panel-head">
        <div>
          <p className="tour-eyebrow">
            <span className="tour-block">▮</span>
            {t('tour.status')}
          </p>
          <h2 id="tour-slide-title" className="tour-slide-title" tabIndex={-1}>
            {text(slide.title, language)}
          </h2>
        </div>
        <span className="tour-page">
          {String(tour.slides.indexOf(slide) + 1).padStart(2, '0')} /{' '}
          {String(tour.slides.length).padStart(2, '0')}
        </span>
      </div>

      {slide.meta ? (
        <p className="tour-meta">{text(slide.meta, language)}</p>
      ) : null}

      <div className="tour-valid">
        <span className="tour-valid-label">
          {slide.timeKind === 'observed' ? t('tour.observedTime') : t('tour.valid')}
        </span>
        <strong>{moment.local}</strong>
      </div>

      {satelliteModel && satelliteObservation ? (
        <>
          <button
            type="button"
            className="tour-stats-button"
            onClick={() => setStatsOpen(true)}
          >
            {t('tour.satelliteStats')}
          </button>
          <dl className="tour-satellite-stats">
            <div>
              <dt>{t('satellite.inset.factEye')}</dt>
              <dd>
                {satelliteModel.eye
                  ? t('satellite.inset.eyeValue', { km: Math.round(satelliteModel.eye.diameterKm) })
                  : t('satellite.inset.noEye')}
              </dd>
            </div>
            <div>
              <dt>{t('satellite.inset.factCloud')}</dt>
              <dd>
                {t('satellite.inset.cloudValue', {
                  temp: satelliteModel.cloudTopC === null ? '—' : Math.round(satelliteModel.cloudTopC),
                  height:
                    satelliteModel.cloudTopHeightKm === null
                      ? '—'
                      : Math.round(satelliteModel.cloudTopHeightKm),
                })}
              </dd>
            </div>
            <div>
              <dt>{t('satellite.inset.factCdo')}</dt>
              <dd>
                {t('satellite.inset.cdoValue', {
                  symmetry: satelliteObservation.metrics.cdo?.symmetry ?? '—',
                  fraction:
                    satelliteObservation.metrics.cdo?.coldFraction == null
                      ? '—'
                      : Math.round(satelliteObservation.metrics.cdo.coldFraction * 100),
                })}
              </dd>
            </div>
            <div>
              <dt>{t('satellite.inset.factQuality')}</dt>
              <dd>
                {t('satellite.inset.validValue', {
                  percent:
                    satelliteObservation.metrics.validFraction == null
                      ? '—'
                      : Math.round(satelliteObservation.metrics.validFraction * 100),
                })}
              </dd>
            </div>
          </dl>
        </>
      ) : null}

      {statsOpen && satelliteModel && satelliteObservation ? (
        <div className="tour-stats-popover" role="dialog" aria-modal="false" aria-label={t('tour.satelliteStats')}>
          <div className="tour-stats-popover-head">
            <strong>{t('tour.satelliteStats')}</strong>
            <button type="button" onClick={() => setStatsOpen(false)} aria-label={t('tour.close')}>
              ×
            </button>
          </div>
          <dl className="tour-satellite-stats">
            <div>
              <dt>{t('satellite.inset.factEye')}</dt>
              <dd>
                {satelliteModel.eye
                  ? t('satellite.inset.eyeValue', { km: Math.round(satelliteModel.eye.diameterKm) })
                  : t('satellite.inset.noEye')}
              </dd>
            </div>
            <div>
              <dt>{t('satellite.inset.factCloud')}</dt>
              <dd>
                {t('satellite.inset.cloudValue', {
                  temp: satelliteModel.cloudTopC === null ? '—' : Math.round(satelliteModel.cloudTopC),
                  height:
                    satelliteModel.cloudTopHeightKm === null
                      ? '—'
                      : Math.round(satelliteModel.cloudTopHeightKm),
                })}
              </dd>
            </div>
            <div>
              <dt>{t('satellite.inset.factCdo')}</dt>
              <dd>
                {t('satellite.inset.cdoValue', {
                  symmetry: satelliteObservation.metrics.cdo?.symmetry ?? '—',
                  fraction:
                    satelliteObservation.metrics.cdo?.coldFraction == null
                      ? '—'
                      : Math.round(satelliteObservation.metrics.cdo.coldFraction * 100),
                })}
              </dd>
            </div>
            <div>
              <dt>{t('satellite.inset.factQuality')}</dt>
              <dd>
                {t('satellite.inset.validValue', {
                  percent:
                    satelliteObservation.metrics.validFraction == null
                      ? '—'
                      : Math.round(satelliteObservation.metrics.validFraction * 100),
                })}
              </dd>
            </div>
          </dl>
        </div>
      ) : null}

      <div className="tour-body">
        {body.map((paragraph, index) => (
          <p key={`${slide.id}-body-${index}`}>
            <LinkedText value={paragraph} language={language} onOpenLayer={onOpenLayer} />
          </p>
        ))}
        {loading ? (
          <p className="tour-loading" role="status">
            <LoaderCircle size={13} className="tour-spin" aria-hidden="true" />
            {t('tour.loading')}
          </p>
        ) : null}
        {layerError ? (
          <p className="tour-warning" role="status">
            <TriangleAlert size={13} aria-hidden="true" />
            {t('tour.layerUnavailable')}
          </p>
        ) : null}
      </div>

      {isLast ? (
        <div className="tour-end-actions">
          <button type="button" className="tour-secondary" onClick={onReplay}>
            {t('tour.replay')}
          </button>
          <button type="button" className="tour-secondary" onClick={onReturnAdvisory}>
            {t('tour.returnAdvisory')}
          </button>
        </div>
      ) : null}

    </aside>
  )
}

export const TourProgress = ({
  tour,
  index,
  onGoTo,
}: {
  tour: Tour
  index: number
  onGoTo: (index: number) => void
}) => {
  const { t, language } = useI18n()
  const maxLead = Math.max(1, ...tour.slides.map((slide) => slide.leadHours))
  return (
    <nav className="tour-progress" aria-label={t('tour.aria.progress')}>
      <div className="tour-progress-line" aria-hidden="true" />
      {tour.slides.map((slide, slideIndex) => {
        const left = Math.min(97, Math.max(3, (slide.leadHours / maxLead) * 100))
        return (
          <button
            key={`${slide.id}-progress`}
            type="button"
            className={`tour-node${slideIndex === index ? ' is-current' : ''}`}
            style={{ left: `${left}%` }}
            aria-label={`${t('tour.page', {
              current: slideIndex + 1,
              total: tour.slides.length,
            })} · ${text(slide.title, language)}`}
            title={`${formatTourNodeTime(slide.validTime, language)} · ${text(slide.title, language)}`}
            aria-current={slideIndex === index ? 'step' : undefined}
            onClick={() => onGoTo(slideIndex)}
          >
            <span className="tour-node-dot" />
            <span className="tour-node-time">{formatTourNodeTime(slide.validTime, language)}</span>
          </button>
        )
      })}
    </nav>
  )
}

export const TourControls = ({
  tour,
  index,
  isLast,
  disabled,
  onPrevious,
  onNext,
  onFinish,
  onGoTo,
}: {
  tour: Tour
  index: number
  isLast: boolean
  disabled: boolean
  onPrevious: () => void
  onNext: () => void
  onFinish: () => void
  onGoTo: (index: number) => void
}) => {
  const { t } = useI18n()
  return (
    <div className="tour-controls flex items-center gap-3">
      <button
        type="button"
        className="tour-nav-button"
        onClick={onPrevious}
        disabled={index <= 0 || disabled}
      >
        <ChevronLeft aria-hidden="true" size={16} />
        <span>{t('tour.previous')}</span>
      </button>
      <div className="tour-mobile-progress">
        {tour.slides.map((slide, slideIndex) => (
          <span
            key={`${slide.id}-dot`}
            className={slideIndex === index ? 'is-current' : undefined}
          />
        ))}
      </div>
      <TourProgress tour={tour} index={index} onGoTo={onGoTo} />
      <button
        type="button"
        className="tour-nav-button tour-next"
        onClick={isLast ? onFinish : onNext}
        disabled={disabled}
      >
        <span>{isLast ? t('tour.finish') : t('tour.next')}</span>
        {isLast ? null : <ChevronRight aria-hidden="true" size={16} />}
      </button>
    </div>
  )
}
