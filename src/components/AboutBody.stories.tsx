import type { Meta, StoryObj } from '@storybook/react-vite'

import { AboutBody } from './AboutBody'

const meta = {
  component: AboutBody,
  tags: ['ai-generated'],
  args: { language: 'en' },
} satisfies Meta<typeof AboutBody>

export default meta
type Story = StoryObj<typeof meta>

export const English: Story = {}

export const TraditionalChinese: Story = {
  args: { language: 'zh-Hant' },
}
