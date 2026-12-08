import type { Language } from '../i18n'
import type { SlideKind, TourText } from './types'

/**
 * The words a generated slide uses.
 *
 * All Chinese copy here is formal written Chinese, never colloquial Cantonese. See
 * `docs/copy-style.md`: this is a product-wide rule, not only a tour rule.
 *
 * The templates take measured values, never a ready-made paragraph from a model.
 * Every optional value is omitted from both languages when it is missing, so a run
 * without a pressure field cannot print "— hPa" as though it had measured one.
 */
export interface TourCopyContext {
  stormZh: string
  stormEn: string
  validTimeHktZh: string
  validTimeHktEn: string
  validTimeUtcZh: string
  validTimeUtcEn: string
  leadHours: number
  categoryZh?: string
  categoryEn?: string
  windKt?: number
  pressureHpa?: number
  distanceKm?: number
  bearingFromHkZh?: string
  bearingFromHkEn?: string
  bearingOfHkZh?: string
  bearingOfHkEn?: string
  headingZh?: string
  headingEn?: string
  ensembleMembers?: number
  landfallSource?: string
}

export interface TourCopy {
  title: TourText
  body: TourText[]
  lookFor: TourText
  uncertaintyNote?: TourText
}

const t = (zh: string, en: string): TourText => ({ zh, en })

const number = (value: number): string =>
  new Intl.NumberFormat('en-GB', { maximumFractionDigits: value < 100 ? 1 : 0 }).format(value)

const stormName = (context: TourCopyContext, language: Language): string =>
  language === 'en' ? context.stormEn : context.stormZh

const strength = (context: TourCopyContext, language: Language): string =>
  (language === 'en' ? context.categoryEn : context.categoryZh) ?? ''

const windSentence = (context: TourCopyContext, language: Language): TourText | null => {
  if (context.windKt === undefined) return null
  const category = strength(context, language)
  return language === 'en'
    ? {
        zh: `中心附近最高持續風速約 ${context.windKt} 節${category ? `（${category}）` : ''}。`,
        en: `Maximum sustained winds near the centre are about ${context.windKt} kt${category ? ` (${category})` : ''}.`,
      }
    : {
        zh: `中心附近最高持續風速約 ${context.windKt} 節。`,
        en: `Maximum sustained winds near the centre are about ${context.windKt} kt.`,
      }
}

const pressureSentence = (context: TourCopyContext): TourText | null =>
  context.pressureHpa === undefined
    ? null
    : t(
        `中心氣壓約 ${Math.round(context.pressureHpa)} 百帕。`,
        `Central pressure is about ${Math.round(context.pressureHpa)} hPa.`,
      )

const distanceSentence = (context: TourCopyContext): TourText | null => {
  if (context.distanceKm === undefined) return null
  return t(
    `風暴與香港相距約 ${number(context.distanceKm)} 公里${context.bearingFromHkZh ? `（香港的${context.bearingFromHkZh}方）` : ''}。`,
    `The storm is about ${number(context.distanceKm)} km from Hong Kong${context.bearingFromHkEn ? `, to the ${context.bearingFromHkEn}` : ''}.`,
  )
}

const hkSentence = (context: TourCopyContext): TourText | null => {
  if (!context.bearingOfHkZh) return null
  return t(
    `香港位於風暴的${context.bearingOfHkZh}方，留意風圈邊緣與香港之間的距離。`,
    `Hong Kong lies to the ${context.bearingOfHkEn} of the storm; watch the gap between the wind field's edge and the territory.`,
  )
}

const headingSentence = (context: TourCopyContext): TourText | null => {
  if (!context.headingZh) return null
  return t(
    `風暴現時大致向${context.headingZh}移動。`,
    `The storm is moving roughly towards the ${context.headingEn}.`,
  )
}

const compact = (items: (TourText | null)[]): TourText[] =>
  items.filter((item): item is TourText => item !== null).slice(0, 4)

