import { advisoryAt, advisoryReport, type Advisory } from '../advisory'
import type { SatelliteObservation, TropicalStorm } from '../../types/weather'
import type { EnvironmentDocument, EnvironmentSegment } from '../environment'
import { stormPointAtOffset } from '../forecast'
import { satelliteAnnotationModel } from '../satelliteAnnotations'
import { separationKm } from '../storms'
import { hkoCategory } from '../hkoCategory'
import {
  compassName,
  formatTourMoment,
  kmhToKnots,
} from './format'
import { tourCopy, type TourCopyContext } from './templates'
import { applyTourOverrides, type TourOverrides } from './overrides'
import { environmentForStorm, tourEnvironment } from '../environment'
import type {
  Callout,
  SlideKind,
  Tour,
  TourLayerId,
  TourLayerRequest,
  TourSlide,
} from './types'

const HONG_KONG: [number, number] = [114.1694, 22.3193]

/**
 * The reference distance inside which a storm is treated as affecting Hong Kong.
 *
 * The product is written for Hong Kong, so a storm on the other side of the basin can
 * still have a tour, but its last slide says that it is not a direct Hong Kong impact
 * instead of framing a distant track as one.
 */
const HONG_KONG_REACH_KM = 800

const DEG = Math.PI / 180

const toRadians = (value: number): number => value * DEG

const bearingBetween = (
  from: { longitude: number; latitude: number },
  to: { longitude: number; latitude: number },
): number => {
  const lat1 = toRadians(from.latitude)
  const lat2 = toRadians(to.latitude)
  const deltaLon = toRadians(to.longitude - from.longitude)
  const y = Math.sin(deltaLon) * Math.cos(lat2)
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLon)
  return ((Math.atan2(y, x) / DEG) + 360) % 360
}

const headingDelta = (left: number, right: number): number => {
  let delta = right - left
  while (delta > 180) delta -= 360
  while (delta < -180) delta += 360
  return Math.abs(delta)
}

const validTimeOf = (storm: TropicalStorm, offsetHours: number, runTime: string): string => {
  const point = stormPointAtOffset(storm, offsetHours)
  if (point?.validTime) return point.validTime
  if (point?.time) return point.time
  return new Date(Date.parse(runTime) + offsetHours * 3_600_000).toISOString()
}

const stormPoint = (storm: TropicalStorm, offsetHours: number) =>
  stormPointAtOffset(storm, offsetHours)

const maxLeadHours = (storm: TropicalStorm): number => {
  const last = [...storm.points].sort((left, right) => left.offsetHours - right.offsetHours).at(-1)
  return last?.offsetHours ?? 0
}

const layer = (id: TourLayerId): TourLayerRequest => ({ id })

const filterLayers = (requested: TourLayerId[]): TourLayerRequest[] =>
  requested.filter((id, index) => requested.indexOf(id) === index).map(layer)

const calloutDetail = (
  zh: string,
  en: string,
): { zh: string; en: string } => ({ zh, en })

/**
 * Landfall is not derivable from the published track alone: the client has no land
 * mask. The advisory's structured landfall clause is the one existing source that
 * says the centre reaches the coast, so it is used where present and the slide is
 * omitted where it is not.
 */
const advisoryLandfallOffset = (
  advisory: Advisory | null | undefined,
  baseOffsetHours: number,
): number | null => {
  const report = advisory?.report
  if (!report) return null
  const rendered = Object.values(report)[0]
  if (!rendered?.sections) return null
  for (const section of rendered.sections) {
    for (const clause of section.parts) {
      if (clause.id === 'landfall' && typeof clause.offsetHours === 'number') {
        return clause.offsetHours + baseOffsetHours
      }
    }
  }
  return null
}

const buildContext = (
  storm: TropicalStorm,
  offsetHours: number,
  runTime: string,
  options: {
    distanceKm?: number
    bearingFromHk?: number
    bearingOfHk?: number
    ensembleMembers?: number
    landfallSource?: string
  } = {},
): TourCopyContext => {
  const point = stormPoint(storm, offsetHours)
  const validTime = validTimeOf(storm, offsetHours, runTime)
  const zhTime = formatTourMoment(validTime, 'zh-Hant')
  const enTime = formatTourMoment(validTime, 'en')
  const heading = (() => {
    const before = stormPoint(storm, Math.max(0, offsetHours - 6))
    const after = stormPoint(
      storm,
      Math.min(maxLeadHours(storm), offsetHours + 6),
    )
    if (!before || !after) return undefined
    return bearingBetween(before, after)
  })()
  return {
    stormZh: storm.nameZh || storm.name,
    stormEn: storm.name || storm.nameZh || storm.id,
    validTimeHktZh: zhTime.local,
    validTimeHktEn: enTime.local,
    validTimeUtcZh: zhTime.utc,
    validTimeUtcEn: enTime.utc,
    leadHours: offsetHours,
    categoryZh: point?.windKmh === undefined ? undefined : hkoCategory(point.windKmh, 'zh-Hant'),
    categoryEn: point?.windKmh === undefined ? undefined : hkoCategory(point.windKmh, 'en'),
    windKt: kmhToKnots(point?.windKmh),
    pressureHpa: point?.pressure,
    distanceKm: options.distanceKm,
    bearingFromHkZh:
      options.bearingFromHk === undefined
        ? undefined
        : compassName(options.bearingFromHk, 'zh-Hant'),
    bearingFromHkEn:
      options.bearingFromHk === undefined
        ? undefined
        : compassName(options.bearingFromHk, 'en'),
    bearingOfHkZh:
      options.bearingOfHk === undefined
        ? undefined
        : compassName(options.bearingOfHk, 'zh-Hant'),
    bearingOfHkEn:
      options.bearingOfHk === undefined
        ? undefined
        : compassName(options.bearingOfHk, 'en'),
    headingZh: heading === undefined ? undefined : compassName(heading, 'zh-Hant'),
    headingEn: heading === undefined ? undefined : compassName(heading, 'en'),
    ensembleMembers: options.ensembleMembers,
    landfallSource: options.landfallSource,
  }
}

