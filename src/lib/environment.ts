/**
 * The structured environment advisory.
 *
 * `environment.json` is written after a run is published, like `packet.json` and
 * `packet.json`. The packet carries the rendered prose; this document carries the
 * machine-readable key steps, segments, factors and causes the tour needs.
 */
export interface EnvironmentStep {
  step: number
  offsetHours: number
  validTime: string
  latitude: number
  longitude: number
  headingDeg: number | null
  speedKmh: number | null
}

export interface EnvironmentSegment {
  fromStep: number
  toStep: number
  fromOffsetHours: number
  toOffsetHours: number
  heading: string | null
  trackFactors: string[]
  intensityFactors: string[]
  intensityEnvironment: string | null
  confidence: string | null
  textZh: string
  textEn: string | null
  timeZh: string | null
  timeEn: string | null
}

export interface EnvironmentKeyStep {
  step: number
  role: string
  why: string | null
}

export interface EnvironmentFlow {
  step: number
  offsetHours: number
  upperState: string | null
  upperDirection: string | null
  upperChannels: number | null
  upperBreadth: string | null
  upperTrend: string | null
  lowerState: string | null
  lowerDirection: string | null
  lowerChannels: number | null
  lowerBreadth: string | null
  lowerTrend: string | null
  channel: string | null
  channelTrend: string | null
  envSpeedMs: number | null
  envDirection: string | null
  envComponent: string | null
  envAlignment: string | null
  shearRelation: string | null
}

export interface EnvironmentCause {
  step: number
  offsetHours: number
  shearState: string | null
  shearTrend: string | null
  sstState: string | null
  sstTrend: string | null
  moistureState: string | null
  moistureTrend: string | null
  midlevelState: string | null
  midlevelTrend: string | null
  landState: string | null
}

