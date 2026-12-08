import { useEffect, useRef } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'

import type { Language } from '../lib/i18n'
import { forecastLinePoints } from '../lib/forecast'
import {
  decimateByScreenDistance,
  trackLabelNormal,
  trackLabelPoints,
  trackPointLabelText,
  type TrackLabelPoint,
  type TrackLabelVector,
  type TrackPointLabelText,
} from '../lib/trackPoint'
import type { TropicalStorm } from '../types/weather'

interface PreparedLabel extends TrackLabelPoint {
  text: TrackPointLabelText
  key: string
  line: 'observed' | 'model'
}

interface ScreenLabel {
  label: PreparedLabel
  x: number
  y: number
}

interface PlacedLabel extends ScreenLabel {
  normal: TrackLabelVector
}

interface LabelMarker {
  root: HTMLDivElement
  time: HTMLSpanElement
  category: HTMLSpanElement
  wind: HTMLSpanElement
  trend: HTMLSpanElement
  width: number
  height: number
  textKey: string
  sizeKey: string
}

interface PlacedBox {
  left: number
  right: number
  top: number
  bottom: number
}

interface LabelPlacement {
  left: number
  top: number
  centerX: number
  fits: boolean
}

interface ScreenSegment {
  a: { x: number; y: number }
  b: { x: number; y: number }
}

/** Clear space between the track line and the nearest edge of the text, in pixels. */
const LABEL_GAP = 9
/** Room left at the edge of the map before a label is flipped or dropped. */
const LABEL_MARGIN = 4
/** Space required between two labels before they count as overlapping. */
const LABEL_PADDING = 4
/** Extra distance tried when a bend in the track would run under the text. */
const LABEL_LINE_STEPS = [0, 10, 20]

/**
 * How far apart two labels must be before both are worth drawing.
 *
 * This is the zoom rule, expressed in screen pixels rather than in hours. A storm moves
 * at a different speed in every basin, so a fixed lead-time interval would produce labels
 * packed together at one end of a track and a long blank stretch at the other. Screen
 * distance is the thing the reader actually sees, and it grows when they zoom in, which
 * is exactly when a six-hourly point becomes worth naming.
 */
const labelSpacing = (viewportWidth: number): number =>
  viewportWidth <= 760 ? 84 : 116

const overlaps = (box: PlacedBox, placed: PlacedBox[], gap: number): boolean =>
  placed.some(
    (other) =>
      box.left < other.right + gap &&
      box.right + gap > other.left &&
      box.top < other.bottom + gap &&
      box.bottom + gap > other.top,
  )

const prepareLabels = (
  storm: TropicalStorm | null,
  language: Language,
  now: Date,
  forecastUntil: string | null,
  observedOnly: boolean,
): PreparedLabel[] =>
  trackLabelPoints(storm)
    .filter((point) => {
      if (point.phase === 'observed' || point.phase === 'satellite') return true
      if (observedOnly) return false
      if (!forecastUntil) return true
      const limit = Date.parse(forecastUntil)
      return !Number.isFinite(limit) || Date.parse(point.time) <= limit
    })
    .map((point) => {
    const text = trackPointLabelText(point, language, now)
    return {
      ...point,
      text,
      key: [language, point.time, text.time, text.category, text.wind, text.trend].join('|'),
      line: point.phase === 'observed' || point.phase === 'satellite' ? 'observed' : 'model',
    }
  })

/**
 * Both polylines as they are drawn, so a label can be tested against the real track
 * rather than only against the direction between the two points nearest to it. A kink
 * in the track can put the next segment back under a label the average direction
 * cleared.
 */
const projectTrackSegments = (
  map: MapLibreMap,
  storm: TropicalStorm | null,
  forecastUntil: string | null,
): ScreenSegment[] => {
  if (!storm) return []
  const segments: ScreenSegment[] = []
  const add = (points: readonly { longitude: number; latitude: number }[]) => {
    for (let index = 0; index < points.length - 1; index += 1) {
      const a = map.project([points[index].longitude, points[index].latitude])
      const b = map.project([points[index + 1].longitude, points[index + 1].latitude])
      if (Math.hypot(b.x - a.x, b.y - a.y) > 0.5) segments.push({ a, b })
    }
  }
  add(storm.observed ?? [])
  const limit = forecastUntil ? Date.parse(forecastUntil) : null
  add(
    forecastLinePoints(storm).filter(
      (point) =>
        limit === null ||
        !Number.isFinite(limit) ||
        Date.parse(point.validTime ?? point.time) <= limit,
    ),
  )
  return segments
}

