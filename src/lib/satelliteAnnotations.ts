import type { SatelliteFix, SatelliteObservation } from '../types/weather'

export interface GeoPoint {
  longitude: number
  latitude: number
}

const EARTH_RADIUS_KM = 6371.0088
const DEG = Math.PI / 180

export const destinationPoint = (
  origin: GeoPoint,
  bearingDeg: number,
  distanceKm: number,
): GeoPoint => {
  const angular = distanceKm / EARTH_RADIUS_KM
  const bearing = bearingDeg * DEG
  const lat1 = origin.latitude * DEG
  const lon1 = origin.longitude * DEG
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) +
      Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
  )
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    )
  return {
    latitude: lat2 / DEG,
    longitude: ((((lon2 / DEG) + 180) % 360) + 360) % 360 - 180,
  }
}

export const circleRing = (
  centre: GeoPoint,
  radiusKm: number,
  points = 72,
): GeoPoint[] =>
  Array.from({ length: points + 1 }, (_, index) =>
    destinationPoint(centre, (index / points) * 360, radiusKm),
  )

/** A quadrant wedge centred on a compass bearing and extending to 500 km. */
export const quadrantWedge = (
  centre: GeoPoint,
  bearingDeg: number,
  radiusKm: number,
  halfWidthDeg = 45,
  points = 18,
): GeoPoint[] => {
  const start = bearingDeg - halfWidthDeg
  const arc = Array.from({ length: points + 1 }, (_, index) =>
    destinationPoint(
      centre,
      start + (index / points) * halfWidthDeg * 2,
      radiusKm,
    ),
  )
  return [centre, ...arc, centre]
}

/** An ellipse in the same bearing/distance space, for the cold-canopy shape. */
export const ellipseRing = (
  centre: GeoPoint,
  majorAxisKm: number,
  minorAxisKm: number,
  orientationDeg: number,
  points = 64,
): GeoPoint[] => {
  const major = Math.max(majorAxisKm, 1) / 2
  const minor = Math.max(minorAxisKm, 1) / 2
  return Array.from({ length: points + 1 }, (_, index) => {
    const bearing = (index / points) * 360
    const delta = (bearing - orientationDeg) * DEG
    const radius =
      (major * minor) /
      Math.sqrt(
        (minor * Math.cos(delta)) ** 2 + (major * Math.sin(delta)) ** 2,
      )
    return destinationPoint(centre, bearing, radius)
  })
}

const DIRECTIONS_EN = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
]
const DIRECTIONS_ZH = ['北', '東北', '東', '東南', '南', '西南', '西', '西北']
const SHORT_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const DIRECTIONS16_EN = [
  'north', 'north-north-east', 'north-east', 'east-north-east',
  'east', 'east-south-east', 'south-east', 'south-south-east',
  'south', 'south-south-west', 'south-west', 'west-south-west',
  'west', 'west-north-west', 'north-west', 'north-north-west',
]
const DIRECTIONS16_ZH = [
  '北', '東北偏北', '東北', '東北偏東',
  '東', '東南偏東', '東南', '東南偏南',
  '南', '西南偏南', '西南', '西南偏西',
  '西', '西北偏西', '西北', '西北偏北',
]

export const compassDirection = (
  bearingDeg: number,
  language: 'en' | 'zh-Hant',
): string => {
  const index = Math.round((((bearingDeg % 360) + 360) % 360) / 45) % 8
  return (language === 'en' ? DIRECTIONS_EN : DIRECTIONS_ZH)[index]
}

export const compassShort = (
  bearingDeg: number,
  language: 'en' | 'zh-Hant',
): string => {
  const index = Math.round((((bearingDeg % 360) + 360) % 360) / 45) % 8
  return language === 'en' ? SHORT_EN[index] : DIRECTIONS_ZH[index]
}

export const compassDirection16 = (
  bearingDeg: number,
  language: 'en' | 'zh-Hant',
): string => {
  const index = Math.round((((bearingDeg % 360) + 360) % 360) / 22.5) % 16
  return (language === 'en' ? DIRECTIONS16_EN : DIRECTIONS16_ZH)[index]
}

