import { DISPLAY_TIME_ZONE } from '../lib/timeline'
import type { RadarFrame, RadarProduct } from '../lib/radar'

/**
 * The radar scale, in the same vertical-ramp language as every model field.
 *
 * The colours are now product-specific. HKO publishes a numbered rainfall-rate scale
 * with sixteen bands, and RainViewer's public tiles use its Universal Blue reflectivity
 * table. A single invented ramp would be easier, but it would also claim that a green
 * pixel means the same thing on HKO and on RainViewer when it does not.
 */

interface LegendStop {
  at: number
  color: string
}

interface LegendTick {
  at: number
  label: string
}

interface LegendSpec {
  stops: LegendStop[]
  ticks: LegendTick[]
  unit: string
  /** HKO and RainViewer publish their strongest returns at the top of the scale. */
  highAtTop: boolean
  /** HKO's scale is sixteen flat bands, not a continuous gradient. */
  discrete?: boolean
}

// HKO's official 64/128/256 km rainfall-rate colour bar, low to high. The values are
// sampled from the colourbar_radar_k.png resource beside the radar KML:
// https://www.hko.gov.hk/wxinfo/radars/radar_064_kml/resources/colorbar_radar_k.png
const HKO_STOPS: LegendStop[] = [
  { at: 0, color: '#00c8fa' }, // 0.15-0.50 mm/h
  { at: 1 / 16, color: '#0090f4' }, // 0.50-1
  { at: 2 / 16, color: '#3c96ff' }, // 1-2
  { at: 3 / 16, color: '#008045' }, // 2-3
  { at: 4 / 16, color: '#00a235' }, // 3-5
  { at: 5 / 16, color: '#00d000' }, // 5-7
  { at: 6 / 16, color: '#00f507' }, // 7-10
  { at: 7 / 16, color: '#77ff00' }, // 10-15
  { at: 8 / 16, color: '#e0d000' }, // 15-30
  { at: 9 / 16, color: '#ffdc00' }, // 30-50
  { at: 10 / 16, color: '#f0b000' }, // 50-75
  { at: 11 / 16, color: '#f08000' }, // 75-100
  { at: 12 / 16, color: '#f00000' }, // 100-150
  { at: 13 / 16, color: '#ff0000' }, // 150-200
  { at: 14 / 16, color: '#c0006a' }, // 200-300
  { at: 15 / 16, color: '#f000f0' }, // >300
]

// HKO's sixteen bands, labelled at the band centres by their lower bound. This is the
// same density as HKO's own 263px colour bar; the numbers fit inside the 32px mobile ramp.
const HKO_TICKS: LegendTick[] = [
  { at: 1 / 32, label: '300+' },
  { at: 3 / 32, label: '200' },
  { at: 5 / 32, label: '150' },
  { at: 7 / 32, label: '100' },
  { at: 9 / 32, label: '75' },
  { at: 11 / 32, label: '50' },
  { at: 13 / 32, label: '30' },
  { at: 15 / 32, label: '15' },
  { at: 17 / 32, label: '10' },
  { at: 19 / 32, label: '7' },
  { at: 21 / 32, label: '5' },
  { at: 23 / 32, label: '3' },
  { at: 25 / 32, label: '2' },
  { at: 27 / 32, label: '1' },
  { at: 29 / 32, label: '0.5' },
  { at: 31 / 32, label: '0.15' },
]

// RainViewer's public API is restricted to colour scheme 2, Universal Blue. The table
// below is the Universal Blue column of
// https://www.rainviewer.com/files/rainviewer_api_colors_table.csv
// sampled at 5 dBZ intervals. Alpha is kept because the source table is translucent at
// the low end; the map shows through there exactly as it does under the tiles.
const RAINVIEWER_STOPS: LegendStop[] = [
  { at: 0, color: 'rgba(146, 136, 113, 0.392)' }, // 5 dBZ
  { at: 1 / 12, color: 'rgba(206, 192, 135, 0.588)' }, // 10
  { at: 2 / 12, color: '#88ddee' }, // 15
  { at: 3 / 12, color: '#00a3e0' }, // 20
  { at: 4 / 12, color: '#0077aa' }, // 25
  { at: 5 / 12, color: '#005588' }, // 30
  { at: 6 / 12, color: '#ffee00' }, // 35
  { at: 7 / 12, color: '#ffaa00' }, // 40
  { at: 8 / 12, color: '#ff4400' }, // 45
  { at: 9 / 12, color: '#c10000' }, // 50
  { at: 10 / 12, color: '#ffaaff' }, // 55
  { at: 11 / 12, color: '#ff77ff' }, // 60
  { at: 1, color: '#ffffff' }, // 65
]

const RAINVIEWER_TICKS: LegendTick[] = [
  { at: 1 - 55 / 60, label: '60' },
  { at: 1 - 45 / 60, label: '50' },
  { at: 1 - 35 / 60, label: '40' },
  { at: 1 - 25 / 60, label: '30' },
  { at: 1 - 15 / 60, label: '20' },
  { at: 1 - 5 / 60, label: '10' },
]

