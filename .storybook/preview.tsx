import type { Preview } from '@storybook/react-vite'
import { mswLoader } from 'msw-storybook-addon/csf3'

import { LanguageProvider } from '../src/lib/LanguageProvider'
import { ThemeProvider } from '../src/lib/ThemeProvider'
import { mswHandlers } from './msw-handlers'
import '../src/styles.css'
import '../src/tailwind.css'
import '../src/components/tour/tour.css'

/**
 * The same global styles and providers as `src/main.tsx`.
 *
 * The stories render presentational panels directly, but keeping the real theme and
 * language providers means a story gets the same `data-theme`/`lang` document state
 * and translated fallbacks as the app. Light is seeded because the panel CSS reads
 * `--panel` from the root theme, and a light default keeps computed-style assertions
 * stable on a developer's dark-mode machine.
 */
const preview: Preview = {
  decorators: [
    (Story) => (
      <ThemeProvider>
        <LanguageProvider>
          <Story />
        </LanguageProvider>
      </ThemeProvider>
    ),
  ],
  loaders: [mswLoader()],
  async beforeEach({ msw }) {
    msw.use(...mswHandlers)
    localStorage.setItem('knowind.theme', 'light')
    localStorage.setItem('knowind.lang', 'en')
  },
  parameters: {
    controls: {
      matchers: {
       color: /(background|color)$/i,
       date: /Date$/i,
      },
    },

    a11y: {
      // 'todo' - show a11y violations in the test UI only
      // 'error' - fail CI on a11y violations
      // 'off' - skip a11y checks entirely
      test: 'todo'
    }
  },
};

export default preview;