const uncertainty = (context: TourCopyContext, withEnsemble = false): TourText =>
  withEnsemble && context.ensembleMembers
    ? t(
        `路徑預報存在不確定性；集合預報有 ${context.ensembleMembers} 條成員路徑，請以整個範圍而非單一路線理解。`,
        `The track is uncertain; the ensemble has ${context.ensembleMembers} member paths, so read the spread rather than one line.`,
      )
    : t(
        '路徑預報存在不確定性；位置、強度及影響範圍都可能隨新模式更新而改變，並非定論。',
        'The track is uncertain: position, intensity and impacts can all change with a newer run. This is a forecast, not a conclusion.',
      )

const eventTime = (context: TourCopyContext, language: Language): string =>
  language === 'en' ? context.validTimeHktEn : context.validTimeHktZh

/** The title, body and "how to read" line for one kind of event. */
export const tourCopy = (
  kind: SlideKind,
  context: TourCopyContext,
): TourCopy => {
  switch (kind) {
    case 'current':
      return {
        title: t('風暴現況', 'The storm now'),
        body: compact([
          t(
            `此為 ${context.stormZh} 的預報起點，預報時間為 ${eventTime(context, 'zh-Hant')}。`,
            `This is the start of the forecast for ${context.stormEn}, valid ${eventTime(context, 'en')}.`,
          ),
          windSentence(context, 'zh-Hant'),
          pressureSentence(context),
        ]),
        lookFor: t(
          '先確認中心位置、強度同氣壓，再留意風場是否對稱。',
          'Start with the centre, intensity and pressure, then notice whether the wind field is symmetric.',
        ),
      }
    case 'steering':
      return {
        title: t('引導氣流', 'Steering flow'),
        body: compact([
          t(
            `風暴的移動由周圍的大尺度氣流決定，並非由風暴內部推動。`,
            'A tropical cyclone moves with the surrounding large-scale flow, not with anything inside the storm.',
          ),
          headingSentence(context),
          t(
            '留意副熱帶高壓脊的位置，以及流線是否由東或東南方向持續吹向風暴。',
            'Watch the subtropical ridge and whether the streamlines keep feeding the storm from the east or southeast.',
          ),
        ]),
        lookFor: t(
          '請觀察流線的來向及彎曲位置，不要只看風暴中心。',
          'Read where the flow comes from and where it bends, not only the centre.',
        ),
        uncertaintyNote: uncertainty(context),
      }
    case 'recurvature':
      return {
        title: t('路徑轉向', 'Recurvature'),
        body: compact([
          t(
            `預料風暴於 ${eventTime(context, 'zh-Hant')} 前後開始轉向。`,
            `The storm is expected to begin recurving around ${eventTime(context, 'en')}.`,
          ),
          headingSentence(context),
          t(
            '轉向通常表示副高東退或高空槽接近；路徑其後可能轉向北或東北。',
            'Recurvature usually means the ridge is retreating or an upper trough is approaching; the track may then turn north or northeast.',
          ),
        ]),
        lookFor: t(
          '比較轉向前後的移動方向，留意轉向點附近的路徑彎曲。',
          'Compare the heading either side of the turn and look for the bend in the track.',
        ),
        uncertaintyNote: uncertainty(context),
      }
    case 'intensity-peak':
      return {
        title: t('強度高峰', 'Peak intensity'),
        body: compact([
          t(
            `預料風暴於 ${eventTime(context, 'zh-Hant')} 前後達到預報期內最強。`,
            `The storm is forecast to reach its strongest point around ${eventTime(context, 'en')}.`,
          ),
          windSentence(context, 'zh-Hant'),
          pressureSentence(context),
        ]),
        lookFor: t(
          '請觀察中心附近的風速梯度，以及風眼與眼牆是否完整。',
          'Look at the wind gradient near the centre and whether the eye and eyewall are coherent.',
        ),
        uncertaintyNote: uncertainty(context),
      }
    case 'closest-approach':
      return {
        title: t('最接近香港', 'Closest approach'),
        body: compact([
          t(
            `預計 ${eventTime(context, 'zh-Hant')}，${context.stormZh} 最接近香港。`,
            `${context.stormEn} is forecast to come closest to Hong Kong at ${eventTime(context, 'en')}.`,
          ),
          distanceSentence(context),
          hkSentence(context),
          windSentence(context, 'zh-Hant'),
        ]),
        lookFor: t(
          '請觀察風圈邊緣與香港的距離，不要只看中心位置。',
          'Read the distance from the wind field’s edge to Hong Kong, not only the centre.',
        ),
        uncertaintyNote: uncertainty(context),
      }
    case 'landfall':
      return {
        title: t('登陸', 'Landfall'),
        body: compact([
          t(
            `預料風暴於 ${eventTime(context, 'zh-Hant')} 前後接近或跨越陸地。`,
            `The storm is expected to reach or cross land around ${eventTime(context, 'en')}.`,
          ),
          context.landfallSource
            ? t(
                `登陸時間及位置依據 ${context.landfallSource} 的分析。`,
                `The landfall timing and position follow ${context.landfallSource}.`,
              )
            : null,
          windSentence(context, 'zh-Hant'),
        ]),
        lookFor: t(
          '留意登陸點附近的雨帶，以及風場由海面過渡到陸地的位置。',
          'Watch the rainbands near the landfall point and where the wind field crosses from sea to land.',
        ),
        uncertaintyNote: uncertainty(context),
      }
    case 'weakening':
      return {
        title: t('預料減弱', 'Weakening'),
        body: compact([
          t(
            `預料風暴於 ${eventTime(context, 'zh-Hant')} 之後逐步減弱。`,
            `The storm is expected to weaken after about ${eventTime(context, 'en')}.`,
          ),
          windSentence(context, 'zh-Hant'),
          t(
            '減弱可能與風切變、乾空氣、較冷海水或登陸後的摩擦有關。',
            'Weakening can follow shear, dry air, cooler water or the friction of land.',
          ),
        ]),
        lookFor: t(
          '請觀察風場是否變得不對稱，以及中心是否外露。',
          'Look for an increasingly asymmetric wind field and an exposed centre.',
        ),
        uncertaintyNote: uncertainty(context),
      }
    case 'uncertainty':
      return {
        title: t('預報不確定性', 'Forecast uncertainty'),
        body: compact([
          uncertainty(context, true),
          t(
            '集合路徑顯示各成員對移動方向的分歧；範圍越廣，代表路徑越不確定。',
            'The member tracks show disagreement about direction; the wider the spread, the less certain the track.',
          ),
          t(
            '此畫面為預報，並非定論；請同時留意最新官方警告。',
            'This is a forecast, not a conclusion; keep checking the latest official warnings.',
          ),
        ]),
        lookFor: t(
          '請觀察成員路徑的分散程度及方向，不要只選一條最接近香港的路線。',
          'Read the spread and direction of the members rather than picking the one line closest to Hong Kong.',
        ),
        uncertaintyNote: uncertainty(context, true),
      }
    case 'impact':
      return {
        title: t('對香港的影響', 'Impact on Hong Kong'),
        body: compact([
          context.distanceKm !== undefined && context.distanceKm <= 800
            ? t(
                `風暴預計於 ${eventTime(context, 'zh-Hant')} 前後最接近香港，距離約 ${number(context.distanceKm)} 公里。`,
                `The storm is expected to come closest to Hong Kong around ${eventTime(context, 'en')}, about ${number(context.distanceKm)} km away.`,
              )
            : t(
                '此風暴預計不會直接影響香港，但仍需留意海上天氣及最新預報。',
                'This storm is not expected to affect Hong Kong directly, but marine conditions and later runs still matter.',
              ),
          t(
            '雨量與風場的影響可以超出風暴中心，請以最新官方警告為準。',
            'Rain and wind impacts extend beyond the centre; follow the latest official warnings.',
          ),
        ]),
        lookFor: t(
          '請觀察雨帶與風場邊緣，不要只看中心預測位置。',
          'Read the rainbands and the edge of the wind field, not only the predicted centre.',
        ),
        uncertaintyNote: uncertainty(context),
      }
    default:
      return {
        title: t(stormName(context, 'zh-Hant'), stormName(context, 'en')),
        body: [],
        lookFor: t('留意地圖上的標註。', 'Follow the annotations on the map.'),
      }
  }
}

export const formatTourWind = (
  windKmh: number | undefined,
  language: Language,
): string => {
  if (windKmh === undefined) return ''
  const knots = Math.round(windKmh / 1.852)
  return language === 'zh-Hant' ? `${knots} 節` : `${knots} kt`
}