export interface EnvironmentDocument {
  schemaVersion: number
  status: string
  runTime: string | null
  stormId: string | null
  stormName: string | null
  steps: EnvironmentStep[]
  segments: EnvironmentSegment[]
  causes: EnvironmentCause[]
  flow?: EnvironmentFlow[]
  keySteps: EnvironmentKeyStep[]
  summary: Record<string, string | null>
  needsHumanReview: boolean
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null

const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

const integer = (value: unknown): number | null => {
  const number = finite(value)
  return number === null ? null : Math.round(number)
}

const stringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : []

const summaryRecord = (value: unknown): Record<string, string | null> => {
  if (!isRecord(value)) return {}
  const out: Record<string, string | null> = {}
  for (const [key, entry] of Object.entries(value)) {
    const string = text(entry)
    if (string) out[key] = string
  }
  return out
}

const stepOf = (value: unknown): EnvironmentStep | null => {
  if (!isRecord(value)) return null
  const step = integer(value.step)
  const offsetHours = finite(value.offsetHours ?? value.offset_hours)
  const validTime = text(value.validTime ?? value.valid_time)
  const latitude = finite(value.latitude)
  const longitude = finite(value.longitude)
  if (step === null || offsetHours === null || !validTime || latitude === null || longitude === null) {
    return null
  }
  return {
    step,
    offsetHours,
    validTime,
    latitude,
    longitude,
    headingDeg: finite(value.headingDeg ?? value.heading_deg),
    speedKmh: finite(value.speedKmh ?? value.speed_kmh),
  }
}

const segmentOf = (value: unknown): EnvironmentSegment | null => {
  if (!isRecord(value)) return null
  const fromStep = integer(value.fromStep ?? value.from_step)
  const toStep = integer(value.toStep ?? value.to_step)
  const textZh = text(value.textZh ?? value.text_zh)
  if (fromStep === null || toStep === null || !textZh || toStep < fromStep) return null
  const fromOffsetHours = finite(value.fromOffsetHours ?? value.from_offset_hours)
  const toOffsetHours = finite(value.toOffsetHours ?? value.to_offset_hours)
  return {
    fromStep,
    toStep,
    fromOffsetHours: fromOffsetHours ?? 0,
    toOffsetHours: toOffsetHours ?? fromOffsetHours ?? 0,
    heading: text(value.heading),
    trackFactors: stringList(value.trackFactors ?? value.track_factors ?? value.factors),
    intensityFactors: stringList(value.intensityFactors ?? value.intensity_factors),
    intensityEnvironment: text(value.intensityEnvironment ?? value.intensity_environment),
    confidence: text(value.confidence),
    textZh,
    textEn: text(value.textEn ?? value.text_en),
    timeZh: text(value.timeZh ?? value.time_zh),
    timeEn: text(value.timeEn ?? value.time_en),
  }
}

const causeOf = (value: unknown): EnvironmentCause | null => {
  if (!isRecord(value)) return null
  const step = integer(value.step)
  if (step === null) return null
  const offsetHours = finite(value.offsetHours ?? value.offset_hours) ?? 0
  return {
    step,
    offsetHours,
    shearState: text(value.shearState ?? value.shear_state),
    shearTrend: text(value.shearTrend ?? value.shear_trend),
    sstState: text(value.sstState ?? value.sst_state),
    sstTrend: text(value.sstTrend ?? value.sst_trend),
    moistureState: text(value.moistureState ?? value.moisture_state),
    moistureTrend: text(value.moistureTrend ?? value.moisture_trend),
    midlevelState: text(value.midlevelState ?? value.midlevel_state),
    midlevelTrend: text(value.midlevelTrend ?? value.midlevel_trend),
    landState: text(value.landState ?? value.land_state),
  }
}

const flowOf = (value: unknown): EnvironmentFlow | null => {
  if (!isRecord(value)) return null
  const step = integer(value.step)
  if (step === null) return null
  return {
    step,
    offsetHours: finite(value.offsetHours ?? value.offset_hours) ?? 0,
    upperState: text(value.upperState ?? value.upper_state),
    upperDirection: text(value.upperDirection ?? value.upper_direction),
    upperChannels: finite(value.upperChannels ?? value.upper_channels),
    upperBreadth: text(value.upperBreadth ?? value.upper_breadth),
    upperTrend: text(value.upperTrend ?? value.upper_trend),
    lowerState: text(value.lowerState ?? value.lower_state),
    lowerDirection: text(value.lowerDirection ?? value.lower_direction),
    lowerChannels: finite(value.lowerChannels ?? value.lower_channels),
    lowerBreadth: text(value.lowerBreadth ?? value.lower_breadth),
    lowerTrend: text(value.lowerTrend ?? value.lower_trend),
    channel: text(value.channel),
    channelTrend: text(value.channelTrend ?? value.channel_trend),
    envSpeedMs: finite(value.envSpeedMs ?? value.env_speed_ms),
    envDirection: text(value.envDirection ?? value.env_direction),
    envComponent: text(value.envComponent ?? value.env_component),
    envAlignment: text(value.envAlignment ?? value.env_alignment),
    shearRelation: text(value.shearRelation ?? value.shear_relation),
  }
}

const keyStepOf = (value: unknown): EnvironmentKeyStep | null => {
  if (!isRecord(value)) return null
  const step = integer(value.step)
  if (step === null) return null
  return {
    step,
    role: text(value.role) ?? 'start',
    why: text(value.why),
  }
}

export const isEnvironmentDocument = (value: unknown): value is EnvironmentDocument => {
  if (!isRecord(value)) return false
  if (typeof value.schemaVersion !== 'number' || typeof value.status !== 'string') return false
  if (!Array.isArray(value.steps)) return false
  const steps = value.steps.map(stepOf).filter((step): step is EnvironmentStep => step !== null)
  if (steps.length === 0) return false
  const segments = Array.isArray(value.segments)
    ? value.segments.map(segmentOf).filter((segment): segment is EnvironmentSegment => segment !== null)
    : []
  const causes = Array.isArray(value.causes)
    ? value.causes.map(causeOf).filter((cause): cause is EnvironmentCause => cause !== null)
    : []
  const flow = Array.isArray(value.flow)
    ? value.flow.map(flowOf).filter((entry): entry is EnvironmentFlow => entry !== null)
    : []
  const result = isRecord(value.result) ? value.result : null
  const keySteps = result && Array.isArray(result.key_steps)
    ? result.key_steps
        .map(keyStepOf)
        .filter((entry): entry is EnvironmentKeyStep => entry !== null)
    : []
  const storm = isRecord(value.storm) ? value.storm : null
  const summary = isRecord(value.summary) ? value.summary : {}
  const document = {
    schemaVersion: value.schemaVersion,
    status: value.status,
    runTime: text(value.runTime),
    stormId: storm ? text(storm.id) : null,
    stormName: storm ? text(storm.name) : null,
    steps,
    segments,
    causes,
    flow,
    keySteps,
    summary: summaryRecord(summary),
    needsHumanReview: result?.needs_human_review === true,
  }
  Object.assign(value, document)
  return true
}

/**
 * The document describes one storm, chosen by the pipeline's advisory storm id.
 * A run can carry several storms, so a document for another storm is not a tour source.
 */
export const environmentForStorm = (
  document: EnvironmentDocument | null | undefined,
  stormId: string | null | undefined,
): EnvironmentDocument | null => {
  if (!document || !stormId) return null
  if (document.stormId && document.stormId === stormId) return document
  return null
}

/** Only a validated, fully written result is suitable for the tour. */
export const tourEnvironment = (
  document: EnvironmentDocument | null | undefined,
): EnvironmentDocument | null =>
  document &&
  document.status === 'ok' &&
  !document.needsHumanReview &&
  document.segments.length > 0
    ? document
    : null
