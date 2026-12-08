import { useEffect, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'

import {
  displayedTrackPointAtOffset,
  forecastLinePoints,
  forecastPointsAfterObserved,
  forecastPointsForDisplay,
} from '../lib/forecast'
import type { StormPoint, TropicalStorm } from '../types/weather'

interface ScreenPoint {
  x: number
  y: number
}

interface OverlayFrame {
  observedPath: string[]
  forecastPath: string[]
  observed: ScreenPoint[]
  satellite: ScreenPoint[]
  forecast: ScreenPoint[]
  current: ScreenPoint | null
  zoom: number
}

const screenPoint = (map: MapLibreMap, point: StormPoint): ScreenPoint => {
  const projected = map.project([point.longitude, point.latitude])
  return { x: projected.x, y: projected.y }
}

const normalizeLongitude = (longitude: number): number => {
  let normalized = longitude
  while (normalized > 180) normalized -= 360
  while (normalized < -180) normalized += 360
  return normalized
}

/**
 * Project a track and split it where it crosses the antimeridian.
 *
 * MapLibre projects the longitude it is given rather than wrapping it for the current
 * world copy. An unwrapped line can therefore land in a different world copy from the
 * points beside it: the dots are visible, the line is off the edge. Each side is drawn
 * as its own path so the line appears wherever the map is panned.
 */
const projectTrack = (
  map: MapLibreMap,
  points: readonly StormPoint[],
): { paths: string[]; dots: ScreenPoint[] } => {
  const paths: string[] = []
  const dots: ScreenPoint[] = []
  let commands: string[] = []
  let previous: number | null = null
  const flush = () => {
    if (commands.length > 1) paths.push(commands.join(' '))
    commands = []
  }
  for (const point of points) {
    if (!Number.isFinite(point.longitude) || !Number.isFinite(point.latitude)) continue
    const longitude = normalizeLongitude(point.longitude)
    if (previous !== null && Math.abs(longitude - previous) > 180) flush()
    previous = longitude
    const projected = map.project([longitude, point.latitude])
    dots.push({ x: projected.x, y: projected.y })
    commands.push(`${commands.length ? 'L' : 'M'}${projected.x.toFixed(1)} ${projected.y.toFixed(1)}`)
  }
  flush()
  return { paths, dots }
}

const dotRadius = (zoom: number, observed: boolean): number => {
  const t = Math.min(1, Math.max(0, (zoom - 2) / 8))
  return observed ? 2.2 + 2.4 * t : 1.8 + 2 * t
}

export const StormTrackOverlay = ({
  map,
  storm,
  offsetHours,
  frames = [],
  observedOnly = false,
  observedUntil = null,
  forecastUntil = null,
}: {
  map: MapLibreMap | null
  storm: TropicalStorm | null
  offsetHours: number
  /** The timeline's offset-to-time mapping, used to place the dot on the drawn line. */
  frames?: readonly { offsetHours: number; validTime: string }[]
  /** Draw only the agency's past line, for the observed satellite view. */
  observedOnly?: boolean
  /** The satellite frame's time: past fixes after it belong to a later image. */
  observedUntil?: string | null
  /** Stop the forecast line at this ISO time. */
  forecastUntil?: string | null
}) => {
  const stormRef = useRef(storm)
  const offsetRef = useRef(offsetHours)
  const framesRef = useRef(frames)
  const observedOnlyRef = useRef(observedOnly)
  const observedUntilRef = useRef(observedUntil)
  const forecastUntilRef = useRef(forecastUntil)
  const updateRef = useRef<() => void>(() => {})
  const [frame, setFrame] = useState<OverlayFrame | null>(null)

  useEffect(() => {
    stormRef.current = storm
    offsetRef.current = offsetHours
    framesRef.current = frames
    observedOnlyRef.current = observedOnly
    observedUntilRef.current = observedUntil
    forecastUntilRef.current = forecastUntil
    updateRef.current()
  }, [storm, offsetHours, frames, observedOnly, observedUntil, forecastUntil])

  useEffect(() => {
    if (!map) return
    let queued = 0
    const update = () => {
      queued = 0
      const currentStorm = stormRef.current
      if (!currentStorm) {
        setFrame(null)
        return
      }
      const currentPoint = displayedTrackPointAtOffset(
        currentStorm,
        offsetRef.current,
        framesRef.current,
      )
      const until = observedUntilRef.current ? Date.parse(observedUntilRef.current) : null
      const observedFixes = (currentStorm.observed ?? []).filter(
        (point) =>
          until === null ||
          !Number.isFinite(until) ||
          Date.parse(point.validTime ?? point.time) <= until,
      )
      const observed = projectTrack(map, observedFixes)
      const satellite = projectTrack(
        map,
        observedFixes.filter((point) => point.kind === 'satellite'),
      ).dots
      const forecastLimit = forecastUntilRef.current ? Date.parse(forecastUntilRef.current) : null
      const withinUntil = (point: StormPoint): boolean =>
        forecastLimit === null ||
        !Number.isFinite(forecastLimit) ||
        Date.parse(point.validTime ?? point.time) <= forecastLimit
      const forecastPoints = observedOnlyRef.current
        ? []
        : forecastPointsAfterObserved(currentStorm).filter(withinUntil)
      const forecastPath = observedOnlyRef.current
        ? []
        : projectTrack(map, forecastLinePoints(currentStorm).filter(withinUntil)).paths
      // The current position has its own orange marker. Leaving the white forecast
      // point underneath it makes the orange look ringed and, at the exact analysis
      // step, gives the reader two dots for one position.
      const forecastDots = forecastPoints.length > 0
        ? projectTrack(
            map,
            forecastPointsForDisplay(forecastPoints, currentPoint?.offsetHours),
          ).dots
        : []
      setFrame({
        observedPath: observed.paths,
        forecastPath,
        observed: projectTrack(
          map,
          observedFixes.filter((point) => point.kind !== 'satellite'),
        ).dots,
        satellite,
        forecast: forecastDots,
        current:
          currentPoint && !observedOnlyRef.current ? screenPoint(map, currentPoint) : null,
        zoom: map.getZoom(),
      })
    }
    const schedule = () => {
      if (!queued) queued = window.requestAnimationFrame(update)
    }
    updateRef.current = update
    update()
    map.on('move', schedule)
    map.on('zoom', schedule)
    map.on('resize', schedule)
    map.on('load', schedule)
    return () => {
      if (queued) window.cancelAnimationFrame(queued)
      map.off('move', schedule)
      map.off('zoom', schedule)
      map.off('resize', schedule)
      map.off('load', schedule)
      updateRef.current = () => {}
    }
  }, [map])

  return (
    <svg className="storm-track-overlay" aria-hidden="true">
      {frame ? (
        <>
          {frame.observedPath.length > 0 ? (
            <>
              {frame.observedPath.map((path, index) => (
                <path
                  key={`observed-glow-${index}`}
                  className="track-overlay-observed-glow"
                  d={path}
                />
              ))}
              {frame.observedPath.map((path, index) => (
                <path
                  key={`observed-line-${index}`}
                  className="track-overlay-observed-line"
                  d={path}
                />
              ))}
            </>
          ) : null}
          {frame.forecastPath.length > 0 ? (
            <>
              {frame.forecastPath.map((path, index) => (
                <path
                  key={`forecast-glow-${index}`}
                  className="track-overlay-forecast-glow"
                  d={path}
                />
              ))}
              {frame.forecastPath.map((path, index) => (
                <path
                  key={`forecast-line-${index}`}
                  className="track-overlay-forecast-line"
                  d={path}
                />
              ))}
            </>
          ) : null}
          {frame.observed.map((point, index) => (
            <circle
              key={`observed-${index}`}
              className="track-overlay-observed-dot"
              cx={point.x}
              cy={point.y}
              r={dotRadius(frame.zoom, true)}
            />
          ))}
          {frame.satellite.map((point, index) => (
            <circle
              key={`satellite-${index}`}
              className="track-overlay-satellite-dot"
              cx={point.x}
              cy={point.y}
              r={dotRadius(frame.zoom, true) + 1}
            />
          ))}
          {frame.forecast.map((point, index) => (
            <circle
              key={`forecast-${index}`}
              className="track-overlay-forecast-dot"
              cx={point.x}
              cy={point.y}
              r={dotRadius(frame.zoom, false)}
            />
          ))}
          {frame.current ? (
            <circle
              className="track-overlay-current"
              cx={frame.current.x}
              cy={frame.current.y}
              r={5}
            />
          ) : null}
        </>
      ) : null}
    </svg>
  )
}
