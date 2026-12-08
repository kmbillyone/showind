import { describe, expect, it } from 'vitest'

import type { AdvisoryRendered } from './advisory'
import { advisorySpeechParagraphs } from './advisorySpeech'

const rendered = (overrides: Partial<AdvisoryRendered>): AdvisoryRendered => ({
  locale: 'zh-Hant',
  text: '',
  drivers: {},
  slots: [],
  suppressed: [],
  ...overrides,
})

describe('advisorySpeechParagraphs', () => {
  it('uses one narration unit per section, keeping the section id', () => {
    const paragraphs = advisorySpeechParagraphs(
      rendered({
        text: 'first\n\nsecond',
        sections: [
          { id: 'current', text: '  first.  ', parts: [] },
          { id: 'track', text: 'second.', parts: [] },
        ],
      }),
    )
    expect(paragraphs).toEqual([
      { id: 'current', text: 'first.' },
      { id: 'track', text: 'second.' },
    ])
  })

  it('drops an empty section rather than queuing a silent job', () => {
    const paragraphs = advisorySpeechParagraphs(
      rendered({
        sections: [
          { id: 'current', text: 'first.', parts: [] },
          { id: 'empty', text: '   ', parts: [] },
        ],
      }),
    )
    expect(paragraphs).toEqual([{ id: 'current', text: 'first.' }])
  })

  it('falls back to the blank-line paragraphs of an older advisory', () => {
    const paragraphs = advisorySpeechParagraphs(
      rendered({ text: ' first. \n\n second. \n\n\n third. ' }),
    )
    expect(paragraphs).toEqual([
      { id: 'paragraph-0', text: 'first.' },
      { id: 'paragraph-1', text: 'second.' },
      { id: 'paragraph-2', text: 'third.' },
    ])
  })

  it('treats a joined advisory with no blank line as one paragraph', () => {
    const paragraphs = advisorySpeechParagraphs(rendered({ text: '只有一段。' }))
    expect(paragraphs).toEqual([{ id: 'paragraph-0', text: '只有一段。' }])
  })

  it('reads a Chinese advisory’s figures and clock as spoken Cantonese', () => {
    const paragraphs = advisorySpeechParagraphs(
      rendered({
        locale: 'zh-Hant',
        sections: [
          {
            id: 'current',
            text: '樺加沙（T2518）於9月23日 14:00集結在北緯20.4度，中心氣壓925百帕，風速213公里。',
            parts: [],
          },
        ],
      }),
    )
    expect(paragraphs).toEqual([
      {
        id: 'current',
        text: '華加沙於九月二十三日下午二時集結在北緯二十點四度，中心氣壓九百二十五百帕，風速二百一十三公里。',
      },
    ])
  })

  it('puts the satellite observation time before the image phrase', () => {
    const paragraphs = advisorySpeechParagraphs(
      rendered({
        locale: 'zh-Hant',
        sections: [
          { id: 'satellite', text: '衞星影像（13:40）顯示清晰風眼。', parts: [] },
        ],
      }),
    )
    expect(paragraphs[0].text).toBe('下午一時四十分嘅衛星影像顯示清晰風眼。')
  })

  it('respells 樺 for the voice without adding a unit word', () => {
    const paragraphs = advisorySpeechParagraphs(
      rendered({
        locale: 'zh-Hant',
        sections: [{ id: 'current', text: '樺加沙中心氣壓925百帕。', parts: [] }],
      }),
    )
    expect(paragraphs[0].text).toBe('華加沙中心氣壓九百二十五百帕。')
    expect(paragraphs[0].text).not.toContain('斯卡')
  })

  it('uses the standard 衛 for narration, because M5 misreads the 衞 variant', () => {
    const paragraphs = advisorySpeechParagraphs(
      rendered({
        locale: 'zh-Hant',
        sections: [{ id: 'satellite', text: '衞星影像顯示清晰風眼。', parts: [] }],
      }),
    )
    expect(paragraphs[0].text).toBe('衛星影像顯示清晰風眼。')
  })

  it('leaves an English advisory’s figures alone', () => {
    const paragraphs = advisorySpeechParagraphs(
      rendered({
        locale: 'en',
        sections: [
          {
            id: 'current',
            text: 'RAGASA (T2518) was 400 km south-east of Hong Kong at 14:00.',
            parts: [],
          },
        ],
      }),
    )
    expect(paragraphs[0].text).toBe('RAGASA (T2518) was 400 km south-east of Hong Kong at 14:00.')
  })
})
