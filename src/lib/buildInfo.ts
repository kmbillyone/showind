import type { Language } from './i18n'
import { DISPLAY_TIME_ZONE } from './timeline'

/**
 * Which commit the running bundle was built from.
 *
 * The deployed site is a Cloudflare Pages deployment, one commit behind or ahead of the
 * branch as often as not, and it says nothing about itself: no commit in the document, no
 * version in a header, and the bundle's filename is a content hash that changes every build
 * and cannot be inverted to a commit without rebuilding every candidate. So the one thing
 * worth knowing about a deployed site -- whether it is current -- had no way to be read off
 * it. This is that way.
 *
 * Read from `define` rather than `import.meta.env` on purpose. Cloudflare's prefix would
 * work too, but it hands the bundle `CF_PAGES_URL` and `CF_PAGES_BRANCH` too, and only one
 * of these is worth showing.
 *
 * The date is the commit's, not the build's. Cloudflare injects no build timestamp, and
 * substituting the build machine's clock would be worse than useless: redeploying an
 * unchanged commit would carry a newer date and read as an update. A commit's own date is
 * the same for every build of it, which is what "has this changed?" needs.
 */

export interface BuildInfo {
  /** The full commit SHA, or '' when there is none to name. */
  commit: string
  /** The commit's ISO date, or '' when unknown. */
  date: string
  /** Seven characters of the SHA: enough to `git log --oneline`, short enough to read. */
  shortCommit: string
  /** False when there is no commit, which is every local build. */
  deployed: boolean
}

// `typeof` first on purpose. `define` substitutes the identifier itself, so in a build this
// is `typeof ""` and takes the branch; under vitest, which loads a different config and
// never applies `define`, the identifiers do not exist and the guard keeps them from being
// evaluated at all. Both branches are strings either way.
const readDefine = (value: string): string =>
  typeof value === 'undefined' ? '' : value

const commit = readDefine(typeof __COMMIT__ === 'undefined' ? '' : __COMMIT__)
const date = readDefine(typeof __COMMIT_DATE__ === 'undefined' ? '' : __COMMIT_DATE__)

export const buildInfo: BuildInfo = {
  commit,
  date,
  shortCommit: commit.slice(0, 7),
  deployed: commit.length > 0,
}

/**
 * The version line, as `17 Oct 2026, 15:08 HKT (a1b2c3d)`, or '' when there is nothing
 * to state.
 *
 * Whatever is known is printed. A build that carried the date but lost the commit once
 * deployed as a bundle with the date and no SHA, and requiring both meant the row
 * disappeared entirely -- so a deployment with a build stamp in it showed nothing at all,
 * which is the failure most likely to be read as "this feature does not work" rather than
 * "one value was missing". Half a version is still a version, and it still tells a reader
 * whether they are looking at last Tuesday's site.
 *
 * Hong Kong time rather than the browser's, for the reason `timeline.ts` sets out: this is a
 * Hong Kong product quoting a Hong Kong warning, and a version stamped in whatever zone the
 * reader happens to be in is a version nobody can reason about.
 *
 * The zone is written as `HKT` rather than asked for from Intl. `timeZoneName: 'short'` for
 * Asia/Hong_Kong returns `HKT` under some ICU builds and `GMT+8` under others, so the same
 * deployed site would print a differently-spelled version depending on the reader's browser
 * -- and `DISPLAY_TIME_ZONE` is fixed, so there is nothing left to ask.
 */
export const formatBuildStamp = (
  locale: Language,
  info: BuildInfo = buildInfo,
): string => {
  if (!info.deployed) return ''
  const parts: string[] = []
  const when = new Date(info.date)
  if (info.date && !Number.isNaN(when.getTime())) {
    parts.push(
      new Intl.DateTimeFormat(locale, {
        timeZone: DISPLAY_TIME_ZONE,
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(when) + ' HKT',
    )
  }
  if (info.shortCommit) parts.push(`(${info.shortCommit})`)
  return parts.join(' ')
}