const centreCallout = (
  context: TourCopyContext,
  options: { emphasis?: 'flash' | 'steady'; label?: string; detail?: string } = {},
): Callout => {
  const details = [
    context.windKt === undefined ? null : `${context.windKt} kt`,
    context.pressureHpa === undefined ? null : `${Math.round(context.pressureHpa)} hPa`,
  ].filter(Boolean)
  return {
    id: 'centre',
    anchor: { type: 'stormCenter' },
    label: { zh: options.label ?? '風暴中心', en: options.label ? undefined : 'Storm centre' },
    detail:
      options.detail === undefined && details.length === 0
        ? undefined
        : calloutDetail(options.detail ?? details.join(' · '), options.detail ?? details.join(' · ')),
    emphasis: options.emphasis ?? 'flash',
    placement: 'auto',
    order: 1,
  }
}

const hongKongCallout = (context: TourCopyContext): Callout => ({
  id: 'hong-kong',
  anchor: { type: 'lngLat', lngLat: HONG_KONG },
  label: { zh: '香港', en: 'Hong Kong' },
  detail:
    context.distanceKm === undefined
      ? undefined
      : calloutDetail(
          `距離約 ${Math.round(context.distanceKm)} 公里`,
          `About ${Math.round(context.distanceKm)} km away`,
        ),
  emphasis: 'flash',
  placement: 'auto',
  order: 2,
})

const calloutsFor = (
  kind: SlideKind,
  context: TourCopyContext,
): Callout[] => {
  switch (kind) {
    case 'current':
      return [centreCallout(context)]
    case 'steering':
      return [centreCallout(context, { emphasis: 'steady' })]
    case 'recurvature':
      return [centreCallout(context)]
    case 'intensity-peak':
      return [centreCallout(context)]
    case 'closest-approach':
      return [centreCallout(context), hongKongCallout(context)]
    case 'landfall':
      return [centreCallout(context, { label: '登陸位置' })]
    case 'weakening':
      return [centreCallout(context)]
    case 'uncertainty':
      return [centreCallout(context, { emphasis: 'steady', label: '預報中心' })]
    case 'impact':
      return context.distanceKm !== undefined && context.distanceKm <= HONG_KONG_REACH_KM
        ? [hongKongCallout(context), centreCallout(context, { emphasis: 'steady' })]
        : [centreCallout(context, { emphasis: 'steady' })]
    default:
      return []
  }
}

const zoomFor = (kind: SlideKind): number => {
  switch (kind) {
    case 'current':
      return 5
    case 'steering':
      return 4
    case 'recurvature':
      return 4.5
    case 'intensity-peak':
      return 5.5
    case 'closest-approach':
      return 6.5
    case 'landfall':
      return 7.5
    case 'weakening':
      return 5
    case 'uncertainty':
      return 4.5
    case 'impact':
      return 6
    default:
      return 5
  }
}

const midpoint = (
  left: { longitude: number; latitude: number },
  right: { longitude: number; latitude: number },
): [number, number] => [
  (left.longitude + right.longitude) / 2,
  (left.latitude + right.latitude) / 2,
]

const makeSlide = (
  kind: SlideKind,
  offsetHours: number,
  storm: TropicalStorm,
  runTime: string,
  options: {
    distanceKm?: number
    bearingFromHk?: number
    bearingOfHk?: number
    ensembleMembers?: number
    landfallSource?: string
    advisoryAvailable?: boolean
  } = {},
): TourSlide | null => {
  const point = stormPoint(storm, offsetHours)
  if (!point) return null
  const context = buildContext(storm, offsetHours, runTime, options)
  const copy = tourCopy(kind, context)
  const layerRequests: Record<SlideKind, TourLayerId[]> = {
    overview: ['wind10m', 'track'],
    environment: ['steering500', 'wind10m', 'track'],
    satellite: ['satelliteIR', 'wind10m', 'track'],
    current: ['wind10m', 'track'],
    steering: ['height500', 'wind10m', 'track'],
    recurvature: ['height500', 'wind10m', 'track'],
    'intensity-peak': ['wind10m', 'shear', 'track'],
    'closest-approach': ['wind10m', 'rain6h', 'track', 'hkDistance'],
    landfall: ['rain6h', 'wind10m', 'track'],
    weakening: ['wind10m', 'shear', 'track'],
    uncertainty: ['probability', 'wind10m', 'memberTracks', 'track'],
    impact: ['rainTotal', 'rain6h', 'wind10m', 'track', 'hkDistance'],
  }
  const center: [number, number] =
    kind === 'closest-approach' &&
    options.distanceKm !== undefined &&
    options.distanceKm <= HONG_KONG_REACH_KM
      ? midpoint(point, { longitude: HONG_KONG[0], latitude: HONG_KONG[1] })
      : kind === 'impact' && options.distanceKm !== undefined && options.distanceKm <= HONG_KONG_REACH_KM
        ? HONG_KONG
        : [point.longitude, point.latitude]
  const slide: TourSlide = {
    id: kind,
    kind,
    title: copy.title,
    validTime: validTimeOf(storm, offsetHours, runTime),
    leadHours: offsetHours,
    body: copy.body,
    meta: aifsMeta(runTime),
    camera: {
      center,
      zoom: zoomFor(kind),
      followStorm: kind !== 'closest-approach' && kind !== 'impact',
      duration: 1000,
    },
    layers: {
      show: filterLayers(layerRequests[kind]),
      hide: [],
      timeBinding: 'validTime',
    },
    callouts: calloutsFor(kind, context),
    uncertaintyNote: copy.uncertaintyNote,
  }
  if (kind === 'impact' && options.advisoryAvailable) {
    slide.advisoryLink = {
      label: { zh: '查看 Advisory 的警告信號建議', en: 'Read the advisory' },
      section: 'track',
    }
  }
  return slide
}

