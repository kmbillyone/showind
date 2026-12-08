import { describe, expect, it } from 'vitest'

import { probeFigureForLayer } from './probeFigure'

const point = { longitude: 120, latitude: 20, offsetHours: 12 }

describe('probeFigureForLayer', () => {
  it('reports 10 m wind speed in km/h', () => {
    // 10 m/s of east wind. The particles are advected by this vector, so its magnitude
    // is the number the animation already shows -- direction is not lost, it was never
    // in a scalar to begin with.
    const figure = probeFigureForLayer({
      ...point,
      layerKey: 'wind',
      field: null,
      sampleWind: () => ({ u: 10, v: 0 }),
      sampleField: () => {
        throw new Error('wind must not sample a scalar field')
      },
    })
    expect(figure).toBeCloseTo(36, 6)
  })

  it('reports a shear layer from its own field', () => {
    // Whatever the layer is, if it has a field the figure is that field's value -- shear
    // reports shear, humidity reports humidity. A flag showing wind speed on a shear
    // layer would be answering a question nobody asked it.
    const figure = probeFigureForLayer({
      ...point,
      layerKey: 'shear200to850',
      field: 'shear200to850',
      sampleWind: () => {
        throw new Error('a field layer must not sample the wind vector')
      },
      sampleField: (name) => {
        expect(name).toBe('shear200to850')
        return 12.5
      },
    })
    expect(figure).toBe(12.5)
  })

  it('reports divergence for an outflow/inflow layer', () => {
    const figure = probeFigureForLayer({
      ...point,
      layerKey: 'div200',
      field: null,
      sampleWind: () => {
        throw new Error('the divergence layer samples its own flow')
      },
      sampleField: () => {
        throw new Error('the divergence layer has no manifest field')
      },
      sampleFlow: (longitude, latitude, hours) => {
        expect([longitude, latitude, hours]).toEqual([120, 20, 12])
        return -18.5
      },
    })
    expect(figure).toBe(-18.5)
  })

  it('reports the strike probability in per cent', () => {
    // No manifest field and no wind vector: the number comes from the ensemble tracks,
    // sampled through the same raster the layer is painted from.
    const figure = probeFigureForLayer({
      ...point,
      layerKey: 'storm-probability',
      field: null,
      sampleWind: () => {
        throw new Error('the probability layer has no wind vector')
      },
      sampleField: () => {
        throw new Error('the probability layer has no manifest field')
      },
      sampleProbability: (longitude, latitude) => {
        expect([longitude, latitude]).toEqual([120, 20])
        return 37.5
      },
    })
    expect(figure).toBe(37.5)
  })

  it('reports nothing for the probability layer without a raster', () => {
    expect(
      probeFigureForLayer({
        ...point,
        layerKey: 'storm-probability',
        field: null,
        sampleWind: () => ({ u: 5, v: 5 }),
        sampleField: () => 99,
      }),
    ).toBeNull()
  })

  it('reports nothing where the layer has no field to sample', () => {
    // Steering bands ride in their own document rather than in frames: there is no frame
    // field to sample, and a neighbour's number would be worse than silence.
    expect(
      probeFigureForLayer({
        ...point,
        layerKey: 'steer_mid',
        field: null,
        sampleWind: () => ({ u: 5, v: 5 }),
        sampleField: () => 99,
      }),
    ).toBeNull()
  })

  it('reports nothing where the frames have nothing', () => {
    expect(
      probeFigureForLayer({
        ...point,
        layerKey: 'wind',
        field: null,
        sampleWind: () => ({ u: Number.NaN, v: Number.NaN }),
        sampleField: () => Number.NaN,
      }),
    ).toBeNull()
    expect(
      probeFigureForLayer({
        ...point,
        layerKey: 'shear200to850',
        field: 'shear200to850',
        sampleWind: () => ({ u: 5, v: 5 }),
        sampleField: () => Number.NaN,
      }),
    ).toBeNull()
  })
})
