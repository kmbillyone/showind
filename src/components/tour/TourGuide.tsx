import { useEffect, useRef, useState } from 'react'
import { LocateFixed } from 'lucide-react'
import { useI18n } from '../../lib/LanguageProvider'
import { copyFor, formatTourHeroTime } from '../../lib/tour/format'
import type { ResolvedTourScene } from '../../lib/tour/layers'
import type { MapTourApi, Tour, TourPhase } from '../../lib/tour/types'
import type { SatelliteObservation, TropicalStorm } from '../../types/weather'
import { displayName } from '../../lib/stormRegions'
import { GuideFrame } from './GuideFrame'
import { TourCallouts } from './TourCallouts'
import { TourControls, TourPanel } from './TourPanel'
import { TourExitDialog } from './TourExitDialog'

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
  )
}

const useMobile = (): boolean => {
  const [mobile, setMobile] = useState(() =>
    typeof window === 'undefined' ? false : window.matchMedia('(max-width: 760px)').matches,
  )
  useEffect(() => {
    const media = window.matchMedia('(max-width: 760px)')
    const update = () => setMobile(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return mobile
}

export const TourGuide = ({
  tour,
  storm,
  satelliteObservation,
  index,
  phase,
  scene,
  loading,
  layerError,
  settled,
  refocusVisible,
  exitPrompt,
  complete,
  mapApi,
  reducedMotion,
  lowPower,
  onClose,
  onPrevious,
  onNext,
  onFinish,
  onGoTo,
  onRefocus,
  onOpenLayer,
  onReplay,
  onReturnAdvisory,
  onRestore,
  onKeep,
}: {
  tour: Tour
  storm: TropicalStorm | null
  satelliteObservation?: SatelliteObservation | null
  index: number
  phase: TourPhase
  scene: ResolvedTourScene | null
  loading: boolean
  layerError: boolean
  settled: boolean
  refocusVisible: boolean
  exitPrompt: boolean
  complete: boolean
  mapApi: MapTourApi | null
  reducedMotion: boolean
  lowPower: boolean
  onClose: () => void
  onPrevious: () => void
  onNext: () => void
  onFinish: () => void
  onGoTo: (index: number) => void
  onRefocus: () => void
  onOpenLayer: (layer: string) => void
  onReplay: () => void
  onReturnAdvisory: () => void
  onRestore: () => void
  onKeep: () => void
}) => {
  const { t, language } = useI18n()
  const mobile = useMobile()
  const slide = tour.slides[index]
  const isLast = index >= tour.slides.length - 1
  const focusedOnce = useRef(false)

  useEffect(() => {
    if (phase === 'idle') {
      focusedOnce.current = false
      return
    }
    if (focusedOnce.current) return
    focusedOnce.current = true
    window.requestAnimationFrame(() => {
      document.getElementById('tour-slide-title')?.focus()
    })
  }, [phase])

  useEffect(() => {
    if (phase === 'idle' || exitPrompt) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key === 'ArrowRight' || event.key === ' ') {
        event.preventDefault()
        if (isLast) onFinish()
        else onNext()
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        onPrevious()
        return
      }
      if (event.key === 'r' || event.key === 'R') {
        event.preventDefault()
        onRefocus()
        return
      }
      const number = Number(event.key)
      if (Number.isInteger(number) && number >= 1 && number <= tour.slides.length) {
        event.preventDefault()
        onGoTo(number - 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [exitPrompt, index, isLast, onClose, onFinish, onGoTo, onNext, onPrevious, onRefocus, phase, tour.slides.length])

  if (!slide) return null
  const hero = formatTourHeroTime(slide.validTime, language)
  const heroName = storm ? displayName(storm, language) : ''
  const heroDesignation = storm?.internationalNumber ?? storm?.jtwcNumber ?? storm?.id ?? ''

  return (
    <div
      className="tour-guide"
      data-mobile={mobile ? 'true' : undefined}
      data-low-power={lowPower ? 'true' : undefined}
      data-reduced-motion={reducedMotion ? 'true' : undefined}
      {...(phase === 'starting' ? { 'data-starting': 'true' } : {})}
    >
      <GuideFrame
        lowPower={lowPower}
        serious={false}
        onClose={onClose}
      />

      {heroName ? (
        <div className="tour-map-hero">
          <p className="tour-map-hero-name">{heroName}</p>
          <p className="tour-map-hero-time">
            <strong>{hero.day}</strong>
            <span>{hero.clock} {hero.zone}</span>
            {heroDesignation && heroDesignation !== heroName ? (
              <span className="tour-map-hero-designation">{heroDesignation}</span>
            ) : null}
          </p>
        </div>
      ) : null}

      <TourPanel
        tour={tour}
        slide={slide}
        satelliteObservation={satelliteObservation}
        loading={loading}
        layerError={layerError}
        isLast={isLast}
        onOpenLayer={onOpenLayer}
        onReplay={onReplay}
        onReturnAdvisory={onReturnAdvisory}
      />

      <TourControls
        tour={tour}
        index={index}
        isLast={isLast}
        disabled={phase === 'starting' || phase === 'ending'}
        onPrevious={onPrevious}
        onNext={onNext}
        onFinish={onFinish}
        onGoTo={onGoTo}
      />

      {refocusVisible && phase === 'active' ? (
        <button type="button" className="tour-refocus" onClick={onRefocus}>
          <LocateFixed aria-hidden="true" size={15} />
          <span>{t('tour.refocus')}</span>
        </button>
      ) : null}

      <TourCallouts
        key={slide.id}
        slide={slide}
        storm={storm}
        satelliteObservation={satelliteObservation}
        mapApi={mapApi}
        enabled={settled && phase === 'active'}
        mobile={mobile}
        showHkDistance={scene?.showHkDistance ?? false}
      />

      <p className="tour-sr-only" aria-live="polite">
        {copyFor(slide.title, language)} · {t('tour.page', {
          current: index + 1,
          total: tour.slides.length,
        })}
      </p>

      {exitPrompt ? (
        <TourExitDialog complete={complete} onRestore={onRestore} onKeep={onKeep} />
      ) : null}
    </div>
  )
}
