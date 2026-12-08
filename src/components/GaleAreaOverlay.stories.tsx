import type { Meta, StoryObj } from '@storybook/react-vite'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { expect } from 'storybook/test'

import { modelTracksForStorm } from '../lib/guidance'
import {
  modelSourceFixture,
  modelTrackFixture,
  stormFixture,
} from '../../.storybook/fixtures'
import { GaleAreaOverlay } from './GaleAreaOverlay'

const map = {
  getCanvas: () => ({ clientWidth: 900, clientHeight: 600 }),
  project: ([longitude, latitude]: [number, number]) => ({
    x: (longitude - 120) * 20,
    y: (30 - latitude) * 20,
  }),
  on: () => {},
  off: () => {},
} as unknown as MapLibreMap

const gale = (NE: number, SE: number, SW: number, NW: number) => ({
  thresholdKt: 34 as const,
  averaging: '10min' as const,
  nativeAveraging: '1min' as const,
  method: 'atcf_1min_to_10min_0.95',
  quadrantsNm: { NE, SE, SW, NW },
})

const track = modelTrackFixture({
  points: [
    {
      offsetHours: 0,
      validTime: '2026-11-18T00:00:00Z',
      longitude: 128.4,
      latitude: 15.2,
      gale: gale(120, 100, 80, 110),
    },
    {
      offsetHours: 24,
      validTime: '2026-11-19T00:00:00Z',
      longitude: 131.8,
      latitude: 17.3,
      gale: gale(160, 140, 120, 150),
    },
  ],
  galeEnvelope: {
    type: 'Polygon',
    coordinates: [
      [
        [126, 13],
        [134, 13],
        [137, 20],
        [130, 22],
        [126, 13],
      ],
    ],
  },
})

const source =
  modelTracksForStorm(
    [modelSourceFixture({ id: 'gfs', label: 'GFS', track })],
    stormFixture(),
  )[0] ?? null

const meta = {
  component: GaleAreaOverlay,
  tags: ['ai-generated'],
  args: {
    map,
    source,
    offsetHours: 12,
  },
} satisfies Meta<typeof GaleAreaOverlay>

export default meta
type Story = StoryObj<typeof meta>

export const SolidRingAndEnvelope: Story = {
  play: async ({ canvas }) => {
    const overlay = canvas.getByTestId('gale-area-overlay')
    await expect(overlay).toHaveAttribute('data-gale-source', 'gfs')
    await expect(overlay).toHaveAttribute('data-gale-lead', '12')
    await expect(overlay).toHaveAttribute('data-gale-envelope', '1')
    const paths = overlay.querySelectorAll('path')
    await expect(paths.length).toBe(2)
    await expect(paths[0].getAttribute('d')).toContain('M')
    await expect(paths[0].getAttribute('stroke-dasharray')).toBe('8 5')
    await expect(paths[1].getAttribute('d')).toContain('M')
  },
}

export const WithoutEnvelope: Story = {
  args: {
    source: source
      ? {
          ...source,
          track: { ...source.track, galeEnvelope: null },
        }
      : null,
  },
  play: async ({ canvas }) => {
    const overlay = canvas.getByTestId('gale-area-overlay')
    await expect(overlay).toHaveAttribute('data-gale-envelope', '0')
    await expect(overlay.querySelectorAll('path').length).toBe(1)
  },
}

export const OutsidePublishedLeads: Story = {
  args: { offsetHours: 36 },
  play: async ({ canvas }) => {
    await expect(canvas.queryByTestId('gale-area-overlay')).toBeNull()
  },
}
