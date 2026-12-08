import { useEffect, useRef } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'

import {
  chooseRulerStep,
  formatRulerLatitude,
  formatRulerLongitude,
  rulerValues,
  safeRulerFrame,
} from '../lib/edgeRuler'

interface RulerLabel {
  root: HTMLSpanElement
  text: HTMLSpanElement
  tick: HTMLElement
}

const visibleRect = (element: Element | null): DOMRect | null => {
  if (!element) return null
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  const style = window.getComputedStyle(element)
  if (style.display === 'none' || style.visibility === 'hidden') return null
  return rect
}

/**
 * Subtle latitude/longitude labels along the map's top and left edges.
 *
 * This is a DOM overlay rather than a MapLibre graticule because the labels have to
 * stay out from under the title and the floating advisory card. The map is north-up
 * (`maxPitch: 0`, rotation disabled), so meridians and parallels project to straight
 * screen lines and a label at the edge is exact.
 */
export const MapEdgeRuler = ({
  map,
  advisoryOpen,
  tourActive = false,
}: {
  map: MapLibreMap | null
  advisoryOpen: boolean
  /** Keep the top labels clear of the guide's solid title band. */
  tourActive?: boolean
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const labelsRef = useRef<RulerLabel[]>([])

  useEffect(() => {
    if (!map) return undefined
    const container = containerRef.current
    if (!container) return undefined
    let frame = 0
    let disposed = false

    const update = () => {
      frame = 0
      if (disposed) return
      const mapBox = map.getContainer().getBoundingClientRect()
      const width = mapBox.width
      const height = mapBox.height
      if (width <= 760 || height <= 0) {
        for (const label of labelsRef.current) label.root.style.display = 'none'
        return
      }
      const frameTop = tourActive ? 58 : 0
      const title = visibleRect(document.querySelector('.map-title-panel'))
      const panel = visibleRect(document.querySelector('.map-cyclone .cyclone-panel'))
      const bottom = visibleRect(document.querySelector('.map-bottom-strip'))
      const status = visibleRect(document.querySelector('.map-status-card'))
      const safe = safeRulerFrame(width, height, {
        titleBottom: Math.max(frameTop, title ? title.bottom - mapBox.top : 0),
        statusBottom: status ? status.bottom - mapBox.top : 0,
        panelLeft: panel ? panel.left - mapBox.left : null,
        bottomTop: bottom ? bottom.top - mapBox.top : null,
      })
      if (safe.right <= safe.left || safe.bottom <= safe.top) {
        for (const label of labelsRef.current) label.root.style.display = 'none'
        return
      }
      const titleBox = title
        ? {
            left: title.left - mapBox.left,
            right: title.right - mapBox.left,
            top: title.top - mapBox.top,
            bottom: title.bottom - mapBox.top,
          }
        : null

      const bounds = map.getBounds()
      const west = bounds.getWest()
      const east = bounds.getEast()
      const intervals: [number, number][] = []
      if (!Number.isFinite(west) || !Number.isFinite(east)) {
        intervals.push([-180, 180])
      } else if (east - west >= 360) {
        intervals.push([-180, 180])
      } else if (east < west) {
        intervals.push([west, 180], [-180, east])
      } else {
        intervals.push([west, east])
      }
      const longitudeSpan = Math.max(
        1,
        intervals.reduce((total, [start, end]) => total + Math.max(0, end - start), 0),
      )
      const longitudePixelsPerDegree = Math.min(width / longitudeSpan, 4096)
      const latitudePixelsPerDegree = Math.max(
        0.01,
        Math.abs(
          map.project([0, map.getCenter().lat + 1]).y -
            map.project([0, map.getCenter().lat]).y,
        ),
      )
      const longitudeStep = chooseRulerStep(longitudePixelsPerDegree)
      const latitudeStep = chooseRulerStep(latitudePixelsPerDegree)

      const longitudeValues = new Set<number>()
      for (const [start, end] of intervals) {
        for (const value of rulerValues(start, end, longitudeStep)) {
          longitudeValues.add(value)
        }
      }
      const longitudeTicks = [...longitudeValues]
        .map((value) => ({
          value,
          x: map.project([value, 0]).x,
          label: formatRulerLongitude(value),
        }))
        .filter((tick) => tick.x >= safe.left + 24 && tick.x <= safe.right - 24)
        .sort((left, right) => left.x - right.x)
      const latitudeTicks = rulerValues(
        Math.max(-85, bounds.getSouth()),
        Math.min(85, bounds.getNorth()),
        latitudeStep,
      )
        .map((value) => ({
          value,
          y: map.project([0, value]).y,
          label: formatRulerLatitude(value),
        }))
        .filter((tick) => {
          if (tick.y < safe.top + frameTop + 12 || tick.y > safe.bottom - 12) return false
          // The left labels sit on x=0, so a label in the title's vertical band would
          // run under the wordmark. The top labels are above the title and unaffected.
          if (
            titleBox &&
            tick.y > titleBox.top - 6 &&
            tick.y < titleBox.bottom + 6 &&
            titleBox.left < 46 &&
            titleBox.right > 0
          ) {
            return false
          }
          return true
        })
        .sort((left, right) => left.y - right.y)

      const ticks = [
        ...longitudeTicks.map((tick) => ({ ...tick, side: 'longitude' as const })),
        ...latitudeTicks.map((tick) => ({ ...tick, side: 'latitude' as const })),
      ]
      for (let index = 0; index < ticks.length; index += 1) {
        let label = labelsRef.current[index]
        if (!label) {
          const root = document.createElement('span')
          root.className = 'map-edge-ruler-label'
          const tick = document.createElement('i')
          tick.className = 'map-edge-ruler-tick'
          const text = document.createElement('span')
          root.append(tick, text)
          container.appendChild(root)
          label = { root, text, tick }
          labelsRef.current[index] = label
        }
        const item = ticks[index]
        label.root.style.display = 'block'
        label.root.className = `map-edge-ruler-label is-${item.side}`
        label.text.textContent = item.label
        if (item.side === 'longitude') {
          label.root.style.left = `${item.x}px`
          label.root.style.top = `${safe.top + frameTop}px`
        } else {
          label.root.style.left = `${safe.left}px`
          label.root.style.top = `${item.y}px`
        }
      }
      for (let index = ticks.length; index < labelsRef.current.length; index += 1) {
        labelsRef.current[index].root.style.display = 'none'
      }
    }

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    update()
    map.on('move', schedule)
    map.on('zoom', schedule)
    map.on('resize', schedule)
    const parent = map.getContainer().parentElement
    const observer = new ResizeObserver(schedule)
    if (parent) observer.observe(parent)
    for (const selector of ['.map-title-panel', '.map-bottom-strip', '.map-status-card']) {
      const element = document.querySelector(selector)
      if (element) observer.observe(element)
    }
    const panel = document.querySelector('.map-cyclone')
    if (panel) observer.observe(panel)
    return () => {
      disposed = true
      if (frame) cancelAnimationFrame(frame)
      observer.disconnect()
      map.off('move', schedule)
      map.off('zoom', schedule)
      map.off('resize', schedule)
    }
  }, [map, advisoryOpen, tourActive])

  return <div className="map-edge-ruler" ref={containerRef} aria-hidden="true" />
}
