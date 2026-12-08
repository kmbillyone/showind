import { useEffect, useMemo } from 'react'
import { X } from 'lucide-react'

import { useI18n } from '../lib/LanguageProvider'
import { manifestUrl } from '../lib/forecast'
import type { SatelliteEvidenceImage } from '../types/weather'

export const SatelliteEvidenceDialog = ({
  image,
  baseUrl,
  onClose,
}: {
  image: SatelliteEvidenceImage | null
  baseUrl?: string
  onClose: () => void
}) => {
  const { t, language } = useI18n()
  const url = useMemo(() => {
    if (!image) return ''
    try {
      return new URL(image.url, baseUrl ?? new URL(manifestUrl(), window.location.href)).toString()
    } catch {
      return image.url
    }
  }, [baseUrl, image])

  useEffect(() => {
    if (!image) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [image, onClose])

  if (!image) return null
  const observed = image.observedAt
    ? new Intl.DateTimeFormat(language === 'zh-Hant' ? 'zh-HK' : 'en-GB', {
        timeZone: 'Asia/Hong_Kong',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(image.observedAt))
    : null

  return (
    <div className="article-backdrop" role="presentation" onClick={onClose}>
      <div
        className="article-dialog satellite-evidence-dialog glass-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('replay.imageTitle')}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="article-header">
          <h2 className="article-title">{t('replay.imageTitle')}</h2>
          <button
            type="button"
            className="article-close"
            onClick={onClose}
            aria-label={t('replay.close')}
          >
            <X aria-hidden="true" size={16} />
          </button>
        </header>
        <figure className="satellite-evidence-figure">
          <img src={url} alt={t('replay.imageAlt')} />
          <figcaption>
            <span>
              {t('replay.imageSource')}: {image.source || 'Himawari-9 AHI B13'}
            </span>
            {observed ? (
              <span>
                {t('replay.imageTime')}: {observed}
              </span>
            ) : null}
            {image.temperatureRangeK ? (
              <span>
                {t('replay.imageRange')}: {image.temperatureRangeK[0]}–{image.temperatureRangeK[1]} K
              </span>
            ) : null}
          </figcaption>
        </figure>
        <p className="article-caveat">{t('replay.imageHint')}</p>
      </div>
    </div>
  )
}
