/**
 * The unit temperatures are shown in.
 *
 * The model publishes temperature in kelvin, and the manifest says so. The map's scale,
 * the legend and the probe are read by people who think in Celsius, and every other
 * temperature in the app -- sea surface temperature, the advisory's prose -- is already
 * Celsius. Converting here, in the metadata the frames and the palette are both read
 * through, keeps those in step; converting in the sampler alone would leave the legend
 * saying kelvin over a Celsius field.
 *
 * This is a unit conversion, not a re-encode: the published frame bytes are unchanged and
 * only the offset they are decoded with moves by the same 273.15.
 */

const KELVIN_OFFSET = 273.15

export interface TemperatureDisplay {
  min?: number
  max?: number
  ticks?: number[]
  maskBelow?: number
}

export interface TemperatureVariable {
  units: string
  offset: number
  display?: TemperatureDisplay
}

/** The manifest fields that carry a temperature. Sea surface temperature is derived, but
 * it is the same quantity and wants the same unit symbol. */
export const isTemperatureField = (name: string): boolean =>
  name === '2t' || name === '2d' || name === 'sst' || name === 'skt' || /^t\d+$/.test(name)

/**
 * Make one temperature variable read in degrees Celsius.
 *
 * Returns whether it changed anything. A field already published in Celsius only has its
 * spelling normalised (`degC` to `°C`); a field in kelvin has its offset and its scale's
 * ticks shifted as well. Anything else -- a temperature field published in a unit this
 * does not recognise -- is left alone rather than relabelled.
 */
export const toCelsius = (name: string, variable: TemperatureVariable): boolean => {
  if (!isTemperatureField(name)) return false
  const units = variable.units.trim().toLowerCase()
  const kelvin = units === 'k' || units === 'kelvin'
  const celsius = units === '°c' || units === 'degc' || units === 'deg c' || units === 'c'
  if (!kelvin && !celsius) return false

  variable.units = '°C'
  if (!kelvin) return true

  variable.offset -= KELVIN_OFFSET
  const display = variable.display
  if (!display) return true
  if (typeof display.min === 'number') display.min -= KELVIN_OFFSET
  if (typeof display.max === 'number') display.max -= KELVIN_OFFSET
  if (Array.isArray(display.ticks)) {
    // Whole degrees: the ticks were rounded to whole kelvin by the pipeline, and the
    // legend formatter would otherwise show a decimal at values just below zero where the
    // old kelvin label had none.
    display.ticks = display.ticks.map((tick) => Math.round(tick - KELVIN_OFFSET))
  }
  // A threshold is a value like any other. A band is a width, so it does not move.
  if (typeof display.maskBelow === 'number') display.maskBelow -= KELVIN_OFFSET
  return true
}
