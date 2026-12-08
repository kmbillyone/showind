import { describe, expect, it } from 'vitest'
import type { EnsembleMemberTrack, EnsemblePoint, EnsembleStorm } from './ensemble'
import {
  STRIKE_RADIUS_KM,
  strikeProbabilityField,
  type StrikeProbabilityField,
} from './trackProbability'

const stormOf = (
  members: { points: EnsemblePoint[]; number?: number }[],
  maxHour = Math.max(0, ...members.flatMap((member) => member.points.map((point) => point[0]))),
): EnsembleStorm => ({
  id: 'TEST',
  maxHour,
  members: members.map(
    (member, index): EnsembleMemberTrack => ({
      number: member.number ?? index + 1,
      type: 4,
      points: member.points,
    }),
  ),
})

/** The cell a longitude and latitude land in, and the probability there. */
const at = (field: StrikeProbabilityField, longitude: number, latitude: number) => {
  const resolution = (field.bounds.east - field.bounds.west) / field.width
  const column = Math.min(
    field.width - 1,
    Math.max(0, Math.floor((longitude - field.bounds.west) / resolution)),
  )
  const row = Math.min(
    field.height - 1,
    Math.max(0, Math.floor((field.bounds.north - latitude) / resolution)),
  )
  return { column, row, probability: field.probabilityAt(column, row) }
}

describe('strikeProbabilityField', () => {
  it('counts a member once even when it lingers over the same place', () => {
    const field = strikeProbabilityField(
      stormOf([{ points: [[0, 120, 20], [6, 120, 20], [12, 120.01, 20.01]] }]),
      1,
    )

    expect(field).not.toBeNull()
    expect(at(field!, 120, 20).probability).toBe(1)
  })

  it('divides by the whole ensemble, not by the members that track the storm', () => {
    const field = strikeProbabilityField(stormOf([{ points: [[0, 120, 20]] }]), 52)

    // 1/52 is under the two per cent the layer draws, but the raster still carries the
    // value: the palette decides what is visible, not the field.
    expect(at(field!, 120, 20).probability).toBeCloseTo(1 / 52)
  })

  it('reaches a cell only within the radius', () => {
    const field = strikeProbabilityField(stormOf([{ points: [[0, 120, 20]] }]), 1, {
      radiusKm: STRIKE_RADIUS_KM,
    })

    // Half a degree of latitude is fifty-five kilometres; two degrees is beyond the
    // hundred the radius is measured over. East-west is compressed at this latitude,
    // so half a degree is about fifty kilometres and one degree is just outside.
    expect(at(field!, 120, 20.5).probability).toBe(1)
    expect(at(field!, 120, 22).probability).toBe(0)
    expect(at(field!, 119.5, 20).probability).toBe(1)
    expect(at(field!, 119, 20).probability).toBe(0)
    expect(at(field!, 116, 20).probability).toBe(0)
  })

  it('fills the gap between six-hourly positions', () => {
    const field = strikeProbabilityField(
      stormOf([{ points: [[0, 120, 20], [6, 126, 20]] }]),
      1,
    )

    // The midpoint is a hundred and fifty kilometres from either published position:
    // only the hourly interpolation puts a circle there.
    expect(at(field!, 123, 20).probability).toBe(1)
  })

  it('gives each member one count, so two agreeing members are half of four', () => {
    const field = strikeProbabilityField(
      stormOf([
        { number: 1, points: [[0, 120, 20]] },
        { number: 2, points: [[0, 120, 20]] },
      ]),
      4,
    )

    expect(at(field!, 120, 20).probability).toBe(0.5)
  })

  it('keeps a track across the antimeridian in one continuous raster', () => {
    const field = strikeProbabilityField(
      stormOf([{ points: [[0, 179, 10], [6, -179, 10]] }]),
      1,
    )

    expect(field!.bounds.east - field!.bounds.west).toBeLessThan(30)
    expect(at(field!, 180, 10).probability).toBe(1)
    expect(field!.probabilityAtLonLat(180, 10)).toBe(1)
    // The step is two degrees east, not the three hundred and fifty-eight west that
    // interpreting the raw longitudes as a line would draw.
    expect(field!.probabilityAtLonLat(0, 10)).toBe(0)
  })

  it('answers a geographic query on the raster grid', () => {
    const field = strikeProbabilityField(stormOf([{ points: [[0, 120, 20]] }]), 1)

    expect(field!.probabilityAtLonLat(120, 20)).toBe(1)
    expect(field!.probabilityAtLonLat(150, 20)).toBe(0)
    expect(field!.probabilityAtLonLat(Number.NaN, 20)).toBe(0)
  })

  it('does not paint behind the analysed position', () => {
    // A storm moving east from 120E. The circle at the analysis reaches half a degree
    // west, which is where the map used to read as a chance of the storm reversing.
    const field = strikeProbabilityField(
      stormOf([{ points: [[0, 120, 20], [6, 121, 20]] }]),
      1,
    )

    expect(at(field!, 119.5, 20).probability).toBe(0)
    expect(at(field!, 120.2, 20).probability).toBe(1)
    // Sideways is not behind: the cut is square to the motion, not a half-disc facing
    // the reader's expectation of "north".
    expect(at(field!, 120, 20.5).probability).toBe(1)
  })

  it('cuts square to the storm’s own direction, not to north', () => {
    const field = strikeProbabilityField(
      stormOf([{ points: [[0, 120, 20], [6, 119, 20]] }]),
      1,
    )

    expect(at(field!, 120.5, 20).probability).toBe(0)
    expect(at(field!, 119.5, 20).probability).toBe(1)
  })

  it('takes its bearing a day out when the first step is only a drift', () => {
    // In-fa's ensemble mean moves nine kilometres in the first six hours and then turns
    // north. A cut square to the first step would be noise; the day-out bearing says
    // south is behind, so the wash does not sit behind the storm's eventual direction.
    const field = strikeProbabilityField(
      stormOf([
        {
          points: [
            [0, 120, 20],
            [6, 120.05, 20.0],
            [30, 120, 23],
          ],
        },
      ]),
      1,
    )

    expect(at(field!, 120, 19.5).probability).toBe(0)
    expect(at(field!, 120, 21).probability).toBe(1)
  })

  it('leaves a stationary storm uncut, having no direction to cut against', () => {
    const field = strikeProbabilityField(
      stormOf([{ points: [[0, 120, 20], [6, 120, 20]] }]),
      1,
    )

    expect(at(field!, 119.5, 20).probability).toBe(1)
  })

  it('returns null when there is nothing to draw', () => {
    expect(strikeProbabilityField(stormOf([]), 52)).toBeNull()
    expect(strikeProbabilityField(stormOf([{ points: [[0, 120, 20]] }]), 0)).toBeNull()
  })

  it('keeps the raster within its stated side', () => {
    const field = strikeProbabilityField(
      stormOf([{ points: [[0, 120, 20], [360, 160, 40]] }]),
      2,
      { maximumSide: 400 },
    )

    expect(Math.max(field!.width, field!.height)).toBeLessThanOrEqual(400)
  })
})
