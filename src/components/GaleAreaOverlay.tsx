import { useEffect, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'

import { envelopePath, galeAt, galeRing, ringPath } from '../lib/galeArea'
import type { ActiveModelTrack } from '../lib/guidance'

/**
 * One authority/model gale area, drawn on the forecast-track comparison layer.
 *
 * The solid ring is the gale area at the playhead. The dashed ring is the union of
 * every forecast gale polygon in the active cycle, precomputed by the publisher.
 * There is no replay-specific branch: the document is the same in live and test runs.
 */
export const GaleAreaOverlay = ({
  map,
  source,
  offsetHours,
}: {
  map: MapLibreMap | null
  source: ActiveModelTrack | null
  offsetHours: number
}) => {
  const [, force] = useState(0)
  const frameRef = useRef<number | null>(null)

  useEffect(() => {
    if (!map) return
    const update = () => {
      if (frameRef.current !== null) return
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null
        force((value) => value + 1)
      })
    }
    map.on('move', update)
    map.on('resize', update)
    update()
    return () => {
      map.off('move', update)
      map.off('resize', update)
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    }
  }, [map])

  if (!map || !source) return null
  const current = galeAt(source.track.points, offsetHours)
  if (!current) return null
  const canvas = map.getCanvas()
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const project = (lon: number, lat: number) => map.project([lon, lat])
  const ring = galeRing(current.centre, current.gale.quadrantsNm)
  if (!ring) return null
  const solid = `${ringPath(ring, project)} Z`
  const envelope = source.track.galeEnvelope
    ? envelopePath(source.track.galeEnvelope, project)
    : null
  const lead = Math.max(0, Math.round(offsetHours))

  return (
    <div
      className="gale-area-overlay"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 3,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
      data-gale-source={source.source.id}
      data-gale-lead={lead}
      data-gale-envelope={envelope ? '1' : '0'}
      data-testid="gale-area-overlay"
    >
      <svg
        width={width}
        height={height}
        style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
        aria-hidden="true"
      >
        {envelope ? (
          <path
            d={envelope}
            fill={`${source.color}12`}
            fillRule="evenodd"
            stroke={source.color}
            strokeOpacity={0.8}
            strokeWidth={1.5}
            strokeDasharray="8 5"
          />
        ) : null}
        <path
          d={solid}
          fill={`${source.color}24`}
          fillRule="evenodd"
          stroke={source.color}
          strokeWidth={1.8}
        />
      </svg>
    </div>
  )
}
