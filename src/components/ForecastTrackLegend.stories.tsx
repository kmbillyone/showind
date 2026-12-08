import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'

import { translate } from '../lib/i18n'
import { modelTracksForStorm } from '../lib/guidance'
import {
  modelSourceFixture,
  stormFixture,
} from '../../.storybook/fixtures'
import { ForecastTrackLegend } from './ForecastTrackLegend'

const sources = [
  modelSourceFixture({ id: 'aifs', label: 'AIFS', kind: 'aifs' }),
  modelSourceFixture({ id: 'ifs-hres', label: 'IFS HRES' }),
  modelSourceFixture({ id: 'gfs', label: 'GFS' }),
  modelSourceFixture({ id: 'hko', label: 'HKO', kind: 'authority' }),
]
const tracks = modelTracksForStorm(sources, stormFixture())

const meta = {
  component: ForecastTrackLegend,
  tags: ['ai-generated'],
  args: {
    tracks,
    t: (key: string) => translate('en', key),
  },
} satisfies Meta<typeof ForecastTrackLegend>

export default meta
type Story = StoryObj<typeof meta>

export const Sources: Story = {}

export const WithSpread: Story = {
  args: { showSpread: true },
}

export const Empty: Story = {
  args: { tracks: [] },
}

/**
 * The one computed-style check for the whole story set.
 *
 * `.glass-card` sets `background: var(--panel)`, and the light theme defines that as
 * `rgba(255, 255, 255, 0.88)`. If the shared preview ever stops importing `styles.css`
 * (or the theme provider stops applying), this stays transparent and fails here rather
 * than letting every other story pass unstyled.
 */
export const CssCheck: Story = {
  play: async ({ canvas }) => {
    const legend = canvas.getByLabelText('Track sources')
    await expect(getComputedStyle(legend).backgroundColor).toBe(
      'rgba(255, 255, 255, 0.88)',
    )
  },
}