export interface SatelliteAnnotationModel {
  centre: GeoPoint
  showCentre: boolean
  eye: { point: GeoPoint; diameterKm: number } | null
  eyeOffset: { point: GeoPoint; distanceKm: number; bearingDeg: number } | null
  ring: GeoPoint[]
  centroid: { point: GeoPoint; bearingDeg: number } | null
  quadrant: { points: GeoPoint[]; bearingDeg: number } | null
  azimuth: { bearingDeg: number; coldFraction: number; meanTbC: number | null }[]
  azimuthInner: { bearingDeg: number; coldFraction: number; meanTbC: number | null }[]
  radial: { radiusKm: number; coldFraction: number; meanTbC: number | null }[]
  contours: { key: string; thresholdC: number; groups: GeoPoint[][][] }[]
  shape: GeoPoint[] | null
  fix: SatelliteFix | null
  cloudTopC: number | null
  cloudTopHeightKm: number | null
  biasDirection: string | null
  biasColdFraction: number | null
  biasOppositeFraction: number | null
  thermalDirection: string | null
  thermalContrastK: number | null
}

const finite = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const validPoint = (point: { latitude?: unknown; longitude?: unknown } | undefined): GeoPoint | null => {
  const latitude = finite(point?.latitude)
  const longitude = finite(point?.longitude)
  if (latitude === undefined || longitude === undefined) return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  return { latitude, longitude }
}

/**
 * The geometry the annotated inset draws, from one satellite observation.
 *
 * The eye and quadrant are withheld unless the observation itself passed the same
 * confidence gate as the advisory. A missing centre is the only hard requirement.
 */
