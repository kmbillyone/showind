import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'

import { TyphoonGlyph } from './TyphoonGlyph'

const meta = {
  component: TyphoonGlyph,
  tags: ['ai-generated'],
} satisfies Meta<typeof TyphoonGlyph>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const glyph = canvasElement.querySelector('svg')
    await expect(glyph).not.toBeNull()
    await expect(glyph?.getAttribute('width')).toBe('14')
  },
}

export const Large: Story = { args: { size: 32 } }

export const InkColored: Story = {
  args: { size: 24, className: 'story-typhoon-glyph' },
}
