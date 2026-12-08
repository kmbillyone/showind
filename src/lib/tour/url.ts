/**
 * Sharing and deep-linking a tour without a router.
 *
 * The rest of the app already reads its preferences from the query string. The tour
 * follows the same convention: `?tour=<stormId>&slide=<1-based index>`, while every
 * unrelated parameter is preserved.
 */
export interface TourRequest {
  stormId: string
  slide: number | null
}

export const readTourRequest = (search: string): TourRequest | null => {
  const params = new URLSearchParams(search)
  const stormId = params.get('tour')
  if (!stormId) return null
  const raw = params.get('slide')
  const parsed = raw === null ? null : Number(raw)
  return {
    stormId,
    slide: parsed !== null && Number.isFinite(parsed) ? Math.round(parsed) : null,
  }
}

const withParams = (search: string, change: (params: URLSearchParams) => void): string => {
  const params = new URLSearchParams(search)
  change(params)
  const query = params.toString()
  return query ? `?${query}` : ''
}

export const writeTourRequest = (
  search: string,
  stormId: string,
  slide: number,
): string =>
  withParams(search, (params) => {
    params.set('tour', stormId)
    params.set('slide', String(Math.max(1, Math.round(slide))))
  })

export const clearTourRequest = (search: string): string =>
  withParams(search, (params) => {
    params.delete('tour')
    params.delete('slide')
  })

/** Clamp a requested 1-based slide to the tour that actually exists. */
export const clampTourSlide = (slide: number | null | undefined, count: number): number => {
  if (count <= 0) return 0
  if (slide === null || slide === undefined || !Number.isFinite(slide)) return 1
  return Math.min(count, Math.max(1, Math.round(slide)))
}