const satelliteCallouts = (observation: SatelliteObservation): Callout[] => {
  const model = satelliteAnnotationModel(observation, 'zh-Hant')
  if (!model) return []
  const callouts: Callout[] = []
  if (model.showCentre) {
    callouts.push({
      id: 'satellite-centre',
      anchor: { type: 'lngLat', lngLat: [model.centre.longitude, model.centre.latitude] },
      label: { zh: '風暴中心', en: 'Storm centre' },
      detail:
        model.cloudTopC === null && model.cloudTopHeightKm === null
          ? undefined
          : {
              zh: [
                model.cloudTopC === null ? null : `雲頂約 ${Math.round(model.cloudTopC)}°C`,
                model.cloudTopHeightKm === null
                  ? null
                  : `雲頂高度約 ${Math.round(model.cloudTopHeightKm)} 公里`,
              ].filter(Boolean).join(' · '),
              en: [
                model.cloudTopC === null ? null : `Cloud top about ${Math.round(model.cloudTopC)}°C`,
                model.cloudTopHeightKm === null
                  ? null
                  : `Cloud top about ${Math.round(model.cloudTopHeightKm)} km`,
              ].filter(Boolean).join(' · '),
            },
      emphasis: 'steady',
      placement: 'auto',
      order: 1,
    })
  }
  if (model.eye) {
    callouts.push({
      id: 'satellite-eye',
      anchor: { type: 'lngLat', lngLat: [model.eye.point.longitude, model.eye.point.latitude] },
      label: { zh: '風眼', en: 'Eye' },
      detail: {
        zh: `直徑約 ${Math.round(model.eye.diameterKm)} 公里`,
        en: `About ${Math.round(model.eye.diameterKm)} km across`,
      },
      emphasis: 'flash',
      placement: 'auto',
      order: 2,
    })
  }
  if (model.centroid) {
    const rawOffset = observation.metrics.convection?.centroid?.offsetKm
    const offset =
      typeof rawOffset === 'number' && Number.isFinite(rawOffset)
        ? rawOffset
        : separationKm(
            { longitude: model.centre.longitude, latitude: model.centre.latitude },
            { longitude: model.centroid.point.longitude, latitude: model.centroid.point.latitude },
          )
    callouts.push({
      id: 'satellite-convection',
      anchor: {
        type: 'lngLat',
        lngLat: [model.centroid.point.longitude, model.centroid.point.latitude],
      },
      label: { zh: '對流重心', en: 'Convection centre' },
      detail: {
        zh: `冷雲頂重心偏離中心約 ${Math.round(offset)} 公里（${compassName(model.centroid.bearingDeg, 'zh-Hant')}方）`,
        en: `Cold-cloud centroid about ${Math.round(offset)} km ${compassName(model.centroid.bearingDeg, 'en')} of centre`,
      },
      emphasis: 'steady',
      placement: 'auto',
      order: 3,
    })
  }
  return callouts
}

