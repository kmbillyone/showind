import { describe, expect, it } from 'vitest'
import { ABOUT_CONTENT } from './about'

describe('the About copy', () => {
  it('names the developer and keeps the name in the linked sentence', () => {
    expect(ABOUT_CONTENT.en.labName).toBe('LittleAI Lab')
    expect(ABOUT_CONTENT['zh-Hant'].labName).toBe('小艾實驗室')

    // The component finds the name in the introduction to turn it into the only link on
    // the page; copy and component cannot drift apart without the link silently vanishing.
    for (const content of Object.values(ABOUT_CONTENT)) {
      expect(content.intro).toContain(content.labName)
    }
  })

  it('uses the lab’s own spelling in English', () => {
    expect(ABOUT_CONTENT.en.intro).not.toMatch(/Little Ai Lab|小艾實驗室/)
  })

  it('offers a contact address in both languages', () => {
    for (const content of Object.values(ABOUT_CONTENT)) {
      expect(content.contactHeading.trim()).not.toBe('')
      expect(content.contactBody.trim()).not.toBe('')
      expect(content.contactEmail).toBe('contact@littleai.space')
    }
    expect(ABOUT_CONTENT['zh-Hant'].contactHeading).toBe('聯絡')
    expect(ABOUT_CONTENT['zh-Hant'].contactBody).toBe('歡迎提出寶貴意見')
  })

  it('keeps the general HKO data disclaimer in the About footer', () => {
    expect(ABOUT_CONTENT.en.disclaimerHeading).toMatch(/Hong Kong Observatory/i)
    expect(ABOUT_CONTENT.en.disclaimerBody).toContain('Hong Kong Observatory')
    expect(ABOUT_CONTENT['zh-Hant'].disclaimerHeading).toContain('香港天文台')
    expect(ABOUT_CONTENT['zh-Hant'].disclaimerBody).toContain('天文台')
  })
})
