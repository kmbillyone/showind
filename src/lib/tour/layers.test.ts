import { describe, expect, it } from 'vitest'
import { resolveTourScene } from './layers'
import type { TourLayerId } from './types'

const available = new Set<TourLayerId>([
  'wind10m',
  'rain6h',
  'steering500',
  'satelliteIR',
  'track',
  'memberTracks',
  'hkDistance',
])

describe('tour layer registry', () => {
  it('resolves a field, its track and a tour-only annotation', () => {
    const scene = resolveTourScene(
      [{ id: 'wind10m' }, { id: 'track' }, { id: 'hkDistance' }],
      available,
      ['tp6h', 'gh500'],
      false,
      'en',
    )
    expect(scene.primaryField).toBe('wind')
    expect(scene.showTrack).toBe(true)
    expect(scene.showHkDistance).toBe(true)
    expect(scene.chips.map((chip) => chip.id)).toEqual(['wind10m', 'track', 'hkDistance'])
  })

  it('falls back to the next available field and marks the missing one', () => {
    const scene = resolveTourScene(
      [{ id: 'rain6h' }, { id: 'wind10m' }, { id: 'track' }],
      available,
      [],
      false,
      'en',
    )
    expect(scene.primaryField).toBe('wind')
    expect(scene.chips.find((chip) => chip.id === 'rain6h')?.disabled).toBe(true)
  })

  it('lets a manual chip become the primary field', () => {
    const scene = resolveTourScene(
      [{ id: 'wind10m' }, { id: 'rain6h' }],
      available,
      ['tp6h'],
      false,
      'en',
      { showExtra: ['rain6h'] },
    )
    expect(scene.primaryField).toBe('tp6h')
    expect(scene.chips.find((chip) => chip.id === 'rain6h')?.active).toBe(true)
  })

  it('allows the track to be hidden for the current slide only', () => {
    const scene = resolveTourScene(
      [{ id: 'wind10m' }, { id: 'track' }],
      available,
      [],
      false,
      'en',
      { hide: ['track'] },
    )
    expect(scene.showTrack).toBe(false)
    expect(scene.chips.find((chip) => chip.id === 'track')?.active).toBe(false)
  })

  it('uses satellite when it is the first primary and falls back to wind when it is absent', () => {
    const withSatellite = resolveTourScene(
      [{ id: 'satelliteIR' }, { id: 'wind10m' }, { id: 'track' }],
      available,
      [],
      false,
      'en',
    )
    expect(withSatellite.primaryField).toBeNull()
    expect(withSatellite.satelliteProductId).toBe('himawari-ir')
    expect(withSatellite.chips.find((chip) => chip.id === 'satelliteIR')?.active).toBe(true)

    const withoutSatellite = resolveTourScene(
      [{ id: 'satelliteIR' }, { id: 'wind10m' }, { id: 'track' }],
      new Set<TourLayerId>(['wind10m', 'track']),
      [],
      false,
      'en',
    )
    expect(withoutSatellite.primaryField).toBe('wind')
    expect(withoutSatellite.satelliteProductId).toBeNull()
  })

  it('only offers the probability layer when the ensemble exists', () => {
    const scene = resolveTourScene(
      [{ id: 'probability' }, { id: 'wind10m' }],
      available,
      [],
      true,
      'zh-Hant',
    )
    expect(scene.primaryField).toBe('storm-probability')
    expect(scene.showMemberTracks).toBe(false)
  })
})
