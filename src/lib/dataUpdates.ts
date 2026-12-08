import type { Advisory } from './advisory'
import type { FieldModel } from './models'
import type { ForecastData, TropicalStorm } from '../types/weather'

/**
 * When each data source behind the site last changed.
 *
 * The model, the three agencies and the forecast publication do not update on one
 * clock: AIFS publishes a run every six hours and the site adds derived documents
 * afterwards, while HKO, JMA and JTWC issue bulletins on their own schedules. A single
 * "last updated" line would therefore be true of one source and false of the rest, which
 * is why the information centre lists them separately.
 *
 * The times are read from what this run actually carries. An agency with no observation
 * and no advisory is absent rather than shown with a guessed time: "no data" and "the
 * data is six hours old" are different statements, and the page exists to tell them
 * apart.
 */
export type DataSourceId =
  | 'aifs'
  | 'aigfs'
  | 'hko'
  | 'jma'
  | 'jtwc'
  | 'satellite'
  | 'radar'

export type DataUpdateKind = 'updated' | 'issued' | 'observed'

/** What a published update contains, and the run or observation it is based on. */
export type DataUpdateBasis = 'forecast' | 'observation' | 'observationAndForecast'

export interface DataUpdateContent {
  basis: DataUpdateBasis
  /** The model run or observation time the product is based on. */
  time: string
}

export interface DataUpdate {
  id: DataSourceId
  /** The name shown in the page: AIFS, AIGFS, HKO, JMA or JTWC. */
  label: string
  /** ISO timestamp of the latest thing known for this source. */
  time: string
  kind: DataUpdateKind
  /** The model run the published product belongs to, for AIFS or AIGFS. */
  runTime?: string
  /** What the last update contains. */
  content?: DataUpdateContent
  /** What the next expected update will contain. */
  nextContent?: DataUpdateContent
  /**
   * The expected publication time for the next run, when this source has one.
   *
   * Model runs use the six-hour cycle and the site's measured run-to-publication delay.
   * If that time has already passed the run is overdue and the time stays visible: it is
   * an estimate, not a promise, and replacing it with a later cycle would hide the delay.
   * Satellite and radar use the local scheduler slots. Agencies do not publish on a fixed
   * cadence we can promise, so they leave this absent.
   */
  nextTime?: string
}

const MODEL_CYCLE_MS = 6 * 60 * 60 * 1000
/**
 * AIFS Single's run-to-publication delay on this site.
 *
 * ECMWF releases the run about 5h45 after its initialization, then the site spends time
 * downloading and processing it. The 2026-11-08/09 production runs reached the public
 * pointer 6h15-6h30 after initialization, including one track delay, so 6h30 is the
 * round estimate. It is still an estimate: a late run or a slow portal pushes it out.
 */
const AIFS_PUBLISH_DELAY_MS = (6 * 60 + 30) * 60 * 1000
/**
 * AIGFS's run-to-publication delay.
 *
 * Recent production runs reached the public pointer 4h26-4h48 after initialization;
 * 5h00 leaves room for the occasional track retry.
 */
const AIGFS_PUBLISH_DELAY_MS = 5 * 60 * 60 * 1000
const SATELLITE_UPDATE_MINUTES = [5, 20, 35, 50] as const
const RADAR_UPDATE_MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55] as const

interface ModelSchedule {
  /** When the next run is expected to be public. */
  time: string
  /** The initialization time that next run will be based on. */
  runTime: string
}

const nextModelSchedule = (
  runTime: string | undefined,
  delayMs: number,
): ModelSchedule | undefined => {
  if (!runTime) return undefined
  const run = new Date(runTime)
  if (Number.isNaN(run.getTime())) return undefined
  const cycle = Math.floor(run.getTime() / MODEL_CYCLE_MS) * MODEL_CYCLE_MS
  const nextRun = cycle + MODEL_CYCLE_MS
  return {
    time: new Date(nextRun + delayMs).toISOString(),
    runTime: new Date(nextRun).toISOString(),
  }
}

const nextSlot = (now: Date, minutes: readonly number[]): string | undefined => {
  if (Number.isNaN(now.getTime())) return undefined
  const candidate = new Date(now)
  candidate.setUTCSeconds(0, 0)
  candidate.setUTCMinutes(candidate.getUTCMinutes() + 1)
  for (let step = 0; step < 60; step += 1) {
    if (minutes.includes(candidate.getUTCMinutes())) {
      return candidate.toISOString()
    }
    candidate.setUTCMinutes(candidate.getUTCMinutes() + 1)
  }
  return undefined
}

