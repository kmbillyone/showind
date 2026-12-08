import { X } from 'lucide-react'
import { useI18n } from '../../lib/LanguageProvider'

export const GuideFrame = ({
  lowPower,
  serious,
  onClose,
}: {
  lowPower: boolean
  serious: boolean
  onClose: () => void
}) => {
  const { t } = useI18n()
  return (
    <div className="tour-frame">
      <div className="tour-frame-line" />
      <span className="tour-corner tour-corner-tl" />
      <span className="tour-corner tour-corner-tr" />
      <span className="tour-corner tour-corner-bl" />
      <span className="tour-corner tour-corner-br" />

      <header className="tour-topbar flex items-center gap-3">
        <span className="tour-status">
          <span className="tour-status-light" />
          {t('tour.status')}
        </span>
        <span className="tour-title">
          {serious ? t('tour.title') : `ShoWIND 風報 ${t('tour.title')}`}
        </span>
        <button
          type="button"
          className="tour-close"
          aria-label={t('tour.close')}
          title={t('tour.close')}
          onClick={onClose}
        >
          <X aria-hidden="true" size={16} strokeWidth={1.8} />
          <span>{t('tour.close')}</span>
        </button>
      </header>

      {lowPower ? <span className="tour-sr-only" data-tour-low-power="true" /> : null}
    </div>
  )
}
