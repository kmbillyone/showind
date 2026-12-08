import type { AdvisoryRendered } from './advisory'

/** One unit of narration: the text of one advisory paragraph. */
export interface SpeechParagraph {
  id: string
  text: string
}

const DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']
const UNITS = ['', '十', '百', '千']
const BIG_UNITS = ['', '萬', '億']

/**
 * A whole number as Cantonese reads it.
 *
 * The advisory writes figures as digits because that is how they are read on screen. A
 * reader says them, and so must the narration: "213" spoken as two-one-three is not the
 * sentence. Groups of four keep the same 萬/億 structure Chinese uses, and a zero inside
 * a group is spoken once ("一百零一") rather than once per skipped place.
 */
const integerToChinese = (value: number): string => {
  if (!Number.isFinite(value) || value < 0) return String(value)
  if (value === 0) return '零'

  let remaining = Math.floor(value)
  const groups: number[] = []
  while (remaining > 0) {
    groups.push(remaining % 10000)
    remaining = Math.floor(remaining / 10000)
  }

  let out = ''
  for (let groupIndex = groups.length - 1; groupIndex >= 0; groupIndex -= 1) {
    const group = groups[groupIndex]
    if (group === 0) {
      if (out && !out.endsWith('零')) out += '零'
      continue
    }
    let part = ''
    let pendingZero = false
    for (let place = 3; place >= 0; place -= 1) {
      const digit = Math.floor(group / 10 ** place) % 10
      if (digit === 0) {
        if (part) pendingZero = true
        continue
      }
      if (pendingZero) {
        part += '零'
        pendingZero = false
      }
      part += DIGITS[digit] + UNITS[place]
    }
    // "一十" is "十" at the head of a number, but stays "一十" inside "一百一十".
    if (part.startsWith('一十')) part = part.slice(1)
    out += part + BIG_UNITS[groupIndex]
  }
  return out.replace(/零+$/, '') || '零'
}

/** A decimal such as 20.4, with the fraction read digit by digit. */
const numberToChinese = (token: string): string => {
  const [whole, fraction] = token.split('.')
  const head = integerToChinese(Number(whole))
  if (fraction === undefined) return head
  return `${head}點${[...fraction]
    .map((digit) => DIGITS[Number(digit)] ?? digit)
    .join('')}`
}

/** 14:00 as "下午二時", 13:40 as "下午一時四十分". */
const clockToChinese = (hourText: string, minuteText: string): string => {
  const hour = Number(hourText)
  const minute = Number(minuteText)
  const period = hour < 12 ? '上午' : hour === 12 ? '中午' : '下午'
  let out = `${period}${integerToChinese(hour % 12 || 12)}時`
  if (minute > 0) out += `${integerToChinese(minute)}分`
  return out
}

/**
 * The advisory as it should be spoken rather than as it is printed.
 *
 * M5's Cantonese front end reads bare digits and a clock such as 14:00 poorly enough to
 * drop the rest of a clause. The parenthetical international number is removed entirely:
 * a listener does not need "T2518" read aloud after the storm's name. This is applied to
 * the narration only; the prose on screen keeps the figures that are easier to scan than
 * the words.
 *
 * Two characters are respelled for the voice, not for the reader. 樺 is read with the
 * wrong initial/tone by M5; 華 is the same Cantonese syllable and the name sounds right.
 * 衞 is a variant M5 does not read at all — it produced an unrelated English sentence for
 * 衞星影像 — while 衛 is the standard form. Neither substitution changes the displayed
 * advisory.
 */
export const spokenAdvisoryText = (text: string): string =>
  text
    .trim()
    .replace(/樺/g, '華')
    .replace(/衞/g, '衛')
    // The satellite section reads better with the observation time first:
    // "下午一時四十分嘅衛星影像顯示…" rather than "衛星影像（下午一時四十分）顯示…".
    .replace(/^衛星影像[（(]([^）)]+)[）)]/g, '$1嘅衛星影像')
    .replace(/[（(]\s*[A-Za-z0-9-]+\s*[）)]/g, '')
    .replace(/(?<!\d)(\d{1,2}):(\d{2})(?!\d)/g, (_, hour: string, minute: string) =>
      clockToChinese(hour, minute),
    )
    .replace(/\d+(?:\.\d+)?/g, (token) => numberToChinese(token))
    .replace(/\s+/g, '')

/**
 * The advisory split into the paragraphs the narration is generated and played in.
 *
 * The panel already renders one paragraph per section, so those are the units: a listener
 * can play the current analysis while the forecast paragraphs are still being prepared,
 * and a reader can replay the satellite paragraph on its own. The section id is kept so
 * the play control in the prose and the generated audio stay attached to the same
 * paragraph even after the visible parts are filtered.
 *
 * Runs published before sections existed carry the joined text with a blank line between
 * paragraphs. Splitting on that blank line is the only boundary the older form has; a
 * single paragraph stays a single unit rather than being cut at a guessed sentence break.
 */
export const advisorySpeechParagraphs = (rendered: AdvisoryRendered): SpeechParagraph[] => {
  const spoken = (rendered.locale ?? '').toLowerCase().startsWith('zh')
    ? spokenAdvisoryText
    : (text: string) => text
  const fromSections = (rendered.sections ?? [])
    .map((section) => ({ id: section.id, text: spoken(section.text).trim() }))
    .filter((paragraph) => paragraph.text.length > 0)
  if (fromSections.length > 0) return fromSections

  return rendered.text
    .split(/\n\s*\n/)
    .map((text) => spoken(text).trim())
    .filter((text) => text.length > 0)
    .map((text, index) => ({ id: `paragraph-${index}`, text }))
}
