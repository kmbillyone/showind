import type { Tour, TourSlide } from './types'

/**
 * Hand-written corrections for a specific storm.
 *
 * The generator is the default, not a constraint. An override may replace the wording,
 * the camera, the callouts or the "how to read" line for a slide, keyed by the storm's
 * id and the slide's stable id. Arrays replace; camera and layer objects merge.
 */
export type TourSlideOverride = {
  title?: TourSlide['title']
  body?: TourSlide['body']
  lookFor?: TourSlide['lookFor']
  camera?: Partial<TourSlide['camera']>
  layers?: Partial<TourSlide['layers']>
  callouts?: TourSlide['callouts']
  advisoryLink?: TourSlide['advisoryLink']
  uncertaintyNote?: TourSlide['uncertaintyNote']
}

export type TourOverrides = Record<string, Record<string, TourSlideOverride>>

const mergeSlide = (slide: TourSlide, override: TourSlideOverride): TourSlide => ({
  ...slide,
  ...(override.title === undefined ? {} : { title: override.title }),
  ...(override.body === undefined ? {} : { body: override.body }),
  ...(override.lookFor === undefined ? {} : { lookFor: override.lookFor }),
  ...(override.callouts === undefined ? {} : { callouts: override.callouts }),
  ...(override.advisoryLink === undefined ? {} : { advisoryLink: override.advisoryLink }),
  ...(override.uncertaintyNote === undefined
    ? {}
    : { uncertaintyNote: override.uncertaintyNote }),
  camera: { ...slide.camera, ...(override.camera ?? {}) },
  layers: { ...slide.layers, ...(override.layers ?? {}) },
})

export const applyTourOverrides = (
  tour: Tour,
  overrides: Record<string, TourSlideOverride> | undefined,
): Tour => {
  if (!overrides) return tour
  return {
    ...tour,
    slides: tour.slides.map((slide) =>
      overrides[slide.id] ? mergeSlide(slide, overrides[slide.id]) : slide,
    ),
  }
}

/**
 * The override table for this deployment.
 *
 * Kept empty until a particular storm needs a human-written briefing. The type is the
 * contract for adding one; an editor is deliberately out of scope.
 */
export const TOUR_OVERRIDES: TourOverrides = {}
