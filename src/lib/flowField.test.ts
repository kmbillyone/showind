import { describe, expect, it } from 'vitest'

import {
  blendFlowGrids,
  decodeFlowFields,
  flowGridToFloat,
  flowOffsetForTimeline,
  flowTimePair,
  sampleFlowDivergence,
  sampleFlowDivergenceBetween,
  type FlowDocument,
} from './flowField'

const SCALE = 0.75

const quantise = (values: number[]): Int8Array => {
  const out = new Int8Array(values.length)
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]
    out[index] = Number.isFinite(value)
      ? Math.max(-127, Math.min(127, Math.round(value / SCALE)))
      : -128
  }
  return out
}

const filter = (values: Int8Array, width: number, height: number): Uint8Array => {
  const out = new Uint8Array(values.length)
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const index = row * width + column
      let predictor = 0
      if (row > 0 && column > 0) {
        predictor = values[index - 1] + values[index - width] - values[index - width - 1]
      } else if (column > 0) {
        predictor = values[index - 1]
      } else if (row > 0) {
        predictor = values[index - width]
      }
      out[index] = (values[index] - predictor) & 0xff
    }
  }
  return out
}

const encode = (
  u: number[],
  v: number[],
  width: number,
  height: number,
): ArrayBuffer => {
  const filteredU = filter(quantise(u), width, height)
  const filteredV = filter(quantise(v), width, height)
  const buffer = new ArrayBuffer(16 + filteredU.length + filteredV.length)
  const view = new DataView(buffer)
  const magic = 'WFL1'
  for (let index = 0; index < 4; index += 1) view.setUint8(index, magic.charCodeAt(index))
  view.setUint8(4, 1)
  view.setUint8(5, 1)
  view.setUint8(6, 2)
  view.setUint16(8, width, true)
  view.setUint16(10, height, true)
  view.setFloat32(12, SCALE, true)
  new Uint8Array(buffer, 16, filteredU.length).set(filteredU)
  new Uint8Array(buffer, 16 + filteredU.length, filteredV.length).set(filteredV)
  return buffer
}

const documentFor = (width: number, height: number): FlowDocument => ({
  // Ten degrees keeps the synthetic grid small while giving the divergence
  // tests rows that are not masked as polar.
  grid: { width, height, resolutionDegrees: 10 },
  scale: SCALE,
  fieldEncoding: {
    type: 'int8',
    bytesPerValue: 1,
    filter: 'gradient8',
    order: ['u', 'v'],
    gapValue: -128,
  },
  levels: [200],
})

describe('the outflow/inflow wire format', () => {
  it('round-trips the quantised field', () => {
    const width = 4
    const height = 3
    const u = Array.from({ length: width * height }, (_, index) => index - 6)
    const v = Array.from({ length: width * height }, (_, index) => -index + 3)
    const grid = decodeFlowFields(encode(u, v, width, height), documentFor(width, height))
    expect(grid).not.toBeNull()
    expect(grid?.width).toBe(4)
    expect(grid?.height).toBe(3)
    expect(Array.from(grid!.u)).toEqual(Array.from(quantise(u)))
    expect(Array.from(grid!.v)).toEqual(Array.from(quantise(v)))
  })

  it('keeps missing values missing', () => {
    const width = 3
    const height = 2
    const u = [Number.NaN, 1, 2, 3, 4, Number.NaN]
    const grid = decodeFlowFields(encode(u, u, width, height), documentFor(width, height))
    expect(grid?.u[0]).toBe(-128)
    expect(grid?.u[5]).toBe(-128)
  })

  it('rejects a file whose header does not match the document', () => {
    const buffer = encode([0, 0, 0, 0], [0, 0, 0, 0], 2, 2)
    expect(decodeFlowFields(buffer, documentFor(2, 3))).toBeNull()
  })

  it('rejects a payload shorter than two components', () => {
    const buffer = encode([0, 0, 0, 0], [0, 0, 0, 0], 2, 2)
    expect(decodeFlowFields(buffer.slice(0, buffer.byteLength - 1), documentFor(2, 2))).toBeNull()
  })
})