const makeSatelliteSlide = (
  storm: TropicalStorm,
  runTime: string,
  observation: SatelliteObservation,
  productId: string,
  advisory: Advisory | null | undefined,
): TourSlide | null => {
  const model = satelliteAnnotationModel(observation, 'zh-Hant')
  if (!model) return null
  const observedAt = observation.observedAt
  const zhTime = formatTourMoment(observedAt, 'zh-Hant')
  const enTime = formatTourMoment(observedAt, 'en')
  const eyeState = observation.metrics.eye?.state
  const eyeSentence =
    model.eye && eyeState
      ? {
          zh: `風眼${eyeState === 'clear' ? '清晰' : '可見'}，直徑約 ${Math.round(model.eye.diameterKm)} 公里。`,
          en: `The eye is ${eyeState === 'clear' ? 'clear' : 'visible'}, about ${Math.round(model.eye.diameterKm)} km across.`,
        }
      : null
  const convectionOffset = observation.metrics.convection?.centroid?.offsetKm
  const centroidSentence =
    model.centroid && typeof convectionOffset === 'number' && Number.isFinite(convectionOffset)
      ? {
          zh: `冷雲頂重心偏離環流中心約 ${Math.round(convectionOffset)} 公里。`,
          en: `The cold-cloud centroid is about ${Math.round(convectionOffset)} km from the circulation centre.`,
        }
      : null
  const secondSection = advisorySectionText(advisory, 1)
  const body = (secondSection
    ? [secondSection, eyeSentence, centroidSentence]
    : [
        {
          zh: `此為 ${zhTime.local} 的紅外線衛星影像，用以核對 ${storm.nameZh || storm.name} 的實際結構。`,
          en: `This infrared image from ${enTime.local} shows the observed structure of ${storm.name || storm.nameZh || storm.id}.`,
        },
        eyeSentence,
        centroidSentence,
        {
          zh: '衛星影像屬於觀測，並非預報；它顯示目前的對流，而非未來路徑。',
          en: 'Satellite imagery is an observation, not a forecast: it shows the convection now, not where the storm will go.',
        },
      ]).filter((entry): entry is { zh: string; en: string } => entry !== null).slice(0, 4)
  const centre = model.eye?.point ?? model.centre
  return {
    id: 'satellite',
    kind: 'satellite',
    title: { zh: '衞星影像分析', en: 'Satellite imagery analysis' },
    validTime: observedAt,
    leadHours: Math.max(0, Math.round((Date.parse(observedAt) - Date.parse(runTime)) / 3_600_000)),
    timeKind: 'observed',
    body,
    meta: satelliteMeta(productId, observedAt),
    satellite: { productId, observedAt, ...(observation.source ? { source: observation.source } : {}) },
    camera: {
      center: [centre.longitude, centre.latitude],
      zoom: 5.5,
      followStorm: false,
      duration: 1000,
    },
    track: { hidden: true },
    layers: {
      show: [
        layer('satelliteIR'),
        layer('wind10m'),
      ],
      hide: [],
      timeBinding: 'none',
    },
    callouts: satelliteCallouts(observation),
    uncertaintyNote: {
      zh: '衛星影像屬於觀測，並非預報；它可能受雲頂、時間差及感測器限制。',
      en: 'Satellite imagery is observed, not forecast; cloud tops, timing and the sensor all limit what it can show.',
    },
  }
}

const HEADING_ZH: Record<string, string> = {
  N: '北',
  NNE: '東北偏北',
  NE: '東北',
  ENE: '東北偏東',
  E: '東',
  ESE: '東南偏東',
  SE: '東南',
  SSE: '東南偏南',
  S: '南',
  SSW: '西南偏南',
  SW: '西南',
  WSW: '西南偏西',
  W: '西',
  WNW: '西北偏西',
  NW: '西北',
  NNW: '西北偏北',
  nearly_stationary: '幾乎停留',
}

const headingWords = (heading: string | null | undefined, language: 'zh-Hant' | 'en'): string => {
  if (!heading) return language === 'zh-Hant' ? '移動方向未定' : 'direction uncertain'
  if (language === 'en') {
    return heading === 'nearly_stationary' ? 'nearly stationary' : `towards ${heading}`
  }
  return heading === 'nearly_stationary'
    ? HEADING_ZH[heading]
    : `向${HEADING_ZH[heading] ?? heading}`
}

const stormTrackBounds = (
  storm: TropicalStorm,
): [[number, number], [number, number]] | null => {
  const points = [...(storm.observed ?? []), ...storm.points].filter(
    (point) => Number.isFinite(point.longitude) && Number.isFinite(point.latitude),
  )
  if (points.length === 0) return null
  const longitudes = points.map((point) => point.longitude)
  const latitudes = points.map((point) => point.latitude)
  return [
    [Math.min(...longitudes), Math.min(...latitudes)],
    [Math.max(...longitudes), Math.max(...latitudes)],
  ]
}

const advisorySectionText = (
  advisory: Advisory | null | undefined,
  index: number,
): { zh: string; en?: string } | null => {
  if (!advisory) return null
  const zh = (advisoryReport(advisory, 'zh-Hant') ?? advisoryAt(advisory, 0, 'zh-Hant'))?.sections?.[index]?.text?.trim()
  const en = (advisoryReport(advisory, 'en') ?? advisoryAt(advisory, 0, 'en'))?.sections?.[index]?.text?.trim()
  if (!zh) return null
  return { zh, ...(en ? { en } : {}) }
}

const advisorySourceMeta = (
  advisory: Advisory | null | undefined,
  runTime: string,
): { zh: string; en: string } => {
  if (!advisory) {
    const local = formatTourMoment(runTime, 'zh-Hant').local
    const localEn = formatTourMoment(runTime, 'en').local
    return { zh: `AIFS · 更新 ${local}`, en: `AIFS · updated ${localEn}` }
  }
  const zhReport = advisoryReport(advisory, 'zh-Hant') ?? advisoryAt(advisory, 0, 'zh-Hant')
  const current = advisory.current
  const sources = zhReport?.sections?.[0]?.sources ?? []
  const source = (
    sources.length > 0 ? sources.join(' / ') : current?.source ?? 'HKO / JMA'
  ).toUpperCase()
  const time = current?.time ?? zhReport?.issuedIso ?? runTime
  const zh = formatTourMoment(time, 'zh-Hant').local
  const en = formatTourMoment(time, 'en').local
  return { zh: `來源：${source} · 更新 ${zh}`, en: `Source: ${source} · updated ${en}` }
}

const satelliteMeta = (
  productId: string,
  observedAt: string,
): { zh: string; en: string } => {
  const label = productId.toLowerCase().includes('himawari')
    ? 'Himawari Clean IR'
    : productId
  return {
    zh: `影像：${label} · ${formatTourMoment(observedAt, 'zh-Hant').local}`,
    en: `Imagery: ${label} · ${formatTourMoment(observedAt, 'en').local}`,
  }
}

