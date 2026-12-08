import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, waitFor, within } from 'storybook/test'

import { translate } from '../lib/i18n'
import { fieldPalettes } from '../lib/windHeatmap'
import { LayerPicker } from './LayerPicker'

const palettes = fieldPalettes()
const wind = palettes.find((candidate) => candidate.key === 'wind') ?? palettes[0]

const meta = {
  component: LayerPicker,
  tags: ['ai-generated'],
  args: {
    value: 'wind',
    name: translate('en', wind.labelKey),
    palettes,
    loading: false,
    onSelect: fn(),
    language: 'en',
    t: (key: string) => translate('en', key),
  },
} satisfies Meta<typeof LayerPicker>

export default meta
type Story = StoryObj<typeof meta>

export const Closed: Story = {}

export const Loading: Story = {
  args: { loading: true },
}

export const UnavailableLayer: Story = {
  args: { unavailable: new Map([['tp', 'Not published by this model']]) },
}

export const Open: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /10 m wind/i }))
    const body = within(canvasElement.ownerDocument.body)
    const menu = await body.findByRole('dialog', { name: 'Layers' })
    // The menu fades in over 140ms, so its first painted frame is at opacity 0.
    await waitFor(() => expect(menu).toBeVisible())
  },
}
