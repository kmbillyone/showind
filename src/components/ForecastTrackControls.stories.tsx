import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'

import { modelTracksForStorm } from '../lib/guidance'
import { translate } from '../lib/i18n'
import {
  modelSourceFixture,
  modelTrackFixture,
  stormFixture,
} from '../../.storybook/fixtures'
import { ForecastTrackControls } from './ForecastTrackControls'

const sources = [
  modelSourceFixture({ id: 'aifs', label: 'AIFS', kind: 'aifs' }),
  modelSourceFixture({ id: 'aigfs', label: 'AIGFS' }),
  modelSourceFixture({
    id: 'gfs',
    label: 'GFS',
    track: modelTrackFixture({
      points: [
        {
          offsetHours: 0,
          validTime: '2026-11-18T00:00:00Z',
          longitude: 128.4,
          latitude: 15.2,
          gale: {
            thresholdKt: 34,
            averaging: '10min',
            nativeAveraging: '1min',
            method: 'atcf_1min_to_10min_0.95',
            quadrantsNm: { NE: 120, SE: 100, SW: 80, NW: 110 },
          },
        },
        {
          offsetHours: 24,
          validTime: '2026-11-19T00:00:00Z',
          longitude: 131.8,
          latitude: 17.3,
          gale: {
            thresholdKt: 34,
            averaging: '10min',
            nativeAveraging: '1min',
            method: 'atcf_1min_to_10min_0.95',
            quadrantsNm: { NE: 150, SE: 130, SW: 110, NW: 140 },
          },
        },
      ],
    }),
  }),
  modelSourceFixture({ id: 'hko', label: 'HKO', kind: 'authority' }),
]

const meta = {
  component: ForecastTrackControls,
  tags: ['ai-generated'],
  args: {
    sources,
    storm: stormFixture(),
    activeIds: new Set(['aifs', 'gfs', 'hko']),
    onToggle: fn(),
    spreadAvailable: true,
    showSpread: true,
    onToggleSpread: fn(),
    t: (key: string) => translate('en', key),
  },
} satisfies Meta<typeof ForecastTrackControls>

export default meta
type Story = StoryObj<typeof meta>

export const Panel: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByLabelText('GFS'))
    await expect(args.onToggle).toHaveBeenCalledWith('gfs')
  },
}

export const Settings: Story = {
  args: { variant: 'settings' },
}

export const WithGaleArea: Story = {
  args: {
    galeSourceId: 'gfs',
    onGaleSourceChange: fn(),
  },
  play: async ({ args, canvas, userEvent }) => {
    const select = canvas.getByLabelText('Gale area')
    await expect(select).toHaveValue('gfs')
    await expect(
      canvas.queryByRole('option', { name: 'AIFS' }),
    ).not.toBeInTheDocument()
    await userEvent.selectOptions(select, '')
    await expect(args.onGaleSourceChange).toHaveBeenCalledWith(null)
  },
}

export const NoGaleRadii: Story = {
  args: {
    sources: [
      modelSourceFixture({ id: 'aifs', label: 'AIFS', kind: 'aifs' }),
      modelSourceFixture({ id: 'hko', label: 'HKO', kind: 'authority' }),
    ],
    onGaleSourceChange: fn(),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText('Gale area')).toBeInTheDocument()
    await expect(
      canvas.getByText('No gale radii for this storm'),
    ).toBeInTheDocument()
  },
}

export const PromotedModelGale: Story = {
  args: {
    // GFS is the selected field model, so its comparison line is replaced by the
    // primary track and is absent here. Its guidance document still owns the radii.
    sources: [sources[0], sources[3]],
    galeTracks: modelTracksForStorm(sources, stormFixture()),
    galeSourceId: 'gfs',
    onGaleSourceChange: fn(),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText('Gale area')).toHaveValue('gfs')
    await expect(
      canvas.getByRole('option', { name: 'GFS' }),
    ).toBeInTheDocument()
  },
}

export const SpreadOff: Story = {
  args: { showSpread: false },
}

export const NoStorm: Story = {
  args: { storm: null },
}