const aifsMeta = (runTime: string): { zh: string; en: string } => ({
  zh: `AIFS · 更新 ${formatTourMoment(runTime, 'zh-Hant').local}`,
  en: `AIFS · updated ${formatTourMoment(runTime, 'en').local}`,
})

const overviewSlide = (
  storm: TropicalStorm,
  runTime: string,
  environment: EnvironmentDocument | null,
  advisory: Advisory | null | undefined,
): TourSlide | null => {
  const points = [...storm.points].sort((left, right) => left.offsetHours - right.offsetHours)
  const first = points[0]
  if (!first) return null
  const summary = environment?.summary?.['zh-Hant']?.trim()
  const summaryEn = environment?.summary?.en?.trim()
  const firstSection = advisorySectionText(advisory, 0)
  const bounds = stormTrackBounds(storm)
  const firstTime = first.validTime ?? first.time ?? runTime
  const callouts: Callout[] = [
    {
      id: 'overview-centre',
      anchor: { type: 'lngLat', lngLat: [first.longitude, first.latitude] },
      label: { zh: '風暴中心', en: 'Storm centre' },
      detail: {
        zh: first.windKmh === undefined ? '預報起始位置' : `中心風速約 ${Math.round(first.windKmh / 1.852)} 節`,
        en: first.windKmh === undefined ? 'Forecast start position' : `About ${Math.round(first.windKmh / 1.852)} kt near the centre`,
      },
      emphasis: 'flash',
      placement: 'auto',
      order: 1,
    },
  ]
  return {
    id: 'overview',
    kind: 'overview',
    title: { zh: '整體形勢', en: 'Overview' },
    validTime: firstTime,
    leadHours: first.offsetHours,
    body: firstSection
      ? [firstSection]
      : [
          {
            zh: summary || `以下綜合 ${storm.nameZh || storm.name} 的過去實測路徑與預報路徑。`,
            en: summaryEn || `This tour compares the observed track of ${storm.name || storm.nameZh || storm.id} with its forecast track.`,
          },
        ],
    meta: advisorySourceMeta(advisory, runTime),
    track: { observedOnly: true },
    camera: {
      center: [first.longitude, first.latitude],
      zoom: 4.2,
      ...(bounds ? { bounds } : {}),
      followStorm: false,
      duration: 1000,
    },
    layers: {
      show: [layer('wind10m'), layer('track')],
      hide: [],
      timeBinding: 'validTime',
    },
    callouts,
    uncertaintyNote: {
      zh: '預報路徑與強度存在不確定性，請以最新官方消息為準。',
      en: 'The track and intensity are uncertain; follow the latest official information.',
    },
  }
}

const environmentLayerRequests = (segment: EnvironmentSegment): TourLayerRequest[] => {
  const text = `${segment.textZh} ${segment.textEn ?? ''}`
  const mentionsRidge = /脊|ridge|高壓|subtropical high/i.test(text)
  const mentionsOutflow = /高層外流|高層流出|upper[- ]level outflow|upper outflow/i.test(text)
  const mentionsInflow = /低層流入|低層入流|low[- ]level inflow/i.test(text)
  const track = segment.trackFactors.length > 0 || mentionsRidge
  const intensity = segment.intensityFactors
  const requested: TourLayerId[] = []
  const add = (id: TourLayerId) => {
    if (!requested.includes(id)) requested.push(id)
  }
  if (mentionsOutflow || intensity.some((factor) => factor.startsWith('outflow_'))) {
    add('outflowHigh')
  }
  if (mentionsInflow || intensity.some((factor) => factor.startsWith('inflow_'))) {
    add('inflowLow')
  }
  if (intensity.some((factor) => factor.startsWith('channel_'))) {
    add('outflowHigh')
    add('inflowLow')
  }
  if (track) {
    add('height500')
  } else if (intensity.some((factor) => factor.startsWith('shear_'))) {
    add('shear')
  } else if (intensity.some((factor) => factor.startsWith('sst_'))) {
    add('sst')
  } else if (
    intensity.some(
      (factor) =>
        factor.startsWith('moisture_') || factor.startsWith('midlevel_'),
    )
  ) {
    add('humidity')
  }
  if (intensity.some((factor) => factor.startsWith('shear_'))) add('shear')
  if (intensity.some((factor) => factor.startsWith('sst_'))) add('sst')
  if (
    intensity.some(
      (factor) =>
        factor.startsWith('moisture_') || factor.startsWith('midlevel_'),
    )
  ) {
    add('humidity')
  }
  add('wind10m')
  add('track')
  return requested.map(layer)
}

