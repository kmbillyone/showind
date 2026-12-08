import {
  modelTrackColor,
  modelTracksForStorm,
  type ActiveModelTrack,
  type ModelTrackSource,
} from '../lib/guidance'
import type { TropicalStorm } from '../types/weather'

/**
 * Source selection for the forecast-track layer.
 *
 * The same controls are used in the map's bottom-left legend and in Settings, which is
 * the only place they are reachable on a phone. Keeping one component means a source
 * cannot be listed in one place and quietly missing from the other.
 */
const AI_TRACK_IDS = new Set(['aifs', 'aigfs'])

export const ForecastTrackControls = ({
  sources,
  storm,
  activeIds,
  onToggle,
  spreadAvailable = false,
  showSpread = true,
  onToggleSpread,
  galeTracks,
  galeSourceId = null,
  onGaleSourceChange,
  t,
  variant = 'panel',
}: {
  sources: readonly ModelTrackSource[]
  storm: TropicalStorm | null
  activeIds: ReadonlySet<string>
  onToggle: (id: string) => void
  /** Whether at least one active source has member tracks for this storm. */
  spreadAvailable?: boolean
  showSpread?: boolean
  onToggleSpread?: () => void
  /**
   * The sources that can draw a gale area for this storm. The app passes the guidance
   * documents directly so a selected field model keeps its radii when its comparison
   * line is promoted. Stories and callers that omit it fall back to the active list.
   */
  galeTracks?: readonly ActiveModelTrack[]
  /** The one source whose gale area is drawn, or null for none. */
  galeSourceId?: string | null
  onGaleSourceChange?: (id: string | null) => void
  t: (key: string) => string
  variant?: 'panel' | 'settings'
}) => {
  if (!storm) return null
  const active = modelTracksForStorm(sources, storm)
  const available = sources.filter((source) =>
    active.some((entry) => entry.source.id === source.id),
  )
  // The gale selector is deliberately independent of the line checkboxes: a reader may
  // want the ring without the comparison line, and an option that vanished when its
  // checkbox was cleared would leave the select showing a value it no longer lists.
  const galeSources = (galeTracks ?? active)
    .filter((entry) => entry.track.points.some((point) => point.gale))
    .map((entry) => entry.source)
    .filter(
      (source, index, all) =>
        all.findIndex((candidate) => candidate.id === source.id) === index,
    )
  const selectedGaleId = galeSources.some((source) => source.id === galeSourceId)
    ? galeSourceId
    : null
  if (available.length === 0 && galeSources.length === 0) return null

  const groups = [
    {
      kind: 'ai' as const,
      label: t('forecastTracks.aiModels'),
      members: available.filter(
        (source) => source.kind === 'aifs' || AI_TRACK_IDS.has(source.id),
      ),
    },
    {
      kind: 'traditional' as const,
      label: t('forecastTracks.traditionalModels'),
      members: available.filter(
        (source) => source.kind === 'deterministic' && !AI_TRACK_IDS.has(source.id),
      ),
    },
    {
      kind: 'authority' as const,
      label: t('forecastTracks.authorities'),
      members: available.filter((source) => source.kind === 'authority'),
    },
  ].filter((group) => group.members.length > 0)

  return (
    <section
      className={
        variant === 'settings'
          ? 'forecast-track-controls forecast-track-settings'
          : 'forecast-track-controls forecast-track-panel glass-card'
      }
      aria-label={t('forecastTracks.legend')}
    >
      {spreadAvailable && onToggleSpread ? (
        <label
          className="forecast-track-spread"
          title={t('forecastTracks.spreadHint')}
        >
          <input
            type="checkbox"
            checked={showSpread}
            onChange={onToggleSpread}
          />
          <span className="forecast-track-spread-swatch" aria-hidden="true" />
          <span>{t('forecastTracks.spread')}</span>
        </label>
      ) : null}

      <div className="forecast-track-list">
        {groups.map((group) => (
          <div className="forecast-track-group" key={group.kind}>
            <span className="forecast-track-group-label">{group.label}</span>
            {group.members.map((source) => {
              const index = sources.findIndex((candidate) => candidate.id === source.id)
              const color = modelTrackColor(source.id, Math.max(0, index))
              return (
                <label className="forecast-track-row" key={source.id}>
                  <input
                    type="checkbox"
                    checked={activeIds.has(source.id)}
                    onChange={() => onToggle(source.id)}
                  />
                  <span
                    className="forecast-track-swatch"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                  <span className="forecast-track-name">{source.label}</span>
                </label>
              )
            })}
          </div>
        ))}
      </div>

      {onGaleSourceChange ? (
        <div className="forecast-track-gale">
          <label className="forecast-track-gale-row">
            <span className="forecast-track-group-label">
              {t('forecastTracks.galeArea')}
            </span>
            <select
              value={selectedGaleId ?? ''}
              onChange={(event) =>
                onGaleSourceChange(event.target.value || null)
              }
            >
              <option value="">{t('forecastTracks.galeNone')}</option>
              {galeSources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.label}
                </option>
              ))}
            </select>
          </label>
          {galeSources.length === 0 ? (
            <span className="forecast-track-gale-hint">
              {t('forecastTracks.galeUnavailable')}
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