const SOURCE_ORDER: DataSourceId[] = [
  'aifs',
  'aigfs',
  'hko',
  'jma',
  'jtwc',
  'satellite',
  'radar',
]
const SOURCE_LABELS: Record<DataSourceId, string> = {
  aifs: 'AIFS',
  aigfs: 'AIGFS',
  hko: 'HKO',
  jma: 'JMA',
  jtwc: 'JTWC',
  satellite: 'Satellite',
  radar: 'Radar',
}

const sourceId = (value: string | undefined | null): DataSourceId | null => {
  const source = (value ?? '').toLowerCase()
  if (source === 'aifs' || source === 'ecmwf' || source === 'aifs-single') return 'aifs'
  if (source === 'aigfs' || source === 'noaa-aigfs') return 'aigfs'
  if (source === 'hko') return 'hko'
  if (source === 'jma') return 'jma'
  if (source === 'jtwc') return 'jtwc'
  if (source === 'satellite') return 'satellite'
  if (source === 'radar') return 'radar'
  return null
}

const validTime = (value: string | undefined | null): string | null => {
  if (!value) return null
  return Number.isNaN(Date.parse(value)) ? null : value
}

/** The later of two valid timestamps, keeping the first when the second is absent. */
const laterOf = (current: string, candidate?: string | null): string => {
  const time = validTime(candidate)
  return time && Date.parse(time) > Date.parse(current) ? time : current
}

/** The first-read time recorded for the exact fix a row is about. */
const seenAtFor = (
  entries: Record<string, string> | undefined,
  time: string,
): string | undefined => {
  if (!entries) return undefined
  const target = Date.parse(time)
  for (const [fix, seen] of Object.entries(entries)) {
    if (Date.parse(fix) === target) return seen
  }
  return undefined
}

/**
 * Latest per source, with the source a time came from.
 *
 * `kind` is not a ranking rule: an agency's newest observed fix and its newest advisory
 * can be the same instant, and the first one seen is kept. `basisTime` is the analysis
 * or observation the product is built on, which can be older than its issue time.
 */
