import { useEffect } from 'react'
import { useI18n } from '../../lib/LanguageProvider'

export const TourExitDialog = ({
  complete,
  onRestore,
  onKeep,
}: {
  complete: boolean
  onRestore: () => void
  onKeep: () => void
}) => {
  const { t } = useI18n()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onRestore()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onRestore])
  return (
    <div className="tour-dialog-backdrop">
      <div className="tour-dialog" role="dialog" aria-modal="true" aria-labelledby="tour-dialog-title">
        <h2 id="tour-dialog-title" className="tour-dialog-title">
          {complete ? t('tour.dialog.completeTitle') : t('tour.dialog.title')}
        </h2>
        <p className="tour-dialog-body">
          {complete ? t('tour.dialog.completeBody') : t('tour.dialog.body')}
        </p>
        <div className="tour-dialog-actions">
          <button type="button" className="tour-secondary" onClick={onRestore} autoFocus>
            {t('tour.dialog.restore')}
          </button>
          <button type="button" className="tour-primary" onClick={onKeep}>
            {t('tour.dialog.keep')}
          </button>
        </div>
      </div>
    </div>
  )
}