export const satelliteAnnotationModel = (
  observation: SatelliteObservation,
  language: 'en' | 'zh-Hant',
): SatelliteAnnotationModel | null => {
  const metrics = observation.metrics
  const centre =
    validPoint(metrics.centre) ??
    validPoint(observation.fix) ??
    validPoint(metrics.eye)
  if (!centre) return null

  const eyeMetrics = metrics.eye
  const eyePoint = validPoint(eyeMetrics)
  const eyeDiameter = finite(eyeMetrics?.diameterKm)
  const eyeConfidence = finite(eyeMetrics?.confidence) ?? 0
  const eye =
    eyeMetrics?.state &&
    eyeMetrics.state !== 'none' &&
    eyePoint &&
    eyeDiameter !== undefined &&
    eyeDiameter > 0 &&
    eyeConfidence >= 0.55
      ? { point: eyePoint, diameterKm: eyeDiameter }
      : null
  const eyeOffsetKm = finite(eyeMetrics?.offsetKm)
  const eyeBearingDeg = finite(eyeMetrics?.bearingDeg)
  const eyeOffset =
    eye && eyeOffsetKm !== undefined && eyeOffsetKm > 5 && eyeBearingDeg !== undefined
      ? { point: eye.point, distanceKm: eyeOffsetKm, bearingDeg: eyeBearingDeg }
      : null

  const centroidMetrics = metrics.convection?.centroid
  const centroidOffset = finite(centroidMetrics?.offsetKm)
  const centroidBearing = finite(centroidMetrics?.bearingDeg)
  const centroid =
    centroidOffset !== undefined && centroidOffset > 0 && centroidBearing !== undefined
      ? {
          point: destinationPoint(centre, centroidBearing, centroidOffset),
          bearingDeg: centroidBearing,
        }
      : null

  const bias = metrics.convection?.bias
  const biasBearing = finite(bias?.bearingDeg)
  const quadrant =
    bias && biasBearing !== undefined
      ? { points: quadrantWedge(centre, biasBearing, 500), bearingDeg: biasBearing }
      : null

  const azimuth = (metrics.convection?.azimuth ?? [])
    .flatMap((sector) => {
      const sectorDeg = finite(sector.sectorDeg)
      const coldFraction = finite(sector.coldFraction)
      if (sectorDeg === undefined || coldFraction === undefined) return []
      return [{
        bearingDeg: (sectorDeg + 22.5) % 360,
        coldFraction,
        meanTbC: finite(sector.meanTbC) ?? null,
      }]
    })
  const azimuthInner = (metrics.convection?.azimuthInner ?? [])
    .flatMap((sector) => {
      const sectorDeg = finite(sector.sectorDeg)
      const coldFraction = finite(sector.coldFraction)
      if (sectorDeg === undefined || coldFraction === undefined) return []
      return [{
        bearingDeg: (sectorDeg + 22.5) % 360,
        coldFraction,
        meanTbC: finite(sector.meanTbC) ?? null,
      }]
    })
  const thermalBias = metrics.convection?.thermalBias
  const thermalBearing = finite(thermalBias?.bearingDeg)
  const thermalContrast = finite(thermalBias?.contrastK)
  const radialBins = metrics.convection?.radial ?? []
  const radial = [100, 200, 300, 400, 500].flatMap((radiusKm) => {
    const bin = radialBins.find(
      (candidate) => Math.abs((finite(candidate.endKm) ?? 0) - radiusKm) < 0.5,
    )
    if (!bin) return []
    return [{
      radiusKm,
      coldFraction: finite(bin.coldFraction) ?? 0,
      meanTbC: finite(bin.meanTbC) ?? null,
    }]
  })

  const shapeMetrics = metrics.convection?.shape
  const majorAxisKm = finite(shapeMetrics?.majorAxisKm)
  const minorAxisKm = finite(shapeMetrics?.minorAxisKm)
  const orientationDeg = finite(shapeMetrics?.orientationDeg)
  const shape =
    majorAxisKm !== undefined &&
    minorAxisKm !== undefined &&
    orientationDeg !== undefined &&
    majorAxisKm > 0 &&
    minorAxisKm > 0 &&
    majorAxisKm < 4000
      ? ellipseRing(
          centroid?.point ?? centre,
          majorAxisKm,
          minorAxisKm,
          orientationDeg,
        )
      : null

  const contourLevels = [
    { key: 'minus50C', thresholdC: -50 },
    { key: 'minus60C', thresholdC: -60 },
    { key: 'minus70C', thresholdC: -70 },
  ]
  const contours = contourLevels.flatMap((level) => {
    const rawGroups = metrics.convection?.contours?.[level.key]
    if (!Array.isArray(rawGroups)) return []
    const groups = rawGroups.flatMap((group) => {
      const rings = group && typeof group === 'object' ? group.rings : null
      if (!Array.isArray(rings)) return []
      const parsed = rings
        .map((ring) =>
          Array.isArray(ring)
            ? ring.flatMap((point) => {
                if (!Array.isArray(point) || point.length < 2) return []
                const longitude = finite(point[0])
                const latitude = finite(point[1])
                return longitude === undefined || latitude === undefined
                  ? []
                  : [{ longitude, latitude }]
              })
            : [],
        )
        .filter((ring) => ring.length >= 3)
      return parsed.length > 0 ? [parsed] : []
    })
    return groups.length > 0 ? [{ ...level, groups }] : []
  })

  const timing = {
    ...(observation.note?.metadata ?? {}),
    ...(observation.timing ?? {}),
  }
  const showCentre = timing.showCentre !== false

  const fix = observation.fix
  const fixPoint = validPoint(fix)
  const fixTime = fix ? Date.parse(fix.time) : Number.NaN
  const observedAt = Date.parse(observation.observedAt)
  const fixForImage =
    fix && fixPoint && Number.isFinite(fixTime) && Number.isFinite(observedAt) &&
    Math.abs(fixTime - observedAt) <= 90 * 60_000
      ? fix
      : null

  return {
    centre,
    showCentre,
    eye,
    eyeOffset,
    ring: circleRing(centre, 500),
    centroid,
    quadrant,
    azimuth,
    azimuthInner,
    radial,
    contours,
    shape,
    fix: fixForImage,
    cloudTopC: finite(metrics.cloudTopC) ?? null,
    cloudTopHeightKm: finite(metrics.cloudTopHeightKm) ?? null,
    biasDirection: biasBearing === undefined ? null : compassDirection(biasBearing, language),
    biasColdFraction: finite(bias?.coldFraction) ?? null,
    biasOppositeFraction: finite(bias?.oppositeColdFraction) ?? null,
    thermalDirection:
      thermalBearing === undefined ? null : compassDirection16(thermalBearing, language),
    thermalContrastK: thermalContrast ?? null,
  }
}
