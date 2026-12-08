import { useEffect, useMemo } from 'react'
import { X } from 'lucide-react'

import { useI18n } from '../lib/LanguageProvider'
import {
  satelliteProductForObservation,
} from '../lib/satelliteObservations'
import {
  circleRing,
  compassDirection,
  compassShort,
  destinationPoint,
  quadrantWedge,
  satelliteAnnotationModel,
  type GeoPoint,
} from '../lib/satelliteAnnotations'
import {
  satelliteWindowPixel,
  stormSatelliteWindow,
} from '../lib/satelliteWindow'
import { gibsTime, type SatelliteFrame } from '../lib/satellite'
import { formatLongitude, formatLatitude } from '../lib/forecast'
import type { SatelliteObservation, TropicalStorm } from '../types/weather'

const pathFromPoints = (
  points: GeoPoint[],
  project: (point: GeoPoint) => { x: number; y: number },
): string =>
  points
    .map((point, index) => {
      const { x, y } = project(point)
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')

/**
 * A storm-centred learning view of one satellite analysis.
 *
 * The image is a normal GIBS WMS crop; the annotations are an SVG overlay in the
 * image's own EPSG:4326 pixel grid. Nothing is baked into the image, so labels stay
 * crisp and the geometry can be tested without a raster comparator.
 */
export const SatelliteInset = ({
  open,
  onClose,
  storm,
  observation,
}: {
  open: boolean
  onClose: () => void
  storm: TropicalStorm | null
  observation: SatelliteObservation | null
}) => {
  const { t, language } = useI18n()
  const product = useMemo(
    () => satelliteProductForObservation(observation),
    [observation],
  )
  const model = useMemo(
    () => (observation ? satelliteAnnotationModel(observation, language) : null),
    [observation, language],
  )
  const imageWindow = useMemo(() => {
    if (!open || !product || !observation || !model) return null
    const frame: SatelliteFrame = {
      offsetHours: 0,
      validTime: observation.observedAt,
      time: gibsTime(product, observation.observedAt),
    }
    return stormSatelliteWindow({
      product,
      frame,
      centre: {
        longitude: model.centre.longitude,
        latitude: model.centre.latitude,
      },
      spanDegrees: 12,
      sizePx: 1024,
    })
  }, [open, product, observation, model])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open || !observation || !model || !imageWindow || !product) return null

  const project = (point: GeoPoint) => satelliteWindowPixel(imageWindow, point.longitude, point.latitude)
  const centre = project(model.centre)
  const eye = model.eye ? project(model.eye.point) : null
  const fix = model.fix ? project(model.fix) : null
  const centroid = model.centroid ? project(model.centroid.point) : null
  const ringPath = pathFromPoints(model.ring, project)
  const quadrantPath = model.quadrant ? `${pathFromPoints(model.quadrant.points, project)} Z` : null
  const shapePath = model.shape ? `${pathFromPoints(model.shape, project)} Z` : null
  const contourPaths = model.contours.flatMap((level) =>
    level.groups.map((rings, index) => ({
      key: `${level.key}-${index}`,
      thresholdC: level.thresholdC,
      path: rings
        .map((ring) => `${pathFromPoints(ring, project)} Z`)
        .join(' '),
    })),
  )
  const overlayAzimuth = model.azimuthInner.length > 0 ? model.azimuthInner : model.azimuth
  const azimuthPaths = overlayAzimuth.map((sector) => ({
    ...sector,
    path: `${pathFromPoints(quadrantWedge(model.centre, sector.bearingDeg, 500, 22.5, 10), project)} Z`,
  }))
  const sectorLabels = overlayAzimuth.map((sector) => {
    const point = project(destinationPoint(model.centre, sector.bearingDeg, 455))
    return {
      ...sector,
      x: point.x,
      y: point.y,
      label: `${compassShort(sector.bearingDeg, language)} ${Math.round(sector.coldFraction * 100)}%`,
    }
  })
  const radialPaths = model.radial
    .filter((ring) => ring.radiusKm < 500)
    .map((ring) => ({
      ...ring,
      path: pathFromPoints(circleRing(model.centre, ring.radiusKm, 48), project),
    }))
  const eyeRadiusX = model.eye ? model.eye.diameterKm / 2 / Math.max(imageWindow.kmPerPixelX, 0.01) : 0
  const eyeRadiusY = model.eye ? model.eye.diameterKm / 2 / Math.max(imageWindow.kmPerPixelY, 0.01) : 0
  const eyeOffsetEnd = model.eyeOffset ? project(model.eyeOffset.point) : null
  const eyeLabel = model.eye
    ? t('satellite.inset.eyeValue', { km: Math.round(model.eye.diameterKm) })
    : t('satellite.inset.noEye')
  const biasLabel =
    model.biasDirection && model.biasColdFraction !== null
      ? t('satellite.inset.biasValue', {
          direction: model.biasDirection,
          cold: Math.round(model.biasColdFraction * 100),
          opposite:
            model.biasOppositeFraction === null
              ? '—'
              : Math.round(model.biasOppositeFraction * 100),
        })
      : null
  const threshold70 = observation.metrics.convection?.thresholds?.minus70C?.areaKm2
  const validFraction = observation.metrics.validFraction
  const cdoColdFraction = observation.metrics.cdo?.coldFraction
  const cdoSymmetry = observation.metrics.cdo?.symmetry
  const cdoLabel =
    cdoSymmetry === undefined
      ? null
      : language === 'zh-Hant'
        ? ({ symmetric: '對稱', 'slightly asymmetric': '略不對稱', asymmetric: '不對稱' } as Record<string, string>)[cdoSymmetry] ?? cdoSymmetry
        : cdoSymmetry
  const thermalText =
    model.thermalDirection && model.thermalContrastK !== null
      ? t('satellite.inset.thermalValue', {
          direction: model.thermalDirection,
          contrast: Math.round(model.thermalContrastK),
        })
      : null
  const noteText = observation.note?.texts?.[language]
  const scaleBarPx = Math.min(180, 100 / Math.max(imageWindow.kmPerPixelX, 0.01))
  const cloudText =
    model.cloudTopC === null
      ? '—'
      : t('satellite.inset.cloudValue', {
          temp: Math.round(model.cloudTopC),
          height:
            model.cloudTopHeightKm === null ? '—' : model.cloudTopHeightKm.toFixed(1),
        })
  const areaText =
    threshold70 === undefined
      ? '—'
      : t('satellite.inset.areaValue', {
          area: Math.round(threshold70).toLocaleString(language === 'zh-Hant' ? 'zh-HK' : 'en-GB'),
        })
  const cdoText =
    cdoLabel === null
      ? '—'
      : t('satellite.inset.cdoValue', {
          symmetry: cdoLabel,
          fraction:
            cdoColdFraction == null ? '—' : Math.round(cdoColdFraction * 100),
        })
  const validText =
    validFraction === undefined
      ? '—'
      : t('satellite.inset.validValue', { percent: Math.round(validFraction * 100) })
  const fixText = model.fix
    ? `${formatLatitude(model.fix.latitude)} ${formatLongitude(model.fix.longitude)} · ${new Intl.DateTimeFormat(language === 'zh-Hant' ? 'zh-HK' : 'en-GB', {
        timeZone: 'Asia/Hong_Kong',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(model.fix.time))}`
    : null

  return (
    <div className="modal-backdrop satellite-inset-backdrop" role="presentation">
      <section
        className="satellite-inset"
        role="dialog"
        aria-modal="true"
        aria-label={t('satellite.inset.title')}
      >
        <header className="satellite-inset-head">
          <div>
            <span className="eyebrow">{t('satellite.group')}</span>
            <h2>{t('satellite.inset.title')}</h2>
            <p>
              {storm?.name ?? observation.stormId}
              {model.showCentre
                ? ` · ${formatLatitude(model.centre.latitude)} · ${formatLongitude(model.centre.longitude)}`
                : ` · ${t('satellite.inset.area')}`}
            </p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label={t('satellite.inset.close')}>
            <X aria-hidden="true" size={18} />
          </button>
        </header>

        <div className="satellite-inset-body">
          <div className="satellite-inset-visual">
            <div className="satellite-inset-image">
              <img src={imageWindow.url} alt={t('satellite.inset.alt')} />
              <svg
                className="satellite-inset-overlay"
                viewBox={`0 0 ${imageWindow.width} ${imageWindow.height}`}
                aria-hidden="true"
              >
                {azimuthPaths.map((sector) => (
                  <path
                    key={`azimuth-${sector.bearingDeg}`}
                    className="satellite-inset-sector"
                    style={{ fillOpacity: 0.04 + sector.coldFraction * 0.18 }}
                    d={sector.path}
                  />
                ))}
                {contourPaths.map((contour) => (
                  <g key={contour.key}>
                    <path className="satellite-inset-contour-halo" d={contour.path} />
                    <path
                      className={`satellite-inset-contour is-minus${Math.abs(contour.thresholdC)}`}
                      d={contour.path}
                    />
                  </g>
                ))}
                {sectorLabels.map((sector) => (
                  <text
                    key={`sector-label-${sector.bearingDeg}`}
                    className="satellite-inset-sector-label"
                    x={sector.x}
                    y={sector.y}
                  >
                    {sector.label}
                  </text>
                ))}
                {radialPaths.map((ring) => (
                  <path
                    key={`radial-${ring.radiusKm}`}
                    className="satellite-inset-radial"
                    d={ring.path}
                  />
                ))}
                {quadrantPath ? <path className="satellite-inset-quadrant" d={quadrantPath} /> : null}
                {shapePath ? <path className="satellite-inset-shape" d={shapePath} /> : null}
                <path className="satellite-inset-ring" d={ringPath} />
                {model.centroid && centroid ? (
                  <line
                    className="satellite-inset-centroid"
                    x1={centre.x}
                    y1={centre.y}
                    x2={centroid.x}
                    y2={centroid.y}
                  />
                ) : null}
                {eyeOffsetEnd ? (
                  <>
                    <line
                      className="satellite-inset-eye-offset"
                      x1={centre.x}
                      y1={centre.y}
                      x2={eyeOffsetEnd.x}
                      y2={eyeOffsetEnd.y}
                    />
                    <text
                      className="satellite-inset-offset-label"
                      x={(centre.x + eyeOffsetEnd.x) / 2 + 8}
                      y={(centre.y + eyeOffsetEnd.y) / 2 - 6}
                    >
                      {Math.round(model.eyeOffset?.distanceKm ?? 0)} km
                    </text>
                  </>
                ) : null}
                {eye && eyeRadiusX > 0 && eyeRadiusY > 0 ? (
                  <ellipse
                    className="satellite-inset-eye"
                    cx={eye.x}
                    cy={eye.y}
                    rx={eyeRadiusX}
                    ry={eyeRadiusY}
                  />
                ) : null}
                {model.showCentre ? (
                  <g className="satellite-inset-centre">
                    <line x1={centre.x - 12} y1={centre.y} x2={centre.x + 12} y2={centre.y} />
                    <line x1={centre.x} y1={centre.y - 12} x2={centre.x} y2={centre.y + 12} />
                  </g>
                ) : null}
                {fix ? (
                  <g className="satellite-inset-fix">
                    <circle cx={fix.x} cy={fix.y} r={10} />
                    <circle cx={fix.x} cy={fix.y} r={3} />
                  </g>
                ) : null}
                <g className="satellite-inset-scale">
                  <line
                    x1={42}
                    y1={imageWindow.height - 38}
                    x2={42 + scaleBarPx}
                    y2={imageWindow.height - 38}
                  />
                  <line x1={42} y1={imageWindow.height - 44} x2={42} y2={imageWindow.height - 32} />
                  <line
                    x1={42 + scaleBarPx}
                    y1={imageWindow.height - 44}
                    x2={42 + scaleBarPx}
                    y2={imageWindow.height - 32}
                  />
                  <text x={42} y={imageWindow.height - 50}>100 km</text>
                </g>
                <g className="satellite-inset-north">
                  <line x1={imageWindow.width - 44} y1={54} x2={imageWindow.width - 44} y2={24} />
                  <path d={`M${imageWindow.width - 50} 32 L${imageWindow.width - 44} 20 L${imageWindow.width - 38} 32 Z`} />
                  <text x={imageWindow.width - 44} y={68}>N</text>
                </g>
              </svg>
            </div>

            <div className="satellite-inset-legend">
              {model.showCentre ? (
                <span><i className="legend-swatch is-centre" />{t('satellite.inset.legendCentre')}</span>
              ) : null}
              <span><i className="legend-swatch is-eye" />{t('satellite.inset.legendEye')}</span>
              <span><i className="legend-swatch is-ring" />{t('satellite.inset.legendRing')}</span>
              {model.contours.length > 0 ? (
                <>
                  <span><i className="legend-swatch is-contour50" />-50°C</span>
                  <span><i className="legend-swatch is-contour60" />-60°C</span>
                  <span><i className="legend-swatch is-contour70" />-70°C</span>
                </>
              ) : null}
              {model.quadrant ? (
                <span><i className="legend-swatch is-quadrant" />{t('satellite.inset.legendCanopy')}</span>
              ) : null}
              {model.fix ? <span><i className="legend-swatch is-fix" />{t('satellite.inset.legendFix')}</span> : null}
              {model.azimuth.length > 0 ? (
                <span><i className="legend-swatch is-sector" />{t('satellite.inset.legendSector')}</span>
              ) : null}
              {model.radial.length > 0 ? (
                <span><i className="legend-swatch is-radial" />{t('satellite.inset.legendRadial')}</span>
              ) : null}
              {model.shape ? (
                <span><i className="legend-swatch is-shape" />{t('satellite.inset.legendShape')}</span>
              ) : null}
              {model.eyeOffset ? (
                <span><i className="legend-swatch is-offset" />{t('satellite.inset.legendOffset')}</span>
              ) : null}
            </div>
          </div>

          <aside className="satellite-inset-details">
            <div className="satellite-inset-caption">
              <p>
                {t('satellite.inset.caption', {
                  time: new Intl.DateTimeFormat(language === 'zh-Hant' ? 'zh-HK' : 'en-GB', {
                    timeZone: 'Asia/Hong_Kong',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  }).format(new Date(observation.observedAt)),
                  eye: eyeLabel,
                  cloud: model.cloudTopC === null ? '—' : `${Math.round(model.cloudTopC)}°C`,
                })}
              </p>
              {biasLabel ? <p>{biasLabel}</p> : null}
            </div>

            <dl className="satellite-inset-facts">
              <div><dt>{t('satellite.inset.factEye')}</dt><dd>{eyeLabel}</dd></div>
              <div><dt>{t('satellite.inset.factCloud')}</dt><dd>{cloudText}</dd></div>
              <div><dt>{t('satellite.inset.factColdArea')}</dt><dd>{areaText}</dd></div>
              <div><dt>{t('satellite.inset.factCdo')}</dt><dd>{cdoText}</dd></div>
              {thermalText ? (
                <div><dt>{t('satellite.inset.factThermal')}</dt><dd>{thermalText}</dd></div>
              ) : null}
              <div><dt>{t('satellite.inset.factQuality')}</dt><dd>{validText}</dd></div>
              {fixText ? (
                <div><dt>{t('satellite.inset.factFix')}</dt><dd>{fixText}</dd></div>
              ) : null}
              {observation.metrics.overshootingTop ? (
                <div><dt>{t('satellite.inset.factOvershoot')}</dt><dd>✓</dd></div>
              ) : null}
            </dl>

            {model.azimuthInner.length > 0 ? (
              <section className="satellite-inset-bars">
                <h3>{t('satellite.inset.azimuthInnerTitle')}</h3>
                {model.azimuthInner.map((sector) => (
                  <div className="satellite-inset-bar" key={`bar-inner-${sector.bearingDeg}`}>
                    <span>{compassDirection(sector.bearingDeg, language)}</span>
                    <i><b style={{ width: `${Math.round(sector.coldFraction * 100)}%` }} /></i>
                    <strong>{Math.round(sector.coldFraction * 100)}%</strong>
                  </div>
                ))}
              </section>
            ) : null}

            {model.azimuthInner.some((sector) => sector.meanTbC !== null) ? (
              <section className="satellite-inset-temps">
                <h3>{t('satellite.inset.innerTempsTitle')}</h3>
                <div>
                  {model.azimuthInner.map((sector) => (
                    <span key={`temp-${sector.bearingDeg}`}>
                      <b>{compassShort(sector.bearingDeg, language)}</b>
                      {sector.meanTbC === null ? '—' : `${Math.round(sector.meanTbC)}°C`}
                    </span>
                  ))}
                </div>
              </section>
            ) : null}

            {model.azimuth.length > 0 ? (
              <section className="satellite-inset-bars">
                <h3>{t('satellite.inset.azimuthTitle')}</h3>
                {model.azimuth.map((sector) => (
                  <div className="satellite-inset-bar" key={`bar-${sector.bearingDeg}`}>
                    <span>{compassDirection(sector.bearingDeg, language)}</span>
                    <i><b style={{ width: `${Math.round(sector.coldFraction * 100)}%` }} /></i>
                    <strong>{Math.round(sector.coldFraction * 100)}%</strong>
                  </div>
                ))}
              </section>
            ) : null}

            {model.radial.length > 0 ? (
              <section className="satellite-inset-bars">
                <h3>{t('satellite.inset.radialTitle')}</h3>
                {model.radial.map((ring) => (
                  <div className="satellite-inset-bar" key={`bar-radius-${ring.radiusKm}`}>
                    <span>{ring.radiusKm} km</span>
                    <i><b style={{ width: `${Math.round(ring.coldFraction * 100)}%` }} /></i>
                    <strong>{Math.round(ring.coldFraction * 100)}%</strong>
                  </div>
                ))}
              </section>
            ) : null}

            {noteText ? (
              <section className="satellite-inset-note">
                <h3>{t('satellite.inset.noteTitle')}</h3>
                <p>{noteText}</p>
              </section>
            ) : null}
          </aside>
        </div>

        <footer className="satellite-inset-foot">
          <span>{product.attribution}</span>
          <span>{t('satellite.inset.colorNote')}</span>
          <span>{t('satellite.inset.provenance')}</span>
        </footer>
      </section>
    </div>
  )
}