const boxClearsLine = (
  box: PlacedBox,
  segments: ScreenSegment[],
  clearance: number,
): boolean => {
  for (const segment of segments) {
    if (
      Math.max(segment.a.x, segment.b.x) < box.left - clearance ||
      Math.min(segment.a.x, segment.b.x) > box.right + clearance ||
      Math.max(segment.a.y, segment.b.y) < box.top - clearance ||
      Math.min(segment.a.y, segment.b.y) > box.bottom + clearance
    ) continue
    const steps = Math.max(1, Math.ceil(Math.hypot(
      segment.b.x - segment.a.x,
      segment.b.y - segment.a.y,
    )))
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps
      const x = segment.a.x + (segment.b.x - segment.a.x) * t
      const y = segment.a.y + (segment.b.y - segment.a.y) * t
      const dx = Math.max(box.left - x, 0, x - box.right)
      const dy = Math.max(box.top - y, 0, y - box.bottom)
      if (Math.hypot(dx, dy) < clearance - 0.5) return false
    }
  }
  return true
}

/**
 * The date, intensity trend or measured wind written beside every selected track point.
 *
 * DOM text rather than a MapLibre symbol layer, for the same reason as CityLabels: the
 * basemap's glyph host has no Traditional Chinese coverage. It also lets the label use
 * the browser's own font at a size the collision code measures directly.
 *
 * Labels are placed with the latest observation first, then the remaining points from
 * newest to oldest. The current fix therefore keeps its label when it crowds the
 * forecast end, which is the one collision that matters: the observation says where
 * the storm is, while the forecast end says where it may go. A label that still cannot
 * fit is dropped rather than drawn over its neighbour. The dots themselves are
 * unchanged and every point keeps one.
 */
