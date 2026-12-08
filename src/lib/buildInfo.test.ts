// What the running bundle says about itself, and when it has nothing to say.
//
// The deployed site is a Cloudflare Pages deployment and the branch may have moved on, so
// "is this the latest?" needs a commit to compare. These tests pin the three states that
// matter: a deployed build with both values, a build missing the date, and the local build
// that has neither.

import { describe, expect, it } from 'vitest'

import { buildInfo, formatBuildStamp, type BuildInfo } from './buildInfo'

const deployed: BuildInfo = {
  commit: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
  date: '2026-10-17T15:08:07+08:00',
  shortCommit: 'a1b2c3d',
  deployed: true,
}

describe('buildInfo', () => {
  it('says nothing under a local build, where there is no commit to name', () => {
    // Not a build error: the identifiers do not exist because `define` never ran, and the
    // app reads that as "not deployed" rather than printing a date for nobody.
    expect(buildInfo.deployed).toBe(false)
    expect(buildInfo.commit).toBe('')
    expect(formatBuildStamp('en')).toBe('')
  })

  it('shortens the SHA to something a reader can match against git log', () => {
    expect(deployed.shortCommit).toHaveLength(7)
    expect(deployed.shortCommit).toBe(deployed.commit.slice(0, 7))
  })
})

describe('formatBuildStamp', () => {
  it('puts the date and time in front and the commit in brackets', () => {
    const stamp = formatBuildStamp('en', deployed)
    expect(stamp).toMatch(/2026/)
    expect(stamp).toMatch(/15:08/)
    expect(stamp.endsWith('(a1b2c3d)')).toBe(true)
  })

  it('states the zone rather than leaving a bare time to be interpreted', () => {
    // The whole reason DISPLAY_TIME_ZONE exists: a build stamped in the reader's own zone
    // is a time nobody can reason about.
    expect(formatBuildStamp('en', deployed)).toMatch(/HKT/)
    // Not from Intl: ICU spells Asia/Hong_Kong `HKT` in some builds and `GMT+8` in others,
    // which would make the same deployment print a differently-spelled version per browser.
    expect(formatBuildStamp('en', deployed)).not.toMatch(/GMT\+/)
  })

  it('uses the reader\u2019s language for the date itself', () => {
    expect(formatBuildStamp('zh-Hant', deployed)).not.toBe(formatBuildStamp('en', deployed))
    expect(formatBuildStamp('zh-Hant', deployed)).toMatch(/2026/)
  })

  it('is the same moment regardless of the reader', () => {
    // Both must describe 15:08 Hong Kong time. If either shifted, the stamp would depend on
    // who looked at it, which is the failure the whole timezone decision exists to prevent.
    for (const locale of ['en', 'zh-Hant'] as const) {
      expect(formatBuildStamp(locale, deployed)).toMatch(/15:08/)
    }
  })

  it('prints whatever is known rather than nothing', () => {
    // A deployment once shipped with the date and no SHA, and demanding both made the row
    // vanish -- so a site that carried a build stamp showed none at all. Half a version is
    // still a version.
    expect(formatBuildStamp('en', { ...deployed, shortCommit: '' })).toMatch(/15:08 HKT$/)
    expect(formatBuildStamp('en', { ...deployed, shortCommit: '' })).not.toContain('(')
  })

  it('prints the commit alone when the date is missing or nonsense', () => {
    expect(formatBuildStamp('en', { ...deployed, date: '' })).toBe('(a1b2c3d)')
    expect(formatBuildStamp('en', { ...deployed, date: 'not a date' })).toBe('(a1b2c3d)')
  })

  it('prints nothing only when there is no commit to name at all', () => {
    expect(formatBuildStamp('en', { ...deployed, deployed: false })).toBe('')
  })
})