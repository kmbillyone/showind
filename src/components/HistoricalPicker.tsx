import { useEffect, useState } from 'react'
import { History, Radio, Sparkles, X } from 'lucide-react'

import { useI18n } from '../lib/LanguageProvider'
import {
  fetchHistoricalIndex,
  formatSlotSize,
  historicalPageUrl,
} from '../lib/historical'
import type { HistoricalSlot } from '../types/weather'

const ComponentBadge = ({ ok, label }: { ok: boolean; label: string }) => (
  <span className={ok ? 'historical-badge is-ok' : 'historical-badge'}>
    {label}
  </span>
)

export const HistoricalPicker = ({
  open,
  onClose,
  currentSlotId,
}: {
  open: boolean
  onClose: () => void
  currentSlotId?: string
}) => {
  const { t } = useI18n()
  const [slots, setSlots] = useState<HistoricalSlot[]>([])
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return undefined
    const controller = new AbortController()
    void fetchHistoricalIndex(controller.signal)
      .then((value) => {
        setSlots(value)
        setStatus('ready')
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setError(reason instanceof Error ? reason.message : t('replay.error'))
        setStatus('error')
      })
    return () => controller.abort()
  }, [open, t])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="article-backdrop" role="presentation" onClick={onClose}>
      <div
        className="article-dialog historical-dialog glass-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('replay.title')}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="article-header">
          <h2 className="article-title">
            <History aria-hidden="true" size={18} />
            {t('replay.title')}
          </h2>
          <button
            type="button"
            className="article-close"
            onClick={onClose}
            aria-label={t('replay.close')}
          >
            <X aria-hidden="true" size={16} />
          </button>
        </header>
        <p className="article-body">{t('replay.intro')}</p>

        <button
          type="button"
          className="historical-live-row"
          onClick={() => window.location.assign(historicalPageUrl(null))}
        >
          <span>
            <strong>{t('replay.live')}</strong>
            <small>{t('replay.liveHint')}</small>
          </span>
        </button>

        {status === 'loading' || status === 'idle' ? (
          <p className="article-caveat">{t('replay.loading')}</p>
        ) : status === 'error' ? (
          <p className="article-caveat">
            {t('replay.error')}
            {error ? ` · ${error}` : ''}
          </p>
        ) : slots.length === 0 ? (
          <p className="article-caveat">{t('replay.empty')}</p>
        ) : (
          <div className="historical-list">
            {slots.map((slot) => {
              const components = slot.components ?? {}
              const advisory = components.advisory === 'ok'
              const aiStatus = String(components.environmentAi ?? '')
              const ai = aiStatus === 'ok'
              const aiShort = aiStatus === 'short_track'
              const satellite = Number(components.satelliteImages ?? 0) > 0
              return (
                <button
                  key={slot.slotId}
                  type="button"
                  className={`historical-row${slot.slotId === currentSlotId ? ' historical-row-current' : ''}`}
                  onClick={() => window.location.assign(historicalPageUrl(slot.slotId))}
                >
                  <span className="historical-row-main">
                    <strong>{slot.label}</strong>
                    <small>
                      {slot.init.replace('T', ' ').replace('Z', ' UTC')} · +{slot.hours}h ·{' '}
                      {t('replay.opens', { hours: slot.openingOffsetHours })} ·{' '}
                      {formatSlotSize(slot.sizeBytes)}
                    </small>
                  </span>
                  <span className="historical-row-badges">
                    <ComponentBadge ok={advisory} label={t('replay.advisory')} />
                    <ComponentBadge
                      ok={ai || aiShort}
                      label={aiShort ? t('replay.aiShort') : t('replay.ai')}
                    />
                    <ComponentBadge ok={satellite} label={t('replay.satellite')} />
                    {advisory ? null : <Radio size={12} aria-hidden="true" />}
                    {ai ? <Sparkles size={12} aria-hidden="true" /> : null}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
