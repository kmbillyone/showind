import { describe, expect, it } from 'vitest'
import { splitAdvisoryLinks } from './advisoryLinks'

describe('splitAdvisoryLinks', () => {
  it('returns one plain piece when no link term appears', () => {
    expect(splitAdvisoryLinks('風暴向西北移動。', [{ term: '脊線', layer: 'gh500' }])).toEqual([
      { text: '風暴向西北移動。' },
    ])
  })

  it('splits every occurrence and preserves the original text', () => {
    const pieces = splitAdvisoryLinks('脊線位於北面；其後脊線斷開。', [
      { term: '脊線', layer: 'gh500', offsetHours: 3 },
    ])
    expect(pieces.map((piece) => piece.text).join('')).toBe('脊線位於北面；其後脊線斷開。')
    expect(pieces.filter((piece) => piece.link)).toHaveLength(2)
  })

  it('matches case-insensitively and prefers the longer term', () => {
    const pieces = splitAdvisoryLinks('The Subtropical High Edge lies north.', [
      { term: 'subtropical ridge', layer: 'gh500' },
      { term: 'subtropical high edge', layer: 'gh500', offsetHours: 6 },
    ])
    const linked = pieces.find((piece) => piece.link)
    expect(linked?.text).toBe('Subtropical High Edge')
    expect(linked?.link?.offsetHours).toBe(6)
  })

  it('does not let a shorter term steal a longer match', () => {
    const pieces = splitAdvisoryLinks('副熱帶高壓脊位於北面。', [
      { term: '高壓脊', layer: 'gh500' },
      { term: '副熱帶高壓脊', layer: 'gh500' },
    ])
    expect(pieces.find((piece) => piece.link)?.text).toBe('副熱帶高壓脊')
  })

  it('matches ASCII terms as whole words', () => {
    const pieces = splitAdvisoryLinks('Cold air aloft; a col sits north.', [
      { term: 'col', layer: 'gh500' },
    ])
    const linked = pieces.filter((piece) => piece.link)
    expect(linked.map((piece) => piece.text)).toEqual(['col'])
    expect(pieces.map((piece) => piece.text).join('')).toBe(
      'Cold air aloft; a col sits north.',
    )
  })

  it('gives each mention its own time when a term is named twice', () => {
    const pieces = splitAdvisoryLinks('海面溫度偏暖，其後海面溫度下降。', [
      { term: '海面溫度', layer: 'sst', offsetHours: 2, occurrence: 1 },
      { term: '海面溫度', layer: 'sst', offsetHours: 7, occurrence: 2 },
    ])
    expect(pieces.filter((piece) => piece.link).map((piece) => piece.link?.offsetHours)).toEqual([
      2, 7,
    ])
    expect(pieces.map((piece) => piece.text).join('')).toBe(
      '海面溫度偏暖，其後海面溫度下降。',
    )
  })

  it('falls back to the untimed link for a mention with no occurrence entry', () => {
    const pieces = splitAdvisoryLinks('海面溫度偏暖，其後海面溫度下降。', [
      { term: '海面溫度', layer: 'sst' },
      { term: '海面溫度', layer: 'sst', offsetHours: 7, occurrence: 2 },
    ])
    expect(pieces.filter((piece) => piece.link).map((piece) => piece.link?.offsetHours)).toEqual([
      undefined, 7,
    ])
  })
})
