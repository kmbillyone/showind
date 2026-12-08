import type { ActiveModelTrack } from '../lib/guidance'

/**
 * The compact track-source key.
 *
 * The desktop source legend is docked at the bottom-left and carries the same sources
 * with their toggles. On a phone that card has no room, so the map falls back to this
 * one-line key to the coloured lines.
 */
export const ForecastTrackLegend = ({
  tracks,
  showSpread = false,
  t,
}: {
  tracks: readonly ActiveModelTrack[]
  showSpread?: boolean
  t: (key: string) => string
}) => (
  <div
    className="map-legend forecast-track-legend glass-card"
    aria-label={t('forecastTracks.legend')}
  >
    <span className="forecast-track-legend-title">{t('forecastTracks.legend')}</span>
    {tracks.length === 0 ? (
      <span className="forecast-track-legend-empty">
        {t('forecastTracks.legendEmpty')}
      </span>
    ) : (
      <span className="forecast-track-legend-items">
        {tracks.map((entry) => (
          <span className="forecast-track-legend-item" key={entry.source.id}>
            <span
              className="forecast-track-legend-swatch"
              style={{ backgroundColor: entry.color }}
              aria-hidden="true"
            />
            <span>{entry.source.label}</span>
          </span>
        ))}
        {showSpread ? (
          <span className="forecast-track-legend-item forecast-track-legend-spread">
            <span className="forecast-track-legend-spread-line" aria-hidden="true" />
            <span>{t('forecastTracks.spreadLegend')}</span>
          </span>
        ) : null}
      </span>
    )}
  </div>
)
