import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn } from 'storybook/test'

import { translate } from '../lib/i18n'
import { radarProducts } from '../lib/radar'
import { RadarSettingsControls } from './RadarSettings'

const product = (id: string) =>
  radarProducts().find((candidate) => candidate.id === id) ?? radarProducts()[0]

const meta = {
  component: RadarSettingsControls,
  tags: ['ai-generated'],
  args: {
    product: product('hko-radar-128'),
    spanHours: 1,
    stepMinutes: 6,
    opacity: 0.7,
    onChangeSpan: fn(),
    onChangeStep: fn(),
    onChangeOpacity: fn(),
    onRefresh: fn(),
    t: (key: string, params?: Record<string, string | number>) =>
      translate('en', key, params),
  },
} satisfies Meta<typeof RadarSettingsControls>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.selectOptions(canvas.getByLabelText('Playback range'), '2')
    await expect(args.onChangeSpan).toHaveBeenCalledWith(2)
  },
}

export const BestMode: Story = {
  args: { bestMode: true },
}

export const NoCoverage: Story = {
  args: { hasCoverage: false },
}
