import type { Language } from '../lib/i18n'
import { translate } from '../lib/i18n'
import { dataUpdates, type DataUpdateContent } from '../lib/dataUpdates'
import { formatUpdateBasisTime, formatUpdateDateTime } from '../lib/updateTime'
import type { FieldModel } from '../lib/models'
import type { ForecastData, TropicalStorm } from '../types/weather'

/**
 * The data-freshness page in the information centre.
 *
 * It is a page of facts rather than a layer explanation, so it uses the same heading
 * and definition-list treatment as About: the first line says what was updated, and each
 * source gets its own row. The list is built from the run on screen and the published
 * model index, not from a fixed roster, because a source with no update has nothing to
 * say. The index is what lets AIGFS keep its own timestamp while AIFS is selected.
 */
export const DataUpdatesBody = ({
  forecast,
  storms,
  radarLatestTime = null,
  fieldModels = [],
  language,
  replay = false,
}: {
  forecast: ForecastData | null
  storms: TropicalStorm[]
  radarLatestTime?: string | null
  fieldModels?: readonly FieldModel[]
  language: Language
  replay?: boolean
}) => {
  const t = (key: string, params?: Record<string, string | number>) =>
    translate(language, key, params)
  const updates = dataUpdates(forecast, storms, radarLatestTime, fieldModels)
  const contentLabel = (content: DataUpdateContent | undefined): string =>
    content
      ? t(`dataUpdates.content.${content.basis}`, {
          time: formatUpdateBasisTime(content.time),
        })
      : '—'

  return (
    <>
      <h2>{t('dataUpdates.title')}</h2>
      <p className="article-body">{t('dataUpdates.intro')}</p>
      {replay ? <p className="article-caveat">{t('replay.dataUpdates')}</p> : null}
      {updates.length === 0 ? (
        <p className="article-caveat">{t('dataUpdates.empty')}</p>
      ) : (
        <div className="data-updates-table-wrap">
          <table className="data-updates-table">
            <thead>
              <tr>
                <th scope="col">{t('dataUpdates.column.source')}</th>
                <th scope="col">{t('dataUpdates.column.updated')}</th>
                <th scope="col">{t('dataUpdates.column.content')}</th>
                <th scope="col">{t('dataUpdates.column.next')}</th>
                <th scope="col">{t('dataUpdates.column.nextContent')}</th>
              </tr>
            </thead>
            <tbody>
              {updates.map((update) => (
                <tr key={update.id}>
                  <th scope="row">{update.label}</th>
                  <td className="data-update-when">
                    {formatUpdateDateTime(update.time)}
                  </td>
                  <td className="data-update-content">
                    {contentLabel(update.content)}
                  </td>
                  <td className="data-update-when">
                    {replay
                      ? '—'
                      : update.nextTime
                        ? formatUpdateDateTime(update.nextTime)
                        : '—'}
                  </td>
                  <td className="data-update-content">
                    {replay ? '—' : contentLabel(update.nextContent)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