const environmentSegmentSlide = (
  storm: TropicalStorm,
  runTime: string,
  environment: EnvironmentDocument,
  segment: EnvironmentSegment,
  index: number,
  total: number,
): TourSlide | null => {
  const step = environment.steps.find((entry) => entry.step === segment.fromStep)
  if (!step) return null
  const endStep = environment.steps.find((entry) => entry.step === segment.toStep) ?? step
  const keyStep = environment.keySteps.find((entry) => entry.step === segment.fromStep)
  const cause = environment.causes.find((entry) => entry.step === segment.fromStep)
  const body = [
    {
      zh: segment.textZh,
      ...(segment.textEn ? { en: segment.textEn } : {}),
    },
  ]
  if (body.every((entry) => !entry.zh.trim())) return null
  const role = keyStep?.role ?? (index === 0 ? 'start' : 'motion_change')
  const heading = headingWords(segment.heading, 'zh-Hant')
  const title =
    role === 'start'
      ? { zh: '預報起點', en: 'Forecast start' }
      : role === 'environment_change'
        ? { zh: '環境轉變', en: 'Environment change' }
        : role === 'end'
          ? { zh: '後期走勢', en: 'Later evolution' }
          : {
              zh: segment.heading ? `路徑轉變：${heading}` : '路徑轉變',
              en: segment.heading ? `Track change: ${headingWords(segment.heading, 'en')}` : 'Track change',
            }
  const speed =
    step.speedKmh === null || !Number.isFinite(step.speedKmh)
      ? null
      : Math.round(step.speedKmh)
  const callouts: Callout[] = [
    {
      id: 'segment-centre',
      anchor: { type: 'lngLat', lngLat: [step.longitude, step.latitude] },
      label: { zh: '風暴中心', en: 'Storm centre' },
      detail: {
        zh: `${heading}${speed === null ? '' : `，時速約 ${speed} 公里`}`,
        en: `${headingWords(segment.heading, 'en')}${speed === null ? '' : `, about ${speed} km/h`}`,
      },
      emphasis: 'steady',
      placement: 'auto',
      order: 1,
    },
  ]
  if (endStep.step !== step.step) {
    callouts.push({
      id: 'segment-end',
      anchor: { type: 'lngLat', lngLat: [endStep.longitude, endStep.latitude] },
      label: { zh: '時段末位置', en: 'End of period' },
      detail: {
        zh: `風暴其後移至 ${headingWords(segment.heading, 'zh-Hant')}方向`,
        en: `The storm moves ${headingWords(segment.heading, 'en')}`,
      },
      emphasis: 'steady',
      placement: 'auto',
      order: 2,
    })
  }
  return {
    id: `environment-${segment.fromStep}`,
    kind: 'environment',
    title,
    validTime: step.validTime,
    leadHours: step.offsetHours,
    body,
    meta: aifsMeta(runTime),
    track: { forecastUntilLeadHours: endStep.offsetHours },
    // No "how to read the layer" section: this is the forecast analysis itself.
    camera: {
      center: [step.longitude, step.latitude],
      zoom: 4.6,
      followStorm: false,
      duration: 1000,
    },
    layers: {
      show: environmentLayerRequests(segment),
      hide: [],
      timeBinding: 'validTime',
    },
    callouts,
    ai: {
      role,
      confidence: segment.confidence,
      trackFactors: segment.trackFactors,
      intensityFactors: segment.intensityFactors,
      intensityEnvironment: segment.intensityEnvironment,
      ...(cause ? { cause } : {}),
    },
    uncertaintyNote: {
      zh: `AI 對本時段的信心為${segment.confidence === 'high' ? '高' : segment.confidence === 'medium' ? '中' : segment.confidence === 'low' ? '低' : '未標示'}；預報仍存在不確定性。`,
      en: `AI confidence in this period is ${segment.confidence ?? 'not stated'}; the forecast remains uncertain.`,
    },
    ...(index === total - 1
      ? {
          advisoryLink: {
            label: { zh: '查看 Advisory 的警告信號建議', en: 'Read the advisory' },
            section: 'track' as const,
          },
        }
      : {}),
  }
}

const environmentUncertaintySlide = (
  storm: TropicalStorm,
  runTime: string,
  environment: EnvironmentDocument,
): TourSlide | null => {
  const steps = [...environment.steps].sort((left, right) => left.step - right.step)
  const last = steps[steps.length - 1]
  if (!last) return null
  const counts = { high: 0, medium: 0, low: 0, other: 0 }
  for (const segment of environment.segments) {
    if (segment.confidence === 'high') counts.high += 1
    else if (segment.confidence === 'medium') counts.medium += 1
    else if (segment.confidence === 'low') counts.low += 1
    else counts.other += 1
  }
  const unknownCauses = environment.causes.flatMap((cause) =>
    [cause.shearState, cause.sstState, cause.moistureState, cause.midlevelState, cause.landState].filter(
      (state) => state === 'unknown',
    ),
  ).length
  return {
    id: 'environment-uncertainty',
    kind: 'uncertainty',
    title: { zh: '預報不確定性', en: 'Forecast uncertainty' },
    validTime: last.validTime,
    leadHours: last.offsetHours,
    meta: aifsMeta(runTime),
    body: [
      {
        zh: `AI 對各時段的信心分佈為：高 ${counts.high} 段、中 ${counts.medium} 段、低 ${counts.low} 段。`,
        en: `AI confidence across the periods is high for ${counts.high}, medium for ${counts.medium} and low for ${counts.low}.`,
      },
      {
        zh: '預報路徑及環境演變仍可能改變；本導覽呈現的是模式預報，並非定論。',
        en: 'The track and environmental evolution can still change; this tour presents a model forecast, not a conclusion.',
      },
      ...(unknownCauses > 0
        ? [{
            zh: '部分環境因素在預報中未有資料，相關判斷應保留彈性。',
            en: 'Some environmental factors are missing from the forecast, so the related judgement should remain flexible.',
          }]
        : []),
    ],
    camera: {
      center: [last.longitude, last.latitude],
      zoom: 4.2,
      ...(stormTrackBounds(storm) ? { bounds: stormTrackBounds(storm)! } : {}),
      followStorm: false,
      duration: 1000,
    },
    layers: {
      show: [layer('wind10m'), layer('track')],
      hide: [],
      timeBinding: 'validTime',
    },
    callouts: [
      {
        id: 'uncertainty-centre',
        anchor: { type: 'lngLat', lngLat: [last.longitude, last.latitude] },
        label: { zh: '預報末期', en: 'Forecast end' },
        emphasis: 'steady',
        placement: 'auto',
      },
    ],
    uncertaintyNote: {
      zh: 'AI 段落分析及環境因素只反映模式預報，並非官方警告。',
      en: 'The AI period analysis and environmental factors reflect the model forecast, not official warnings.',
    },
  }
}

