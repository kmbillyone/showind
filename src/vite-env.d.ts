/// <reference types="vite/client" />

/**
 * The commit this bundle was built from, replaced by `define` in `vite.config.ts`.
 *
 * Both are empty strings in a local build, which is not a missing value but the point:
 * there is no deployed commit to name, and the app treats empty as "not deployed".
 */
declare const __COMMIT__: string
declare const __COMMIT_DATE__: string