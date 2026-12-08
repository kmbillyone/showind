import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts on purpose: the build config should not know about tests,
// and these are pure logic tests that need neither the React plugin nor a browser. A
// particle trail can be checked in plain Node because it is arithmetic.
import path from 'node:path'
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin'
import { playwright } from '@vitest/browser-playwright'

const dirname = import.meta.dirname

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          environment: 'node',
          include: ['src/**/*.test.ts', 'workers/**/*.test.ts'],
        },
      },
      {
        extends: true,
        plugins: [
          // Run the stories defined in the Storybook config as browser tests.
          storybookTest({
            configDir: path.join(dirname, '.storybook'),
          }),
        ],
        test: {
          name: 'storybook',
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({}),
            instances: [
              {
                browser: 'chromium',
              },
            ],
          },
        },
      },
    ],
  },
})
