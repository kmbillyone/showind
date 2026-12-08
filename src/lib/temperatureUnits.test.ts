import { describe, expect, it } from 'vitest'
import { isTemperatureField, toCelsius } from './temperatureUnits'

describe('temperature units', () => {
  it('turns a kelvin field into celsius without touching its scale', () => {
    const variable = {
      units: 'K',
      offset: 250,
      display: { min: 227, max: 311, ticks: [227, 269, 311] },
    }

    expect(toCelsius('2t', variable)).toBe(true)
    expect(variable.units).toBe('°C')
    // Same encoded bytes, decoded 273.15 lower.
    expect(variable.offset).toBeCloseTo(-23.15)
    expect(variable.display.min).toBeCloseTo(-46.15)
    expect(variable.display.max).toBeCloseTo(37.85)
    expect(variable.display.ticks).toEqual([-46, -4, 38])
  })

  it('moves a mask threshold with the values it masks, but not a band', () => {
    const variable = {
      units: 'K',
      offset: 250,
      display: { min: 250, max: 300, ticks: [250, 300], maskBelow: 280 },
    }

    toCelsius('t850', variable)

    expect(variable.display.maskBelow).toBeCloseTo(6.85)
  })

  it('normalises an already-celsius field without changing its numbers', () => {
    const variable = {
      units: 'degC',
      offset: 0,
      display: { min: 0, max: 32, ticks: [0, 8, 16, 24, 32] },
    }

    expect(toCelsius('sst', variable)).toBe(true)
    expect(variable.units).toBe('°C')
    expect(variable.offset).toBe(0)
    expect(variable.display).toEqual({ min: 0, max: 32, ticks: [0, 8, 16, 24, 32] })
  })

  it('leaves every non-temperature field alone', () => {
    const variable = { units: 'K', offset: 0 }

    expect(toCelsius('gh500', variable)).toBe(false)
    expect(toCelsius('q850', variable)).toBe(false)
    expect(variable.units).toBe('K')
  })

  it('does not relabel a temperature published in an unknown unit', () => {
    const variable = { units: 'm s-1', offset: 0 }

    expect(toCelsius('t850', variable)).toBe(false)
    expect(variable.units).toBe('m s-1')
  })

  it('recognises the temperature fields and nothing else', () => {
    for (const name of ['2t', '2d', 'sst', 'skt', 't925', 't850', 't700', 't500', 't300', 't250']) {
      expect(isTemperatureField(name), name).toBe(true)
    }
    for (const name of ['tcc', 'tp', 'q850', 'gh500', 'w850', 'shear200to850']) {
      expect(isTemperatureField(name), name).toBe(false)
    }
  })
})
