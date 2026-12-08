import { describe, expect, it } from 'vitest'

import { isTilePath, rewriteIndexHost, tileKey } from './paths'

describe('RainViewer proxy paths', () => {
  it('accepts radar and coverage tiles at the supported sizes', () => {
    expect(
      isTilePath('/v2/radar/1b8bbc5f68c0/512/7/104/52/2/1_0.png'),
    ).toBe(true)
    expect(
      isTilePath('/v2/coverage/0/512/7/104/52/0/0_0.png'),
    ).toBe(true)
    expect(
      isTilePath('/v2/radar/1b8bbc5f68c0/256/6/52/26/2/1_0.png'),
    ).toBe(true)
  })

  it('rejects paths outside the RainViewer tile shapes', () => {
    expect(isTilePath('/v2/radar/1b8bbc5f68c0/512/8/104/52/2/1_0.png')).toBe(false)
    expect(isTilePath('/v2/radar/1b8bbc5f68c0/512/7/999/52/2/1_0.png')).toBe(false)
    expect(isTilePath('/v2/radar/1b8bbc5f68c0/512/7/104/52/2/../x.png')).toBe(false)
    expect(isTilePath('/v2/other/1b8bbc5f68c0/512/7/104/52/2/1_0.png')).toBe(false)
  })

  it('uses a stable R2 key and rewrites the index host', () => {
    const path = '/v2/radar/1b8bbc5f68c0/512/7/104/52/2/1_0.png'
    expect(tileKey(path)).toBe(`rainviewer${path}`)
    expect(
      rewriteIndexHost(
        { host: 'https://tilecache.rainviewer.com', radar: { past: [] } },
        'https://winddata.littleai.space/rainviewer',
      ),
    ).toEqual({
      host: 'https://winddata.littleai.space/rainviewer',
      radar: { past: [] },
    })
  })
})