// The old shared ramp remains for JMA and for any future product without a published
// table. It is deliberately qualitative rather than pretending to be an exact scale.
const GENERIC_STOPS: LegendStop[] = [
  { at: 0, color: '#5bc0ff' },
  { at: 0.12, color: '#0090f4' },
  { at: 0.28, color: '#00d27a' },
  { at: 0.42, color: '#77ff00' },
  { at: 0.55, color: '#ffdc00' },
  { at: 0.66, color: '#ffb000' },
  { at: 0.76, color: '#ff5a36' },
  { at: 0.86, color: '#f00000' },
  { at: 0.94, color: '#c0006a' },
  { at: 1, color: '#f000f0' },
]

const RAIN_RATE_TICKS = [0.5, 2, 10, 30, 50, 100, 200] as const
const INTENSITY_TICKS = [
  { at: 0.12, key: 'radar.legend.light' },
  { at: 0.38, key: 'radar.legend.moderate' },
  { at: 0.65, key: 'radar.legend.heavy' },
  { at: 0.9, key: 'radar.legend.intense' },
] as const

const rainRatePosition = (value: number): number => {
  const low = Math.log10(0.1)
  const high = Math.log10(300)
  return Math.min(0.98, Math.max(0.02, (Math.log10(value) - low) / (high - low)))
}

const specFor = (product: RadarProduct, t: (key: string) => string): LegendSpec => {
  if (product.legend === 'hko-rain-rate') {
    return {
      stops: HKO_STOPS,
      ticks: HKO_TICKS,
      unit: 'mm/h',
      highAtTop: true,
      discrete: true,
    }
  }
  if (product.legend === 'rainviewer-dbz') {
    return {
      stops: RAINVIEWER_STOPS,
      ticks: RAINVIEWER_TICKS,
      unit: 'dBZ',
      highAtTop: true,
    }
  }
  if (product.legend === 'rain-rate') {
    return {
      stops: GENERIC_STOPS,
      ticks: RAIN_RATE_TICKS.map((value) => ({
        at: rainRatePosition(value),
        label: String(value),
      })),
      unit: 'mm/h',
      highAtTop: false,
    }
  }
  return {
    stops: GENERIC_STOPS,
    ticks: INTENSITY_TICKS.map((tick) => ({
      at: tick.at,
      label: t(tick.key),
    })),
    unit: t('radar.legend.intensity'),
    highAtTop: false,
  }
}

const gradientFor = ({ stops, highAtTop, discrete }: LegendSpec): string => {
  const ordered = highAtTop
    ? [...stops].reverse().map((stop) => ({ ...stop, at: 1 - stop.at }))
    : stops
  if (discrete) {
    const count = ordered.length
    const bands = ordered.map(
      (stop, index) =>
        `${stop.color} ${((index / count) * 100).toFixed(3)}% ${(
          ((index + 1) / count) *
          100
        ).toFixed(3)}%`,
    )
    return `linear-gradient(to bottom, ${bands.join(', ')})`
  }
  return `linear-gradient(to bottom, ${ordered
    .map((stop) => `${stop.color} ${(stop.at * 100).toFixed(1)}%`)
    .join(', ')})`
}

export const RadarLegend = ({
  product,
  frame,
  t,
}: {
  product: RadarProduct
  frame: RadarFrame | null
  t: (key: string, params?: Record<string, string | number>) => string
}) => {
  const frameTime = frame
    ? new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: DISPLAY_TIME_ZONE,
      }).format(new Date(frame.validTime))
    : null
  const spec = specFor(product, t)
  const lowColor = spec.stops[0].color
  const highColor = spec.stops[spec.stops.length - 1].color
  const headColor = spec.highAtTop ? highColor : lowColor
  const footColor = spec.highAtTop ? lowColor : highColor
  const description = [
    t(product.labelKey),
    product.source,
    frameTime ? t('radar.frameAt', { time: frameTime }) : null,
    frame?.coverageTileTemplate || product.coverageMask ? t('radar.coverageGap') : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div
      className="map-legend map-legend--ramp radar-legend"
      title={description}
      aria-label={description}
    >
      <div className="legend-vertical">
        <div className="legend-head" style={{ backgroundColor: headColor }} aria-hidden="true" />
        <div className="legend-unit" style={{ backgroundColor: headColor }}>
          {spec.unit}
        </div>
        <div
          className="legend-gradient"
          style={{ backgroundImage: gradientFor(spec) }}
        >
          <div className="legend-labels">
            {spec.ticks.map((tick) => (
              <span key={`${tick.at}-${tick.label}`} style={{ top: `${tick.at * 100}%` }}>
                {tick.label}
              </span>
            ))}
          </div>
        </div>
        <div className="legend-foot" style={{ backgroundColor: footColor }} aria-hidden="true" />
      </div>
    </div>
  )
}
