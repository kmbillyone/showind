import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'

import { DataUpdatesBody } from './DataUpdatesBody'

const meta = {
  component: DataUpdatesBody,
  tags: ['ai-generated'],
  args: {
    forecast: null,
    storms: [],
    language: 'en',
  },
} satisfies Meta<typeof DataUpdatesBody>

export default meta
type Story = StoryObj<typeof meta>

export const Empty: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { name: 'Data updates' }),
    ).toBeVisible()
    await expect(
      canvas.getByText('No update times are available for this run.'),
    ).toBeVisible()
  },
}

export const Replay: Story = {
  args: { replay: true },
}
