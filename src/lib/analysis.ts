import type { AnalysisResult, ForecastData, TropicalStorm } from '../types/weather'
import { formatOffset, formatWind, stormPointAtOffset } from './forecast'
import { translate, type Language } from './i18n'

export const createLocalAnalysis = (
  forecast: ForecastData,
  offsetHours: number,
  selectedStorm: TropicalStorm | null,
  language: Language = 'en',
): AnalysisResult => {
  const t = (key: string, params?: Record<string, string | number>) => translate(language, key, params)
  // Storm names come from the AIFS track data, which has no translated variant,
  // so the name is used as-is in both languages.
  const stormName = selectedStorm?.name ?? t('analysis.systemFallback')
  const source = `${forecast.model} · ${forecast.sourceLabel}`
  const frame = forecast.frames.reduce((closest, candidate) =>
    Math.abs(candidate.offsetHours - offsetHours) < Math.abs(closest.offsetHours - offsetHours)
      ? candidate
      : closest,
  )
  const lead = formatOffset(frame.offsetHours, t)
  const currentPoint = selectedStorm ? stormPointAtOffset(selectedStorm, offsetHours) : undefined
  const location = currentPoint
    ? t('analysis.location', {
        // Both hemispheres, signed-free. The string used to hardcode N and E and was
        // handed a signed latitude, which rendered a cyclone south of the equator as
        // something like "-12.3°N" in English and as a north-easterly point in Chinese.
        lat: Math.abs(currentPoint.latitude).toFixed(1),
        lon: Math.abs(currentPoint.longitude).toFixed(1),
        latHemi: currentPoint.latitude >= 0 ? 'N' : 'S',
        lonHemi: currentPoint.longitude >= 0 ? 'E' : 'W',
      })
    : t('analysis.noCenter')
  const intensity = currentPoint?.windKmh === undefined
    ? ''
    : t('analysis.intensity', { wind: formatWind(currentPoint.windKmh) })

  return {
    headline: t('analysis.headline', { storm: stormName, lead }),
    summary: t('analysis.summary', {
      storm: stormName,
      lead,
      field: forecast.isDemo ? t('analysis.prototype') : t('analysis.aifsSingle'),
    }) + ` ${location}${intensity}`,
    risks: [
      t('analysis.riskCirculation'),
      forecast.isDemo ? t('analysis.riskDemo') : t('analysis.riskGuidance'),
    ],
    caveat: t('analysis.caveat', { source }) + ' ' + (forecast.isDemo ? t('analysis.caveatDemo') : t('analysis.caveatGuidance')),
    generatedAt: new Date().toISOString(),
    source,
  }
}

export const requestAnalysis = async (
  forecast: ForecastData,
  offsetHours: number,
  selectedStorm: TropicalStorm | null,
  language: Language = 'en',
): Promise<AnalysisResult> => {
  const endpoint = import.meta.env.VITE_ANALYSIS_API_URL

  if (!endpoint) {
    return createLocalAnalysis(forecast, offsetHours, selectedStorm, language)
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        // The model has to be told the output language, otherwise it answers in
        // English regardless of the interface language.
        language,
        model: forecast.model,
        sourceLabel: forecast.sourceLabel,
        runTime: forecast.runTime,
        updatedAt: forecast.updatedAt,
        offsetHours,
        storm: selectedStorm,
      }),
    })

    if (!response.ok) {
      throw new Error(`Analysis request failed with ${response.status}`)
    }

    const result = (await response.json()) as Partial<AnalysisResult>
    if (
      typeof result.headline !== 'string' ||
      typeof result.summary !== 'string' ||
      !Array.isArray(result.risks) ||
      typeof result.caveat !== 'string'
    ) {
      throw new Error('Analysis response did not match the expected schema')
    }

    return {
      headline: result.headline,
      summary: result.summary,
      risks: result.risks.filter((risk): risk is string => typeof risk === 'string'),
      caveat: result.caveat,
      generatedAt: result.generatedAt ?? new Date().toISOString(),
      source: result.source ?? `${forecast.model} · structured facts`,
    }
  } catch {
    return createLocalAnalysis(forecast, offsetHours, selectedStorm)
  }
}

export const describeStorm = (storm: TropicalStorm, offsetHours = 0) => {
  const current = stormPointAtOffset(storm, offsetHours)
  return `${storm.name} · ${storm.status} · ${formatWind(current?.windKmh)}`
}
