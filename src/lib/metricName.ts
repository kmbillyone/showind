import { ADVISORY_METRIC_LABELS_ZH } from './i18n'

/**
 * A metric's name, in either language.
 *
 * English comes from the packet, which carries the same label the pipeline gated the
 * model's citations against, so the interface cannot disagree with the data by having a
 * second copy of the name. Chinese is the one thing the pipeline does not know, so it is
 * the one thing looked up here. A metric with no Chinese name falls back to the English
 * the packet gave us rather than to the raw key, and the pipeline's metric registry is the authority
 * for the English name.
 */
export const metricName = (metric: string, fallback: string, language: string): string => {
  const zh = ADVISORY_METRIC_LABELS_ZH[metric]
  return language === 'zh-Hant' && zh ? zh : fallback
}