export const TrackPointLabels = ({
  map,
  storm,
  language,
  forecastUntil = null,
  observedOnly = false,
}: {
  map: MapLibreMap | null
  storm: TropicalStorm | null
  language: Language
  forecastUntil?: string | null
  observedOnly?: boolean
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const stormRef = useRef<TropicalStorm | null>(null)
  const preparedRef = useRef<PreparedLabel[]>([])
  const markersRef = useRef<LabelMarker[]>([])
  const updateRef = useRef<() => void>(() => {})

  useEffect(() => {
    stormRef.current = storm
    const refresh = () => {
      preparedRef.current = prepareLabels(storm, language, new Date(), forecastUntil, observedOnly)
      updateRef.current()
    }
    refresh()
    // "Today" becomes "Yesterday" at midnight without the reader touching the map.
    const timer = window.setInterval(refresh, 60_000)
    return () => window.clearInterval(timer)
  }, [storm, language, forecastUntil, observedOnly])

  useEffect(() => {
    if (!map) return
    const container = containerRef.current
    if (!container) return

    const update = () => {
      const labels = preparedRef.current
      const { width, height } = map.getCanvas()
      if (!width || !height) return

      const projected: ScreenLabel[] = labels.map((label) => {
        const point = map.project([label.longitude, label.latitude])
        return { label, x: point.x, y: point.y }
      })
      const groups = [
        projected.filter((candidate) => candidate.label.line === 'observed'),
        projected.filter((candidate) => candidate.label.line === 'model'),
      ]
      const normals = new Map<PreparedLabel, TrackLabelVector>()
      for (const group of groups) {
        group.forEach((candidate, index) => {
          let before: ScreenLabel | null = null
          let after: ScreenLabel | null = null
          for (let other = index - 1; other >= 0; other -= 1) {
            if (
              Math.hypot(group[other].x - candidate.x, group[other].y - candidate.y) >
              0.5
            ) {
              before = group[other]
              break
            }
          }
          for (let other = index + 1; other < group.length; other += 1) {
            if (
              Math.hypot(group[other].x - candidate.x, group[other].y - candidate.y) >
              0.5
            ) {
              after = group[other]
              break
            }
          }
          normals.set(candidate.label, trackLabelNormal(candidate, before, after))
        })
      }

      const visible: PlacedLabel[] = projected.flatMap((candidate) => {
        if (
          candidate.x < -LABEL_MARGIN ||
          candidate.x > width + LABEL_MARGIN ||
          candidate.y < -LABEL_MARGIN ||
          candidate.y > height + LABEL_MARGIN
        ) return []
        return [
          {
            ...candidate,
            normal: normals.get(candidate.label) ?? { x: 1, y: 0 },
          },
        ]
      })
      // Thin each line separately. A dense observed line otherwise supplies the
      // nearest already-kept label for every forecast point as well, so a six-hourly
      // forecast can lose every 增強/減弱 label even though its points are drawn. The
      // observed line and the forecast line are different claims and each deserves its
      // own spacing budget; the placement pass below still drops a model label that
      // would collide with the current position.
      const selected = ['observed', 'model'].flatMap((line) =>
        decimateByScreenDistance(
          visible.filter((candidate) => candidate.label.line === line),
          (candidate) => candidate,
          labelSpacing(width),
        ),
      )

      const segments = projectTrackSegments(map, stormRef.current, forecastUntil)
      const placed: PlacedBox[] = []
      let used = 0
      for (const candidate of selected) {
        let marker = markersRef.current[used]
        if (!marker) {
          const root = document.createElement('div')
          root.className = 'track-point-label'
          const time = document.createElement('span')
          time.className = 'track-point-label-time'
          const category = document.createElement('span')
          category.className = 'track-point-label-category'
          const wind = document.createElement('span')
          wind.className = 'track-point-label-wind'
          const trend = document.createElement('span')
          trend.className = 'track-point-label-trend'
          root.append(time, category, wind, trend)
          container.appendChild(root)
          marker = {
            root,
            time,
            category,
            wind,
            trend,
            width: 0,
            height: 0,
            textKey: '',
            sizeKey: '',
          }
          markersRef.current.push(marker)
        }
        used += 1

        const sizeKey = width <= 760 ? 'compact' : 'regular'
        if (marker.textKey !== candidate.label.key || marker.sizeKey !== sizeKey) {
          marker.time.textContent = candidate.label.text.time
          marker.category.textContent = candidate.label.text.category
          marker.wind.textContent = candidate.label.text.wind
          marker.trend.textContent = candidate.label.text.trend
          marker.time.style.display = candidate.label.text.time ? 'block' : 'none'
          marker.category.style.display = candidate.label.text.category ? 'block' : 'none'
          marker.wind.style.display = candidate.label.text.wind ? 'block' : 'none'
          marker.trend.style.display = candidate.label.text.trend ? 'block' : 'none'
          marker.root.dataset.time = candidate.label.time
          marker.root.dataset.phase = candidate.label.phase
          marker.root.dataset.trend = candidate.label.trend ?? ''
          marker.root.classList.remove('is-left')
          marker.root.style.left = '0px'
          marker.root.style.top = '0px'
          marker.root.style.display = 'block'
          marker.width = marker.root.offsetWidth
          marker.height = marker.root.offsetHeight
          marker.textKey = candidate.label.key
          marker.sizeKey = sizeKey
        }

        if (marker.width <= 0 || marker.height <= 0) {
          marker.root.style.display = 'none'
          continue
        }

        const place = (normal: TrackLabelVector, extra: number): LabelPlacement => {
          const reach =
            LABEL_GAP +
            extra +
            (Math.abs(normal.x) * marker.width) / 2 +
            (Math.abs(normal.y) * marker.height) / 2
          const centerX = candidate.x + normal.x * reach
          const centerY = candidate.y + normal.y * reach
          const left = centerX - marker.width / 2
          const top = centerY - marker.height / 2
          return {
            left,
            top,
            centerX,
            fits:
              left >= LABEL_MARGIN &&
              left + marker.width <= width - LABEL_MARGIN &&
              top >= LABEL_MARGIN &&
              top + marker.height <= height - LABEL_MARGIN,
          }
        }

        let chosen: (LabelPlacement & { box: PlacedBox }) | null = null
        for (const extra of LABEL_LINE_STEPS) {
          for (const normal of [
            candidate.normal,
            { x: -candidate.normal.x, y: -candidate.normal.y },
          ]) {
            const option = place(normal, extra)
            if (!option.fits) continue
            const box: PlacedBox = {
              left: option.left,
              right: option.left + marker.width,
              top: option.top,
              bottom: option.top + marker.height,
            }
            if (!boxClearsLine(box, segments, LABEL_GAP)) continue
            if (overlaps(box, placed, LABEL_PADDING)) continue
            chosen = { ...option, box }
            break
          }
          if (chosen) break
        }
        if (!chosen) {
          marker.root.style.display = 'none'
          continue
        }

        placed.push(chosen.box)
        marker.root.style.left = `${Math.round(chosen.left)}px`
        marker.root.style.top = `${Math.round(chosen.top)}px`
        marker.root.classList.toggle('is-left', chosen.centerX < candidate.x)
        marker.root.classList.toggle('is-model', candidate.label.line === 'model')
        marker.root.style.display = 'block'
      }

      for (let index = used; index < markersRef.current.length; index += 1) {
        markersRef.current[index].root.style.display = 'none'
      }
    }

    updateRef.current = update
    update()
    map.on('move', update)
    map.on('zoom', update)
    map.on('resize', update)
    map.on('load', update)
    return () => {
      map.off('move', update)
      map.off('zoom', update)
      map.off('resize', update)
      map.off('load', update)
      updateRef.current = () => {}
    }
  }, [map, forecastUntil])

  return <div className="track-point-labels" ref={containerRef} aria-hidden="true" />
}
