import type { Meta, StoryObj } from '@storybook/react-vite'

import { translate } from '../lib/i18n'
import { radarProducts, type RadarFrame } from '../lib/radar'
import { RadarLegend } from './RadarLegend'

const product = (id: string) =>
  radarProducts().find((candidate) => candidate.id === id) ?? radarProducts()[0]

const frame: RadarFrame = {
  offsetHours: 0,
  validTime: '2026-11-18T08:00:00Z',
  time: '2026-11-18T08:00:00Z',
}

const meta = {
  component: RadarLegend,
  tags: ['ai-generated'],
  args: {
    product: product('hko-radar-128'),
    frame,
    t: (key: string, params?: Record<string, string | number>) =>
      translate('en', key, params),
  },
} satisfies Meta<typeof RadarLegend>

export default meta
type Story = StoryObj<typeof meta>

export const HkoRainRate: Story = {}

export const RainViewer: Story = {
  args: { product: product('rainviewer-nwp') },
}

export const JmaGeneric: Story = {
  args: { product: product('jma-hrpn') },
}

export const BeforeFirstFrame: Story = {
  args: { frame: null },
}
