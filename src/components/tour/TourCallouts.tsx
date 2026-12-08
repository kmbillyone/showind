import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../../lib/LanguageProvider'
import { stormPointAtOffset } from '../../lib/forecast'
import { copyFor } from '../../lib/tour/format'
import { layoutCallouts, type CalloutLayoutPosition, type ScreenRect } from '../../lib/tour/calloutLayout'
import type { Callout, MapTourApi, TourSlide } from '../../lib/tour/types'
import type { SatelliteObservation } from '../../types/weather'
import { satelliteAnnotationModel } from '../../lib/satelliteAnnotations'
import type { TropicalStorm } from '../../types/weather'

const HONG_KONG: [number, number] = [114.1694, 22.3193]

/**
 * The callout layer.
 *
 * Labels are DOM, tethers are SVG, and both are positioned from the map's own
 * projection on every animation frame. The map never has to draw text, the labels
 * remain selectable and focusable, and the whole layer disappears with the tour.
 */
export const TourCallouts = ({
  slide,
  storm,
  satelliteObservation,
  mapApi,
  enabled,
  mobile,
  showHkDistance,
}: {
  slide: TourSlide
  storm: TropicalStorm | null
  satelliteObservation?: SatelliteObservation | null
  mapApi: MapTourApi | null
  enabled: boolean
  mobile: boolean
  showHkDistance: boolean
}) => {
  const { language } = useI18n()
  const [tick, setTick] = useState(0)
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const labelRefs = useRef(new Map<string, HTMLButtonElement>())

  const ordered = useMemo(
    () => [...slide.callouts].sort((left, right) => (left.order ?? 0) - (right.order ?? 0)),
    [slide.callouts],
  )

  useEffect(() => {
    if (!enabled || !mapApi) return undefined
    return mapApi.onFrame(() => setTick((value) => value + 1))
  }, [enabled, mapApi])

  const container = mapApi?.containerRect() ?? null
  const viewport = useMemo(
    () => {
      void tick
      return mapApi?.containerSize() ?? { width: 0, height: 0 }
    },
    [mapApi, tick],
  )
  const offsets = container
    ? { left: container.left, top: container.top }
    : { left: 0, top: 0 }

  const stormPoint = storm && Number.isFinite(slide.leadHours)
    ? stormPointAtOffset(storm, slide.leadHours)
    : undefined

  const anchors = useMemo(() => {
    void tick
    if (!enabled || !mapApi) return []
    const result: { id: string; x: number; y: number; callout: Callout }[] = []
    ordered.forEach((callout) => {
      let position: [number, number] | null = null
      if (callout.anchor.type === 'lngLat') position = callout.anchor.lngLat
      else if (callout.anchor.type === 'stormCenter' && stormPoint) {
        position = [stormPoint.longitude, stormPoint.latitude]
      } else if (callout.anchor.type === 'screen') {
        result.push({
          id: callout.id,
          x: viewport.width * (callout.anchor.x / 100),
          y: viewport.height * (callout.anchor.y / 100),
          callout,
        })
        return
      }
      if (!position) return
      const projected = mapApi.project(position)
      result.push({ id: callout.id, x: projected.x, y: projected.y, callout })
    })
    return result
  }, [enabled, mapApi, ordered, stormPoint, tick, viewport.height, viewport.width])

  const avoid = useMemo(() => {
    void tick
    if (!container) return []
    const boxes: ScreenRect[] = []
    for (const selector of ['.tour-panel', '.tour-controls', '.tour-topbar', '.tour-refocus', '.tour-map-hero']) {
      const element = document.querySelector(selector)
      if (!element) continue
      const box = element.getBoundingClientRect()
      if (box.width <= 0 || box.height <= 0) continue
      boxes.push({
        left: box.left - offsets.left,
        top: box.top - offsets.top,
        width: box.width,
        height: box.height,
      })
    }
    return boxes
  }, [container, offsets.left, offsets.top, tick])

  const layout = useMemo<Record<string, CalloutLayoutPosition>>(() => {
    if (!enabled || !mapApi) return {}
    return layoutCallouts({
      anchors: anchors.map(({ id, x, y }) => ({ id, x, y })),
      sizes,
      viewport,
      avoid,
      maxLabels: mobile ? 2 : 4,
      margin: 12,
      gap: mobile ? 48 : 76,
    })
  }, [anchors, avoid, enabled, mapApi, mobile, sizes, viewport])

  useLayoutEffect(() => {
    if (!enabled) return
    const next: Record<string, { width: number; height: number }> = {}
    for (const callout of ordered) {
      const element = labelRefs.current.get(callout.id)
      if (!element) continue
      const rect = element.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        next[callout.id] = { width: rect.width, height: rect.height }
      }
    }
    const changed =
      Object.keys(next).length !== Object.keys(sizes).length ||
      Object.entries(next).some(
        ([id, size]) => sizes[id]?.width !== size.width || sizes[id]?.height !== size.height,
      )
    // A layout effect is the correct place to measure rendered labels; the state update
    // only lands when a label's measured box actually changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (changed) setSizes(next)
  }, [enabled, expanded, language, ordered, sizes, tick])

  if (!enabled || !mapApi || !container) return null

  const hk = showHkDistance && stormPoint ? mapApi.project(HONG_KONG) : null
  const stormProjected = stormPoint
    ? mapApi.project([stormPoint.longitude, stormPoint.latitude])
    : null
  const satelliteModel =
    slide.satellite && satelliteObservation
      ? satelliteAnnotationModel(satelliteObservation, language)
      : null
  const pathFrom = (points: { longitude: number; latitude: number }[]): string =>
    points
      .map((point, index) => {
        const projected = mapApi.project([point.longitude, point.latitude])
        return `${index === 0 ? 'M' : 'L'}${projected.x.toFixed(1)} ${projected.y.toFixed(1)}`
      })
      .join(' ')
  const satelliteCentre = satelliteModel
    ? mapApi.project([satelliteModel.centre.longitude, satelliteModel.centre.latitude])
    : null
  const satelliteEye = satelliteModel?.eye
    ? mapApi.project([satelliteModel.eye.point.longitude, satelliteModel.eye.point.latitude])
    : null
  const satelliteEyeRadius = satelliteModel?.eye
    ? Math.abs(
        mapApi.project([
          satelliteModel.eye.point.longitude,
          satelliteModel.eye.point.latitude + satelliteModel.eye.diameterKm / 222,
        ]).y - (satelliteEye?.y ?? 0),
      )
    : 0

  return (
    <div className="tour-callouts" aria-live="off">
      <svg
        className="tour-callout-lines"
        width={viewport.width}
        height={viewport.height}
        viewBox={`0 0 ${viewport.width} ${viewport.height}`}
        aria-hidden="true"
      >
        {satelliteModel && satelliteCentre ? (
          <g className="tour-satellite-geometry">
            <path
              className="tour-satellite-ring"
              d={`${pathFrom(satelliteModel.ring)} Z`}
            />
            {satelliteModel.shape ? (
              <path className="tour-satellite-shape" d={`${pathFrom(satelliteModel.shape)} Z`} />
            ) : null}
            {satelliteModel.quadrant ? (
              <path
                className="tour-satellite-quadrant"
                d={`${pathFrom(satelliteModel.quadrant.points)} Z`}
              />
            ) : null}
            {satelliteModel.contours.flatMap((contour) =>
              contour.groups.flatMap((group, groupIndex) =>
                group.map((ring, ringIndex) => (
                  <path
                    key={`${contour.key}-${groupIndex}-${ringIndex}`}
                    className={`tour-satellite-contour is-minus${Math.abs(contour.thresholdC)}`}
                    d={`${pathFrom(ring)} Z`}
                  />
                )),
              ),
            )}
            {satelliteModel.centroid && satelliteCentre ? (
              <line
                className="tour-satellite-centroid"
                x1={satelliteCentre.x}
                y1={satelliteCentre.y}
                x2={mapApi.project([satelliteModel.centroid.point.longitude, satelliteModel.centroid.point.latitude]).x}
                y2={mapApi.project([satelliteModel.centroid.point.longitude, satelliteModel.centroid.point.latitude]).y}
              />
            ) : null}
            {satelliteEye && satelliteEyeRadius > 0 ? (
              <circle
                className="tour-satellite-eye"
                cx={satelliteEye.x}
                cy={satelliteEye.y}
                r={Math.max(3, satelliteEyeRadius)}
              />
            ) : null}
          </g>
        ) : null}
        {showHkDistance && hk && stormProjected ? (
          <>
            <line
              className="tour-distance-line"
              x1={hk.x}
              y1={hk.y}
              x2={stormProjected.x}
              y2={stormProjected.y}
            />
            <circle className="tour-hk-ring" cx={hk.x} cy={hk.y} r={7} />
            <circle className="tour-hk-dot" cx={hk.x} cy={hk.y} r={2.4} />
          </>
        ) : null}
        {anchors.map((anchor) => {
          const position = layout[anchor.id]
          if (!position || position.edge) return null
          return (
            <line
              key={`line-${anchor.id}`}
              className="tour-tether"
              x1={position.anchorX}
              y1={position.anchorY}
              x2={position.lineX}
              y2={position.lineY}
            />
          )
        })}
      </svg>

      {anchors.map(({ id, callout }) => {
        const position = layout[id]
        if (!position) return null
        if (position.edge) {
          return (
            <span
              key={`edge-${id}`}
              className="tour-edge-arrow"
              style={{ left: `${position.edgeX}px`, top: `${position.edgeY}px` }}
              aria-hidden="true"
            >
              <span style={{ transform: `rotate(${position.edgeAngle + 90}deg)` }}>▲</span>
            </span>
          )
        }
        if (!position.visible) return null
        const isOpen = expanded.has(id)
        const detail = callout.detail ? copyFor(callout.detail, language) : ''
        const label = copyFor(callout.label, language)
        return (
          <button
            key={`label-${id}`}
            ref={(element) => {
              if (element) labelRefs.current.set(id, element)
              else labelRefs.current.delete(id)
            }}
            type="button"
            className={`tour-callout-label${isOpen ? ' tour-is-open' : ''}`}
            style={{ left: `${position.left}px`, top: `${position.top}px` }}
            aria-label={[label, detail].filter(Boolean).join('. ')}
            aria-expanded={callout.detail ? isOpen : undefined}
            onClick={() => {
              if (!callout.detail) return
              setExpanded((current) => {
                const next = new Set(current)
                if (next.has(id)) next.delete(id)
                else next.add(id)
                return next
              })
            }}
          >
            <span className="tour-callout-head">
              <span className="tour-callout-index">
                A{ordered.findIndex((candidate) => candidate.id === id) + 1}
              </span>
              <span className="tour-callout-title">{label}</span>
            </span>
            {isOpen && detail ? <span className="tour-callout-detail">{detail}</span> : null}
          </button>
        )
      })}

      {anchors.map(({ id, x, y }) => {
        const position = layout[id]
        if (!position || !position.visible) return null
        return (
          <span
            key={`dot-${id}`}
            className="tour-anchor-dot"
            style={{ left: `${x}px`, top: `${y}px` }}
            aria-hidden="true"
          />
        )
      })}
    </div>
  )
}