const buildEnvironmentTour = (
  input: BuildTourInput,
  environment: EnvironmentDocument,
): Tour | null => {
  const { storm, runTime, source } = input
  const overview = overviewSlide(storm, runTime, environment, input.advisory)
  if (!overview) return null
  const satellite =
    input.satelliteObservation && input.satelliteProductId
      ? makeSatelliteSlide(storm, runTime, input.satelliteObservation, input.satelliteProductId, input.advisory)
      : null
  const segments = [...environment.segments].sort((left, right) => left.fromStep - right.fromStep)
  const slides = segments
    .map((segment, index) => environmentSegmentSlide(storm, runTime, environment, segment, index, segments.length))
    .filter((slide): slide is TourSlide => slide !== null)
  if (slides.length === 0) return null
  const uncertainty = environmentUncertaintySlide(storm, runTime, environment)
  const all = [overview, ...(satellite ? [satellite] : []), ...slides, ...(uncertainty ? [uncertainty] : [])]
  if (all.length > 8) {
    // The pipeline caps AI segments at five, so this is only a defensive guard.
    all.splice(7)
  }
  const tour = {
    stormId: storm.id,
    issuedAt: runTime,
    source,
    slides: all,
  }
  return applyTourOverrides(tour, input.overrides?.[storm.id])
}

export interface BuildTourInput {
  storm: TropicalStorm
  runTime: string
  source: string
  hasSteering?: boolean
  ensembleSize?: number
  satelliteObservation?: SatelliteObservation | null
  satelliteProductId?: string | null
  advisory?: Advisory | null
  advisoryBaseOffsetHours?: number
  environment?: EnvironmentDocument | null
  overrides?: TourOverrides
}

/**
 * Build the ordered tour for one storm.
 *
 * This is intentionally pure: the only inputs are the storm, the run metadata and
 * the existing advisory/ensemble availability. The map, the clock and the camera are
 * applied by the controller afterwards.
 */