export const dataUpdates = (
  forecast: ForecastData | null,
  storms: TropicalStorm[] = [],
  radarLatestTime: string | null = null,
  fieldModels: readonly FieldModel[] = [],
  now: Date = new Date(),
): DataUpdate[] => {
  if (!forecast) return []
  const latest = new Map<
    DataSourceId,
    { time: string; kind: DataUpdateKind; runTime?: string; basisTime: string }
  >()

  const consider = (
    rawSource: string | undefined | null,
    rawTime: string | undefined | null,
    kind: DataUpdateKind,
    runTime?: string,
    basisTime?: string | null,
  ) => {
    const id = sourceId(rawSource)
    const time = validTime(rawTime)
    if (!id || !time) return
    const current = latest.get(id)
    if (current && Date.parse(current.time) >= Date.parse(time)) return
    latest.set(id, {
      time,
      kind,
      ...(validTime(runTime) ? { runTime: runTime as string } : {}),
      basisTime: validTime(basisTime) ?? time,
    })
  }

  // The manifest's updatedAt is when the published run (and its derived documents) was
  // written. The run time is shown beside it so a reader can tell a fresh download of an
  // old forecast from a forecast that is itself new.
  consider('aifs', forecast.updatedAt, 'updated', forecast.runTime, forecast.runTime)

  // AIGFS is a separate publisher on its own clock. The model index carries its last
  // publication time even while AIFS is the selected field model; when AIGFS is selected,
  // the loaded field manifest is the freshest source and wins if it is newer.
  const aigfs = fieldModels.find((model) => model.id === 'aigfs')
  consider('aigfs', aigfs?.updatedAt, 'updated', aigfs?.runTime, aigfs?.runTime)
  if (forecast.fieldModelId === 'aigfs') {
    consider(
      'aigfs',
      forecast.fieldUpdatedAt,
      'updated',
      forecast.fieldRunTime,
      forecast.fieldRunTime,
    )
  }

  const advisories: Advisory[] = [
    ...(forecast.advisory ? [forecast.advisory] : []),
    ...(forecast.advisories ?? []),
  ]
  for (const advisory of advisories) {
    const source = advisory.source ?? advisory.current?.source
    const basis = advisory.current?.time
    consider(source, advisory.current?.time, 'observed', undefined, basis)
    for (const report of Object.values(advisory.report ?? {})) {
      consider(source, report.issuedIso, 'issued', undefined, basis)
    }
  }

  for (const observation of forecast.satelliteObservations ?? []) {
    consider(
      'satellite',
      observation.observedAt,
      'observed',
      undefined,
      observation.observedAt,
    )
  }

  // Radar is loaded independently of the model run, so its latest frame is passed in
  // rather than read from the manifest.
  consider('radar', radarLatestTime, 'observed', undefined, radarLatestTime)

  for (const storm of storms) {
    for (const point of storm.observed ?? []) {
      consider(point.source, point.time, 'observed', undefined, point.time)
    }
    consider(
      storm.observedCurrent?.source,
      storm.observedCurrent?.time,
      'observed',
      undefined,
      storm.observedCurrent?.time,
    )
  }

  // The tracks file clips an observed point at the model run time, so an agency can
  // have a newer fix recorded by the authority snapshot but no point in the run.
  // The first-seen map is also a roster: if it knows a fix, the source belongs in the
  // table even when the forecast track does not carry it.
  for (const [source, entries] of Object.entries(
    forecast.authorityFirstSeen ?? {},
  )) {
    const id = sourceId(source)
    if (id !== 'hko' && id !== 'jma' && id !== 'jtwc') continue
    const newest = Object.keys(entries)
      .filter((time) => !Number.isNaN(Date.parse(time)))
      .sort((left, right) => Date.parse(left) - Date.parse(right))
      .at(-1)
    if (newest) consider(source, newest, 'observed', undefined, newest)
  }

  return SOURCE_ORDER.flatMap((id) => {
    const entry = latest.get(id)
    if (!entry) return []
    const isModel = id === 'aifs' || id === 'aigfs'
    const schedule = isModel
      ? nextModelSchedule(
          entry.runTime,
          id === 'aifs' ? AIFS_PUBLISH_DELAY_MS : AIGFS_PUBLISH_DELAY_MS,
        )
      : undefined
    const nextTime =
      schedule?.time ??
      (id === 'satellite'
        ? nextSlot(now, SATELLITE_UPDATE_MINUTES)
        : id === 'radar'
          ? nextSlot(now, RADAR_UPDATE_MINUTES)
          : undefined)
    const content = isModel
      ? entry.runTime
        ? { basis: 'forecast' as const, time: entry.runTime }
        : undefined
      : id === 'hko' || id === 'jma' || id === 'jtwc'
        ? { basis: 'observationAndForecast' as const, time: entry.basisTime }
        : { basis: 'observation' as const, time: entry.basisTime }
    const nextContent = schedule
      ? { basis: 'forecast' as const, time: schedule.runTime }
      : nextTime && (id === 'satellite' || id === 'radar')
        ? { basis: 'observation' as const, time: nextTime }
        : undefined
    const guidanceUpdatedAt =
      id === 'hko' || id === 'jma' || id === 'jtwc'
        ? (forecast.modelTracks ?? []).find((source) => source.id === id)?.updatedAt
        : undefined
    const authoritySeenAt =
      id === 'hko' || id === 'jma' || id === 'jtwc'
        ? seenAtFor(forecast.authorityFirstSeen?.[id], entry.basisTime)
        : undefined
    const updatedAt =
      id === 'satellite'
        ? laterOf(entry.time, forecast.satelliteUpdatedAt)
        : authoritySeenAt
          ? laterOf(entry.time, authoritySeenAt)
          : guidanceUpdatedAt
            ? laterOf(entry.time, guidanceUpdatedAt)
            : entry.time
    return [{
      id,
      label: SOURCE_LABELS[id],
      time: updatedAt,
      kind: entry.kind,
      ...(entry.runTime ? { runTime: entry.runTime } : {}),
      ...(content ? { content } : {}),
      ...(nextContent ? { nextContent } : {}),
      ...(nextTime ? { nextTime } : {}),
    }]
  })
}