describe('divergence from the flow grid', () => {
  it('is positive where the zonal wind increases eastward', () => {
    const width = 8
    const height = 4
    const u = Array.from({ length: width * height }, (_, index) => (index % width) * 2)
    const v = new Array(width * height).fill(0)
    const grid = decodeFlowFields(encode(u, v, width, height), documentFor(width, height))
    expect(grid).not.toBeNull()
    expect(sampleFlowDivergence(grid!, 0, 45)).toBeGreaterThan(0)
  })

  it('is negative where the zonal wind decreases eastward', () => {
    const width = 8
    const height = 4
    const u = Array.from({ length: width * height }, (_, index) => -(index % width) * 2)
    const v = new Array(width * height).fill(0)
    const grid = decodeFlowFields(encode(u, v, width, height), documentFor(width, height))
    expect(sampleFlowDivergence(grid!, 0, 45)).toBeLessThan(0)
  })

  it('is near zero for a uniform wind', () => {
    const width = 8
    const height = 4
    const u = new Array(width * height).fill(12)
    const v = new Array(width * height).fill(0)
    const grid = decodeFlowFields(encode(u, v, width, height), documentFor(width, height))
    expect(Math.abs(sampleFlowDivergence(grid!, 0, 45))).toBeLessThan(1e-3)
  })

  it('samples below a cell without a fixed divergence grid', () => {
    const width = 8
    const height = 4
    const u = Array.from({ length: width * height }, (_, index) => (index % width) * 2)
    const v = new Array(width * height).fill(0)
    const grid = decodeFlowFields(encode(u, v, width, height), documentFor(width, height))
    const value = sampleFlowDivergence(grid!, -140.02, 45.01)
    expect(Number.isFinite(value)).toBe(true)
    // The analytic sampler is continuous across the source cell boundary; a
    // fixed half- or quarter-degree raster would step here.
    expect(Math.abs(value - sampleFlowDivergence(grid!, -140, 45))).toBeLessThan(1)
  })
})

describe('interpolating between published flow steps', () => {
  const gridOf = (u: number[], v: number[]) => {
    const width = 4
    const height = 3
    return decodeFlowFields(encode(u, v, width, height), documentFor(width, height))!
  }

  it('brackets an offset between the published steps', () => {
    const steps = [0, 6, 12]
    expect(flowTimePair(steps, 3)).toEqual({ lower: 0, upper: 6, alpha: 0.5 })
    expect(flowTimePair(steps, 6)).toEqual({ lower: 6, upper: 6, alpha: 0 })
    expect(flowTimePair(steps, -2)).toEqual({ lower: 0, upper: 0, alpha: 0 })
    expect(flowTimePair(steps, 99)).toEqual({ lower: 12, upper: 12, alpha: 0 })
    expect(flowTimePair([], 3)).toBeNull()
  })

  it('advances the flow clock on the timeline step', () => {
    expect(flowOffsetForTimeline(3.1)).toBe(3.1)
    expect(flowOffsetForTimeline(3.2)).toBe(3.2)
    expect(flowOffsetForTimeline(-1)).toBe(0)
  })

  it('blends the wind in metres per second, not in quantised counts', () => {
    const lower = gridOf(new Array(12).fill(2), new Array(12).fill(4))
    const upper = gridOf(new Array(12).fill(10), new Array(12).fill(-2))
    const mid = blendFlowGrids(lower, upper, 0.5)
    expect(mid).not.toBeNull()
    expect(mid!.u[0]).toBeCloseTo(6, 6)
    expect(mid!.v[0]).toBeCloseTo(0.75, 6)
    expect(mid!.scale).toBe(1)
  })

  it('takes the other frame across a cell missing from one step', () => {
    const lower = gridOf(
      [Number.NaN, ...new Array(11).fill(2)],
      new Array(12).fill(0),
    )
    const upper = gridOf(new Array(12).fill(10), new Array(12).fill(0))
    const mid = blendFlowGrids(lower, upper, 0.5)!
    expect(mid.u[0]).toBeCloseTo(9.75, 6)
  })

  it('returns the endpoint itself at either end of the blend', () => {
    const lower = gridOf(new Array(12).fill(2), new Array(12).fill(0))
    const upper = gridOf(new Array(12).fill(10), new Array(12).fill(0))
    expect(blendFlowGrids(lower, upper, 0)).toBe(lower)
    expect(blendFlowGrids(lower, upper, 1)).toBe(upper)
  })

  it('hands the blended field to the tracer without a second quantisation', () => {
    const lower = gridOf(new Array(12).fill(2), new Array(12).fill(0))
    const upper = gridOf(new Array(12).fill(10), new Array(12).fill(0))
    const mid = blendFlowGrids(lower, upper, 0.5)!
    const field = flowGridToFloat(mid)
    expect(field.u[0]).toBeCloseTo(6, 6)
    // The fast path passes the arrays through, so the lines trace exactly the numbers
    // the blend produced rather than a re-quantised copy.
    expect(field.u).toBe(mid.u)
  })

  it('blends divergence linearly, because divergence is linear in u and v', () => {
    const width = 8
    const height = 4
    const lower = decodeFlowFields(
      encode(
        Array.from({ length: width * height }, (_, index) => (index % width) * 2),
        new Array(width * height).fill(0),
        width,
        height,
      ),
      documentFor(width, height),
    )!
    const upper = decodeFlowFields(
      encode(
        new Array(width * height).fill(0),
        new Array(width * height).fill(0),
        width,
        height,
      ),
      documentFor(width, height),
    )!
    const lowerValue = sampleFlowDivergence(lower, 0, 45)
    const upperValue = sampleFlowDivergence(upper, 0, 45)
    expect(
      sampleFlowDivergenceBetween(lower, upper, 0.5, 0, 45),
    ).toBeCloseTo((lowerValue + upperValue) / 2, 6)
  })
})
