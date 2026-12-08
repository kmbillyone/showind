import { createRef, useRef, useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'

import type { Language } from '../lib/i18n'
import type { TropicalStorm } from '../types/weather'
import { stormsFixture } from '../../.storybook/fixtures'
import { StormPicker } from './StormPicker'

/**
 * The picker is a body portal measured from its anchor, so the story supplies the
 * button it hangs from. This is the same arrangement the panel and the corner button
 * use in the app.
 */
const PickerHarness = ({
  storms,
  selected,
  language,
  onSelect,
  onClose,
}: {
  storms: TropicalStorm[]
  selected: TropicalStorm | null
  language: Language
  onSelect: (storm: TropicalStorm) => void
  onClose: () => void
}) => {
  const anchorRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(true)
  return (
    <div style={{ padding: 24 }}>
      <button ref={anchorRef} type="button">
        {selected?.name ?? 'Choose a storm'}
      </button>
      {open ? (
        <StormPicker
          storms={storms}
          selected={selected}
          language={language}
          anchorRef={anchorRef}
          onSelect={(storm) => {
            onSelect(storm)
            setOpen(false)
          }}
          onClose={() => {
            onClose()
            setOpen(false)
          }}
        />
      ) : null}
    </div>
  )
}

const storms = stormsFixture()

const meta = {
  component: StormPicker,
  tags: ['ai-generated'],
  render: (args) => (
    <PickerHarness
      storms={args.storms}
      selected={args.selected}
      language={args.language}
      onSelect={args.onSelect}
      onClose={args.onClose}
    />
  ),
  args: {
    storms,
    selected: storms[0],
    language: 'en',
    onSelect: fn(),
    onClose: fn(),
    anchorRef: createRef<HTMLButtonElement>(),
  },
} satisfies Meta<typeof StormPicker>

export default meta
type Story = StoryObj<typeof meta>

export const Grouped: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body)
    const listbox = await body.findByRole('listbox', {
      name: /choose a tropical cyclone/i,
    })
    await expect(listbox).toBeVisible()
    await expect(body.getAllByRole('option')).toHaveLength(3)
  },
}

export const TraditionalChinese: Story = {
  args: { language: 'zh-Hant' },
}
