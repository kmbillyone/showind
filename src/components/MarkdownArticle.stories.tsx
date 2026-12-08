import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'

import article from '../content/articles/10m-wind-speed.md?raw'
import { MarkdownArticle } from './MarkdownArticle'

const richText = `# Ignored title

## Reading the wind field

The **10 m wind** is the speed a *surface* station would feel, not the speed at flight level.

- Gusts run higher than the sustained mean.
- The colour scale is anchored to HKO's warning thresholds.
- Calm water below the ramp start stays transparent.

1. Pick the wind layer.
2. Scrub the timeline.
3. Read the probe.

| Colour | Speed | Meaning |
| --- | --- | --- |
| Cyan | 41 km/h | Strong wind |
| Orange | 118 km/h | Hurricane force |
`

const meta = {
  component: MarkdownArticle,
  tags: ['ai-generated'],
  args: { markdown: richText },
} satisfies Meta<typeof MarkdownArticle>

export default meta
type Story = StoryObj<typeof meta>

export const RichText: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { level: 2, name: /reading the wind field/i }),
    ).toBeVisible()
    await expect(canvas.getByRole('cell', { name: '118 km/h' })).toBeVisible()
    await expect(canvas.getByText(/Gusts run higher/)).toBeVisible()
  },
}

export const WindArticle: Story = {
  args: { markdown: article },
}
