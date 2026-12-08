/**
 * What the debug drawer adjusts about the steering flow.
 *
 * These are the numbers a reader cannot get at from the layer list and that nobody should have to
 * rebuild the app to change: how dense the streamlines are, how long they have to be to be worth
 * drawing, how the travelling dashes look, and whether the continuous hairline goes under them.
 *
 * They exist because the layer is being judged by eye against a layer it replaces, and a density
 * that reads well at one zoom is wrong at the next. The defaults here are the ones that shipped;
 * every one of them is a multiple or an offset from a value the layer already has, rather than a
 * second copy of it, so the shipped picture does not move when a control is touched.
 */

export interface FlowTuning {
  /** Multiplier on the seed spacing the zoom's rung asks for. Below 1 is denser. */
  spacingScale: number
  /** Lines shorter than this, in kilometres, are not drawn at all. */
  minLengthKm: number
  /** Seeds are not placed in wind slower than this, in metres per second. */
  calmFloorMs: number
  /** One dash-and-gap period, in screen pixels, for every speed band. */
  dashPeriodPx: number
  /** How much of each period is dash rather than gap, from 0 to 1. */
  dashDuty: number
  /** Draw the continuous hairline underneath the dashes. Off for streamlines, on for contours. */
  hairline: boolean
  /**
   * How many radius-of-maximum-wind the hole around the selected cyclone should be.
   *
   * It used to be a flat 800 km, which was carried over from the contour layer, where it cut a
   * hole in lines that were otherwise already drawn. For streamlines it does not cut anything: it
   * refuses to *start* a line, so 800 km is a disc with nothing in it. On the Ragasa run that took
   * 43 lines down to 7 inside the disc -- 84% of them -- and the disc is wider than the region a
   * reader is looking at.
   *
   * A multiple of the storm's own radius of maximum wind is the quantity that actually means
   * something. Ragasa's is 118 km, so 3x is about 350: still well outside the core, and not a
   * hole in the picture.
   */
  vortexAvoidScale: number
}

export const DEFAULT_FLOW_TUNING: FlowTuning = {
  spacingScale: 1,
  // The slider used to top out at 600 km against a population that sat inside 614-662, so it moved
  // the line count by 7% and read as a control that did nothing. Line length now encodes speed, so
  // the population spans roughly 120-660 km and this range does something.
  minLengthKm: 140,
  calmFloorMs: 1,
  dashPeriodPx: 10,
  dashDuty: 0.5,
  hairline: true,
  vortexAvoidScale: 3,
}

/** Clamped, because these arrive from a slider and a slider can be dragged to nonsense. */
export const sanitiseFlowTuning = (tuning: Partial<FlowTuning>): FlowTuning => {
  const clamp = (value: number, low: number, high: number, fallback: number): number =>
    Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback
  return {
    spacingScale: clamp(tuning.spacingScale ?? NaN, 0.35, 2.5, DEFAULT_FLOW_TUNING.spacingScale),
    minLengthKm: clamp(tuning.minLengthKm ?? NaN, 0, 650, DEFAULT_FLOW_TUNING.minLengthKm),
    calmFloorMs: clamp(tuning.calmFloorMs ?? NaN, 0, 12, DEFAULT_FLOW_TUNING.calmFloorMs),
    dashPeriodPx: clamp(tuning.dashPeriodPx ?? NaN, 4, 220, DEFAULT_FLOW_TUNING.dashPeriodPx),
    dashDuty: clamp(tuning.dashDuty ?? NaN, 0.05, 0.95, DEFAULT_FLOW_TUNING.dashDuty),
    hairline: tuning.hairline ?? DEFAULT_FLOW_TUNING.hairline,
    vortexAvoidScale: clamp(
      tuning.vortexAvoidScale ?? NaN, 0, 8, DEFAULT_FLOW_TUNING.vortexAvoidScale,
    ),
  }
}