import { useLayoutEffect, useMemo, useRef } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'

import type { Language } from '../lib/i18n'
import { stormPointAtOffset } from '../lib/forecast'
import type { TropicalStorm } from '../types/weather'
import { TyphoonGlyph } from './TyphoonGlyph'

/**
 * The storms a reader can open while the advisory panel is closed.
 *
 * One chip per storm that exists at the hour on screen, placed at its centre. The chips
 * are the way back into the panel: once it is dismissed there is no header left to click,
 * and a reader who wants another storm's advisory should not have to reload the page or
 * hunt through a layer menu. They are shown only while the panel is hidden, so a storm is
 * not both described in the panel and labelled on the map at the same time.
 *
 * The position is the interpolated centre at the playhead, not the nearest six-hour step:
 * the markers exist to be clicked at the hour the reader is looking at, and a chip half a
 * step away from the storm it belongs to is the kind of error that reads as a bad forecast.
 * A storm whose track does not cover that hour has no chip, because there is nowhere to put
 * it.
 */
export const StormMarkers = ({
  map,
  storms,
  offsetHours,
  language,
  onSelect,
}: {
  map: MapLibreMap | null
  storms: TropicalStorm[]
  offsetHours: number
  language: Language
  onSelect: (storm: TropicalStorm) => void
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const visible = useMemo(
    () =>
      storms.flatMap((storm) => {
        const point = stormPointAtOffset(storm, offsetHours)
        return point ? [{ storm, point }] : []
      }),
    [storms, offsetHours],
  )

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!map || !container) return
    let frame = 0
    const place = () => {
      frame = 0
      for (const node of container.querySelectorAll<HTMLElement>('[data-storm-marker]')) {
        const longitude = Number(node.dataset.longitude)
        const latitude = Number(node.dataset.latitude)
        if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) continue
        const projected = map.project([longitude, latitude])
        node.style.transform =
          `translate(${projected.x}px, ${projected.y}px) ` +
          'translate(calc(var(--storm-marker-icon-size) / -2), -50%)'
      }
    }
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(place)
    }
    // Placed before the first paint, then on every camera move. `move` covers pan, zoom
    // and rotation; `resize` covers the container changing size under a fixed camera.
    place()
    map.on('move', schedule)
    map.on('resize', schedule)
    return () => {
      map.off('move', schedule)
      map.off('resize', schedule)
      if (frame !== 0) cancelAnimationFrame(frame)
    }
  }, [map, visible])

  return (
    <div className="storm-markers" ref={containerRef}>
      {visible.map(({ storm, point }) => {
        const name = markerName(storm, language)
        return (
          <button
            type="button"
            key={storm.id}
            className="storm-marker"
            data-storm-marker
            data-longitude={point.longitude}
            data-latitude={point.latitude}
            onClick={() => onSelect(storm)}
            aria-label={
              language === 'zh-Hant' ? `開啟${name}的分析簡報` : `Open the advisory for ${name}`
            }
          >
            <TyphoonGlyph className="storm-marker-glyph" size={16} />
            <span className="storm-marker-name">{name}</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * The name a chip can carry.
 *
 * A map chip is not the panel: the full label with the international number and the
 * JTWC code is right when it heads a page of prose and too long when it sits on a track.
 * The local name is enough to pick a storm out, with the id as the fallback for a system
 * no agency has named.
 */
const markerName = (storm: TropicalStorm, language: Language): string => {
  const name =
    language === 'zh-Hant'
      ? storm.nameZh || storm.name
      : storm.name || storm.nameZh
  return name && name !== storm.id ? name : storm.id
}
