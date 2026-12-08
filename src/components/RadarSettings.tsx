import { RefreshCw } from 'lucide-react'

import type { RadarProduct } from '../lib/radar'

/**
 * The controls that belong to the observed radar layer.
 *
 * Kept in the main Settings dialog beside the satellite controls. Radar has fewer
 * knobs than satellite: the source fixes the window and the native interval, so the
 * reader chooses how much of it to loop and how strongly to paint it.
 */
export const RadarSettingsControls = ({
  product,
  bestMode = false,
  spanHours,
  stepMinutes,
  opacity,
  hasCoverage = true,
  onChangeSpan,
  onChangeStep,
  onChangeOpacity,
  onRefresh,
  t,
}: {
  product: RadarProduct
  /** The picker is on "Best radar" and the product below is its current choice. */
  bestMode?: boolean
  spanHours: number
  stepMinutes: number
  opacity: number
  /** Whether the active map viewport intersects this product. */
  hasCoverage?: boolean
  onChangeSpan: (hours: number) => void
  onChangeStep: (minutes: number) => void
  onChangeOpacity: (opacity: number) => void
  onRefresh: () => void
  t: (key: string, params?: Record<string, string | number>) => string
}) => {
  const spans = [...new Set([0, 1, 2, 3, product.maxSpanHours])]
    .filter((hours) => hours <= product.maxSpanHours)
    .sort((left, right) => left - right)
  const steps = [...new Set([product.cadenceMinutes, 10, 30, 60])]
    .filter((minutes) => minutes >= product.cadenceMinutes)
    .sort((left, right) => left - right)
  const spanLabel = (hours: number) =>
    hours === 0
      ? t('radar.spanAll')
      : t('radar.spanValue', { hours })

  return (
    <section className="satellite-settings-controls" aria-label={t('radar.settings')}>
      <div className="settings-section-heading">
        <span className="eyebrow">{bestMode ? t('radar.best') : t('radar.group')}</span>
        <strong>{t(product.labelKey)}</strong>
      </div>

      <div className="settings-options satellite-settings-options">
        <label className="locale-field" htmlFor="radar-span">
          <span>{t('radar.span')}</span>
          <select
            id="radar-span"
            value={spans.includes(spanHours) ? spanHours : spans[0]}
            onChange={(event) => onChangeSpan(Number(event.target.value))}
          >
            {spans.map((hours) => (
              <option key={hours} value={hours}>
                {spanLabel(hours)}
              </option>
            ))}
          </select>
        </label>

        <label className="locale-field" htmlFor="radar-step">
          <span>{t('radar.step')}</span>
          <select
            id="radar-step"
            value={steps.includes(stepMinutes) ? stepMinutes : steps[0]}
            onChange={(event) => onChangeStep(Number(event.target.value))}
          >
            {steps.map((minutes) => (
              <option key={minutes} value={minutes}>
                {t('radar.stepValue', { minutes })}
              </option>
            ))}
          </select>
        </label>

        <div className="range-control satellite-settings-opacity">
          <div className="range-label">
            <span>{t('radar.opacity')}</span>
            <strong>{Math.round(opacity * 100)}%</strong>
          </div>
          <input
            type="range"
            min="0.2"
            max="1"
            step="0.01"
            value={opacity}
            onChange={(event) => onChangeOpacity(Number(event.target.value))}
          />
        </div>

        <div className="satellite-settings-actions">
          <button type="button" className="cyclone-step-button satellite-refresh" onClick={onRefresh}>
            <RefreshCw aria-hidden="true" size={13} />
            {t('radar.refresh')}
          </button>
        </div>
        {!hasCoverage ? (
          <span className="satellite-settings-note is-warning">
            {t('radar.noCoverageView')}
          </span>
        ) : null}
      </div>
    </section>
  )
}
