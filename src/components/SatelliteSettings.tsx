import { useState } from 'react'
import { RotateCcw, RefreshCw } from 'lucide-react'

import { clearSatelliteCache } from '../lib/satelliteCache'
import { defaultSatelliteStepMinutes, type SatelliteProduct } from '../lib/satellite'

/**
 * The controls that belong to the observed satellite layer.
 *
 * These live inside the main Settings dialog rather than in a dialog of their own:
 * the gear in the title row is the one place a reader expects preferences, and the
 * legend already carries the current observation time and a refresh action.
 */
export const SatelliteSettingsControls = ({
  product,
  spanHours,
  stepMinutes,
  opacity,
  hasCoverage = true,
  onChangeSpan,
  onChangeStep,
  onChangeOpacity,
  onRefresh,
  onOpenInset,
  t,
}: {
  product: SatelliteProduct
  spanHours: number
  stepMinutes: number
  opacity: number
  /** Whether the active map viewport intersects this product. */
  hasCoverage?: boolean
  onChangeSpan: (hours: number) => void
  onChangeStep: (minutes: number) => void
  onChangeOpacity: (opacity: number) => void
  onRefresh: () => void
  onOpenInset?: () => void
  t: (key: string, params?: Record<string, string | number>) => string
}) => {
  const [cacheState, setCacheState] = useState<'idle' | 'busy' | 'cleared' | 'failed'>('idle')
  const spans = product.daily ? [0, 24, 48, 72, 168] : [0, 6, 12, 24, 48, 72]
  const steps = product.daily ? [1440] : [10, 30, 60]
  const spanLabel = (hours: number) =>
    hours === 0
      ? t('satellite.spanAll')
      : hours >= 168
        ? t('satellite.spanDays', { days: Math.round(hours / 24) })
        : t('satellite.spanValue', { hours })

  const clearCache = async () => {
    setCacheState('busy')
    try {
      await clearSatelliteCache()
      setCacheState('cleared')
    } catch {
      setCacheState('failed')
    }
  }

  return (
    <section className="satellite-settings-controls" aria-label={t('satellite.settings')}>
      <div className="settings-section-heading">
        <span className="eyebrow">{t('satellite.group')}</span>
        <strong>{t(product.labelKey)}</strong>
      </div>

      <div className="settings-options satellite-settings-options">
        <label className="locale-field" htmlFor="satellite-span">
          <span>{t('satellite.span')}</span>
          <select
            id="satellite-span"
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

        <label className="locale-field" htmlFor="satellite-step">
          <span>{t('satellite.step')}</span>
          <select
            id="satellite-step"
            value={steps.includes(stepMinutes) ? stepMinutes : defaultSatelliteStepMinutes(product)}
            onChange={(event) => onChangeStep(Number(event.target.value))}
            disabled={product.daily}
          >
            {steps.map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes >= 1440
                  ? t('satellite.daily')
                  : t('satellite.stepValue', { minutes })}
              </option>
            ))}
          </select>
        </label>

        <div className="range-control satellite-settings-opacity">
          <div className="range-label">
            <span>{t('satellite.opacity')}</span>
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
          {onOpenInset ? (
            <button type="button" className="cyclone-step-button satellite-inset-open" onClick={onOpenInset}>
              {t('satellite.inset.open')}
            </button>
          ) : null}
          <button type="button" className="cyclone-step-button satellite-cache" onClick={() => void clearCache()}>
            <RotateCcw aria-hidden="true" size={13} />
            {cacheState === 'busy' ? t('satellite.cacheClearing') : t('satellite.clearCache')}
          </button>
          <button type="button" className="cyclone-step-button satellite-refresh" onClick={onRefresh}>
            <RefreshCw aria-hidden="true" size={13} />
            {t('satellite.refresh')}
          </button>
        </div>
        {cacheState === 'cleared' ? (
          <span className="satellite-settings-note">{t('satellite.cacheCleared')}</span>
        ) : null}
        {cacheState === 'failed' ? (
          <span className="satellite-settings-note is-failed">{t('satellite.cacheFailed')}</span>
        ) : null}
        {!hasCoverage ? (
          <span className="satellite-settings-note is-warning">
            {t('satellite.noCoverageView')}
          </span>
        ) : null}
      </div>
    </section>
  )
}
