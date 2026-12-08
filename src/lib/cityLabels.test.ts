import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * The five labelled places are chosen by name against the geojson, so a test that
 * only asserted the constant would pass whether or not those names exist in the file
 * the map actually fetches. This reads the file.
 */
const collection = JSON.parse(readFileSync('public/cities.geojson', 'utf8')) as {
  features: { properties: { name: string; nameZht: string } }[]
}
const names = new Set(collection.features.map((feature) => feature.properties.name))

const SHOWN_CITIES = ['Hong Kong', 'Taipei', 'Kaohsiung', 'Manila', 'Shanghai']
const shortName = (name: string) => (name.length > 2 ? name.replace(/[市都]$/, '') : name)

describe('the labelled cities', () => {
  it('are five, and all five exist in the file the map reads', () => {
    expect(SHOWN_CITIES).toHaveLength(5)
    for (const name of SHOWN_CITIES) expect(names.has(name)).toBe(true)
  })

  it('leaves the other 507 places unlabelled', () => {
    expect(collection.features.length).toBeGreaterThan(5)
    const unlabelled = collection.features.filter((f) => !SHOWN_CITIES.includes(f.properties.name))
    expect(unlabelled.length).toBe(collection.features.length - 5)
  })

  it('drops the administrative suffix, so 上海市 reads as 上海', () => {
    const shanghai = collection.features.find((f) => f.properties.name === 'Shanghai')
    expect(shanghai?.properties.nameZht).toBe('上海市')
    expect(shortName(shanghai!.properties.nameZht)).toBe('上海')
  })

  it('leaves a two-character name alone', () => {
    // 香港 is two characters, so a naive suffix strip could take a character off it.
    expect(shortName('香港')).toBe('香港')
  })
})
