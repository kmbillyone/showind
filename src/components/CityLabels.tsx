import { useEffect, useRef } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { Language } from '../lib/i18n'

interface CityFeature {
  type: 'Feature'
  geometry: { type: 'Point'; coordinates: [number, number] }
  properties: { name: string; nameZht: string; pop: number; pinned?: boolean }
}

interface CityCollection {
  type: 'FeatureCollection'
  features: CityFeature[]
}

/**
 * A marker: a dot on the city, with the name beside it.
 *
 * The dot is what pins a name to a place. The text alone reads as a floating caption
 * once the layer underneath changes, and on a field that covers the basemap there is
 * no shoreline or road left to anchor it to.
 */
interface CityMarker {
  root: HTMLDivElement
  dot: HTMLSpanElement
  label: HTMLSpanElement
}

interface PlacedBox {
  left: number
  right: number
  top: number
  bottom: number
}

/**
 * The only five places that get a name.
 *
 * This was every city in a 512-place file, ranked by population, so the map labelled
 * whatever it happened to be showing. Over a wind field a name is an assertion about
 * where the weather is, and 512 of them mostly said "somewhere in this rectangle".
 * These five are the ones a reader is actually locating themselves against: the two
 * cities either side of the strait this map is about, the two regional capitals, and
 * the one mainland city far enough north-west to orient by.
 *
 * Matching on the English name because that is the stable field in the file. The
 * Traditional Chinese forms carry a 市 suffix for four of the five, which is dropped
 * on the way out: the suffix is not part of the name the reader is looking for, and
 * it made the labels a different length for no reason.
 */
const SHOWN_CITIES = new Set(['Hong Kong', 'Taipei', 'Kaohsiung', 'Manila', 'Shanghai'])

/** Drops the administrative suffix, so 上海市 reads as 上海. */
const shortName = (name: string) => (name.length > 2 ? name.replace(/[市都]$/, '') : name)

/**
 * Label metrics, per viewport size.
 *
 * These have to be numbers rather than CSS because the collision test is done here,
 * on boxes this code builds, and a box sized for 14px text would reject a label it
 * has just drawn at 12px. The font size itself is applied in the stylesheet; these
 * are the numbers the stylesheet has to agree with.
 */
const DOT_RADIUS = 3
// Distance from the edge of the dot to the start of the text.
const DOT_GAP = 4

interface LabelMetrics {
  fontSize: number
  width: number
  height: number
  gap: number
}

/**
 * A phone shows less map, so a label covering a fifth of it is a problem rather than
 * a feature. 12px is still legible against the field and fits the same city name
 * alongside its dot.
 */
const metricsFor = (width: number): LabelMetrics =>
  width <= 760
    ? { fontSize: 12, width: 74, height: 17, gap: 5 }
    : { fontSize: 14, width: 88, height: 20, gap: 6 }

const overlaps = (box: PlacedBox, placed: PlacedBox[], gap: number) =>
  placed.some(
    (other) =>
      box.left < other.right + gap &&
      box.right + gap > other.left &&
      box.top < other.bottom + gap &&
      box.bottom + gap > other.top,
  )

/**
 * City names drawn as a DOM overlay instead of a MapLibre symbol layer.
 *
 * MapLibre renders labels from PBF glyphs, and the glyph host behind the
 * OpenFreeMap basemap serves no CJK coverage, so Traditional Chinese names would
 * come out blank. DOM text uses the browser's own fonts and therefore needs no
 * glyph service, and it takes its colours from CSS custom properties so it
 * follows the light and dark themes for free.
 *
 * The map disables rotation and pitch, so the projection stays axis aligned and
 * screen-space placement is exact. Positions are written straight to the DOM on
 * a rAF rather than through React state, because this runs on every move and
 * zoom frame.
 */
export const CityLabels = ({ map, language }: { map: MapLibreMap | null; language: Language }) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const citiesRef = useRef<CityFeature[]>([])
  const markersRef = useRef<CityMarker[]>([])
  const updateRef = useRef<() => void>(() => {})

  useEffect(() => {
    if (!map) return
    let cancelled = false
    fetch('/cities.geojson')
      .then((response) => (response.ok ? response.json() : null))
      .then((collection: CityCollection | null) => {
        if (cancelled || !collection?.features) return
        citiesRef.current = collection.features
        // The first layout pass runs before this resolves, so the labels have to
        // be placed again now that there is something to place.
        updateRef.current()
      })
      .catch(() => {
        // City labels are decorative; a missing file should not break the map.
      })
    return () => {
      cancelled = true
    }
  }, [map])

  useEffect(() => {
    if (!map) return
    const container = containerRef.current
    if (!container) return

    const update = () => {
      const cities = citiesRef.current
      if (!cities.length) return

      const { width, height } = map.getCanvas()
      const { width: labelWidth, height: labelHeight, gap, fontSize } = metricsFor(width)
      const bounds = map.getBounds()
        const placed: PlacedBox[] = []
        const placedDots: PlacedBox[] = []
        let used = 0

        for (const city of cities) {
          if (!SHOWN_CITIES.has(city.properties.name)) continue
          const [longitude, latitude] = city.geometry.coordinates
          if (
            longitude < bounds.getWest() - 12 ||
            longitude > bounds.getEast() + 12 ||
            latitude < bounds.getSouth() - 12 ||
            latitude > bounds.getNorth() + 12
          ) continue

          const point = map.project([longitude, latitude])
          if (point.x < -labelWidth || point.x > width + labelWidth) continue
          if (point.y < 0 || point.y > height) continue

          // Collision is tested on the text extent, not on the dot. A dot is a few
          // pixels wide and a marker whose label is hidden by its neighbour is still
          // worth keeping, since the dot is the precise part.
          const left = point.x + DOT_GAP + DOT_RADIUS
          const top = point.y - labelHeight / 2
          const box: PlacedBox = { left, right: left + labelWidth, top, bottom: top + labelHeight }
          const dotBox: PlacedBox = {
            left: point.x - DOT_RADIUS,
            right: point.x + DOT_RADIUS,
            top: point.y - DOT_RADIUS,
            bottom: point.y + DOT_RADIUS,
          }
          if (overlaps(box, placed, gap)) continue
          if (overlaps(dotBox, placedDots, gap)) continue
          placed.push(box)
          placedDots.push(dotBox)

          let marker = markersRef.current[used]
          if (!marker) {
            const root = document.createElement('div')
            root.className = 'city-marker'
            const dot = document.createElement('span')
            dot.className = 'city-dot'
            const label = document.createElement('span')
            label.className = 'city-label'
            root.append(dot, label)
            container.appendChild(root)
            marker = { root, dot, label }
            markersRef.current.push(marker)
          }
          marker.label.textContent =
            language === 'zh-Hant' ? shortName(city.properties.nameZht) : city.properties.name
          marker.root.style.transform = `translate(${Math.round(point.x)}px, ${Math.round(point.y)}px)`
          marker.root.style.display = 'block'
          marker.root.style.fontSize = `${fontSize}px`
          used += 1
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
    return () => {
      map.off('move', update)
      map.off('zoom', update)
      map.off('resize', update)
      updateRef.current = () => {}
    }
  }, [map, language])

  return <div className="city-labels" ref={containerRef} aria-hidden="true" />
}