const buildDerivedTour = (input: BuildTourInput): Tour | null => {
  const { storm, runTime, source } = input
  const maxLead = maxLeadHours(storm)
  if (!Number.isFinite(maxLead) || maxLead <= 0) return null
  const hourly = Array.from({ length: maxLead + 1 }, (_, hour) => hour)
    .map((hour) => ({ hour, point: stormPoint(storm, hour) }))
    .filter((entry): entry is { hour: number; point: NonNullable<ReturnType<typeof stormPoint>> } =>
      entry.point !== undefined,
    )
  if (hourly.length === 0) return null
  const firstHour = hourly[0].hour

  const closest = hourly.reduce<{
    hour: number
    point: (typeof hourly)[number]['point']
    distance: number
  }>(
    (best, entry) => {
      const distance = separationKm(
        { longitude: entry.point.longitude, latitude: entry.point.latitude },
        { longitude: HONG_KONG[0], latitude: HONG_KONG[1] },
      )
      return distance < best.distance ? { ...entry, distance } : best
    },
    {
      hour: hourly[0].hour,
      point: hourly[0].point,
      distance: separationKm(
        { longitude: hourly[0].point.longitude, latitude: hourly[0].point.latitude },
        { longitude: HONG_KONG[0], latitude: HONG_KONG[1] },
      ),
    },
  )
  const closestInReach = closest.distance <= HONG_KONG_REACH_KM
  const closestDistance = closestInReach ? closest.distance : undefined
  const bearingFromHk =
    closestInReach
      ? bearingBetween(
          { longitude: HONG_KONG[0], latitude: HONG_KONG[1] },
          closest.point,
        )
      : undefined
  const bearingOfHk =
    closestInReach
      ? bearingBetween(closest.point, { longitude: HONG_KONG[0], latitude: HONG_KONG[1] })
      : undefined

  const peak = hourly.reduce(
    (best, entry) =>
      entry.point.windKmh !== undefined &&
      (best.point.windKmh === undefined || entry.point.windKmh > best.point.windKmh)
        ? entry
        : best,
    hourly[0],
  )
  const hasPeak = peak.point.windKmh !== undefined

  const headingAt = (hour: number): number | undefined => {
    const before = stormPoint(storm, Math.max(0, hour - 6))
    const after = stormPoint(storm, Math.min(maxLead, hour + 6))
    if (!before || !after) return undefined
    return bearingBetween(before, after)
  }

  const recurvature = (() => {
    for (let hour = 24; hour <= maxLead; hour += 1) {
      const previous = headingAt(hour - 24)
      const current = headingAt(hour)
      if (previous !== undefined && current !== undefined && headingDelta(previous, current) >= 45) {
        return hour
      }
    }
    return null
  })()

  const weakening = (() => {
    const peakWind = peak.point.windKmh
    if (peakWind === undefined) return null
    for (const entry of hourly) {
      if (entry.hour <= peak.hour || entry.point.windKmh === undefined) continue
      const previous = stormPoint(storm, entry.hour - 24)
      if (previous?.windKmh !== undefined && previous.windKmh - entry.point.windKmh >= 20 * 1.852) {
        return entry.hour
      }
      if (peakWind >= 63 && entry.point.windKmh < 63) return entry.hour
    }
    return null
  })()

  const landfall = advisoryLandfallOffset(
    input.advisory,
    input.advisoryBaseOffsetHours ?? 0,
  )
  const landfallInRange =
    landfall !== null && landfall > 0 && landfall <= maxLead && stormPoint(storm, landfall)
      ? landfall
      : null

  const current = makeSlide('current', firstHour, storm, runTime)
  const overview = overviewSlide(storm, runTime, null, input.advisory)
  if (!current || !overview) return null
  const satellite =
    input.satelliteObservation && input.satelliteProductId
      ? makeSatelliteSlide(storm, runTime, input.satelliteObservation, input.satelliteProductId, input.advisory)
      : null
  const steeringHour = (() => {
    const firstTurn = recurvature ?? (closestInReach ? closest.hour : null)
    const target = firstTurn === null ? Math.min(12, maxLead) : firstTurn / 2
    return Math.max(firstHour, Math.min(maxLead, Math.round(target)))
  })()
  const steering = input.hasSteering
    ? makeSlide('steering', steeringHour, storm, runTime)
    : null

  const dynamic: TourSlide[] = []
  const push = (slide: TourSlide | null) => {
    if (slide && !dynamic.some((candidate) => candidate.kind === slide.kind)) dynamic.push(slide)
  }
  if (recurvature !== null) push(makeSlide('recurvature', recurvature, storm, runTime))
  if (hasPeak) {
    push(
      makeSlide('intensity-peak', peak.hour, storm, runTime),
    )
  }
  if (closestInReach) {
    push(
      makeSlide('closest-approach', closest.hour, storm, runTime, {
        distanceKm: closestDistance,
        bearingFromHk,
        bearingOfHk,
      }),
    )
  }
  if (landfallInRange !== null) {
    push(
      makeSlide('landfall', landfallInRange, storm, runTime, {
        landfallSource: input.advisory?.source ?? 'Advisory',
      }),
    )
  }
  if (weakening !== null) {
    push(
      makeSlide('weakening', weakening, storm, runTime),
    )
  }

  // Events less than six hours apart are one briefing point. Keep the more important
  // event; the smaller one's values are already carried by the same weather picture.
  const eventPriority: Record<SlideKind, number> = {
    overview: 10,
    environment: 8,
    satellite: 9,
    current: 0,
    steering: 0,
    recurvature: 2,
    'intensity-peak': 3,
    'closest-approach': 5,
    landfall: 4,
    weakening: 1,
    uncertainty: 0,
    impact: 0,
  }
  const merged: TourSlide[] = []
  for (const slide of [...dynamic].sort((left, right) => left.leadHours - right.leadHours)) {
    const previous = merged.at(-1)
    if (previous && Math.abs(slide.leadHours - previous.leadHours) < 6) {
      if (eventPriority[slide.kind] > eventPriority[previous.kind]) {
        merged[merged.length - 1] = slide
      }
      continue
    }
    merged.push(slide)
  }

  const uncertainty = makeSlide(
    'uncertainty',
    closestInReach ? closest.hour : Math.max(firstHour, maxLead - 6),
    storm,
    runTime,
    { ensembleMembers: input.ensembleSize },
  )
  const uncertaintySlide =
    uncertainty === null
      ? null
      : { ...uncertainty, id: 'uncertainty', kind: 'uncertainty' as const }


  const fixedStart = [overview, satellite, current, steering].filter(
    (slide): slide is TourSlide => slide !== null,
  )
  const ordered: TourSlide[] = [...fixedStart]
  merged.forEach((slide) => ordered.push(slide))
  if (uncertaintySlide) ordered.push(uncertaintySlide)

  // Keep the opening, the uncertainty explanation and the closing impact slide, then
  // keep the highest-priority remaining events up to the eight-slide ceiling.
  const protectedKinds = new Set<SlideKind>(['overview', 'satellite', 'current', 'uncertainty'])
  let finalSlides = ordered
  if (finalSlides.length > 8) {
    const removable = finalSlides
      .map((slide, index) => ({ slide, index }))
      .filter((entry) => !protectedKinds.has(entry.slide.kind))
      .sort((left, right) => eventPriority[left.slide.kind] - eventPriority[right.slide.kind])
    const remove = new Set(
      removable.slice(0, finalSlides.length - 8).map((entry) => entry.index),
    )
    finalSlides = finalSlides.filter((_, index) => !remove.has(index))
  }
  if (finalSlides.length < 3) return null

  const rawTour: Tour = {
    stormId: storm.id,
    issuedAt: runTime,
    source,
    slides: finalSlides,
  }
  return applyTourOverrides(rawTour, input.overrides?.[storm.id])
}

/**
 * The public tour builder.
 *
 * A valid AI environment document takes precedence: it already contains the validated
 * key steps, narrative segments, factors and confidence. The deterministic event tour
 * remains the fallback for runs published before the environment advisory existed.
 */
export const buildTour = (input: BuildTourInput): Tour | null => {
  const environment = tourEnvironment(environmentForStorm(input.environment, input.storm.id))
  if (environment && (!environment.runTime || environment.runTime === input.runTime)) {
    const aiTour = buildEnvironmentTour(input, environment)
    if (aiTour) return aiTour
  }
  return buildDerivedTour(input)
}
