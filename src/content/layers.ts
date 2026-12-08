import type { Language } from '../lib/i18n'

import { LAYER_HOVER_SUMMARIES } from './layerHoverSummaries'

import windMarkdown from './articles/10m-wind-speed.md?raw'
import steeringMarkdown from './articles/steering-flow.md?raw'
import heightMarkdown from './articles/geopotential-height.md?raw'
import shearMarkdown from './articles/vertical-wind-shear.md?raw'
import sstMarkdown from './articles/sea-surface-temperature.md?raw'
import pressureMarkdown from './articles/mean-sea-level-pressure.md?raw'
import rainMarkdown from './articles/precipitation.md?raw'
import temperatureMarkdown from './articles/temperature.md?raw'
import humidityMarkdown from './articles/humidity.md?raw'
import verticalMotionMarkdown from './articles/vertical-motion.md?raw'
import cloudMarkdown from './articles/cloud-cover.md?raw'
import probabilityMarkdown from './articles/track-probability.md?raw'
import satelliteMarkdown from './articles/satellite-imagery.md?raw'
import radarMarkdown from './articles/radar.md?raw'

/**
 * The layer articles behind the info button.
 *
 * Each article answers two questions: what this quantity shows about a tropical cyclone,
 * and when a reader should reach for this particular layer rather than its neighbours.
 * Layers that belong to the same family share the first paragraph through `LAYER_GROUPS`.
 * The steering bands are one article rather than three: the introduction explains the three
 * depths and the article describes how they differ, because they are one physical concept.
 *
 * The articles are filed by quantity rather than by published field. A run can publish
 * `gh925`, `gh500` and `gh250`, but they are one topic and one explanation; the same is
 * true of every temperature, humidity and vertical-motion level. `LAYER_KEY_RULES` is what
 * maps those fields onto this table, and it is deliberately pattern-based so a new model
 * level does not silently lose its article.
 */

export type LayerGroupKey =
  | 'wind'
  | 'steering'
  | 'height'
  | 'shear'
  | 'outflow'
  | 'sst'
  | 'pressure'
  | 'rain'
  | 'temperature'
  | 'humidity'
  | 'verticalMotion'
  | 'cloud'
  | 'probability'
  | 'satellite'
  | 'radar'

export interface LayerGroup {
  key: LayerGroupKey
  /**
   * The first paragraph of every article in the group.
   *
   * Shared rather than copied into each article: the steering bands are one physical
   * concept and differ in depth, not in what steering is, and the other families are
   * introduced the same way. Copying the paragraph would let the copies drift apart.
   */
  intro: Record<Language, string>
}

export interface LayerArticle {
  /** The layer's name in the reader's language. */
  title: string
  /** Which family this layer belongs to. */
  group: LayerGroupKey
  /** What this layer shows, and how it relates to a tropical cyclone. */
  what: string
  /** When this layer is the right one: which storms and which stage it describes. */
  when: string
  /** How to read the field, and what to look for. */
  lookFor: string
  /** Where the wording is a choice rather than a measurement. */
  caveat?: string
  /**
   * The long-form article in the reader's language, when one exists.
   *
   * The fields above are the short form the dialog used before the full articles; the
   * Chinese articles now come from the Markdown sources in `content/articles`, and the
   * dialog renders this body in place of the short form. English keeps the short form
   * until it has its own long-form translation.
   */
  body?: string
}

export const LAYER_GROUPS: LayerGroup[] = [
  {
    key: 'wind',
    intro: {
      en:
        'The wind field is the most direct expression of a tropical cyclone at the surface and the principal measure of its destructive potential. Wind speed and direction determine the gale and storm-force radii, the asymmetry of the hazard and the sea state along the track, while the pattern of convergence reveals the eyewall, the eye and the outer rainbands.',
      'zh-Hant':
        '風場是熱帶氣旋在地面最直接的外在表現，也是評估其破壞力的主要依據。近地面風速與風向決定烈風及暴風半徑、災害的不對稱分佈與沿途海況，而風場的輻合型態則揭示眼牆、風眼與外圍雨帶的結構。',
    },
  },
  {
    key: 'steering',
    intro: {
      en:
        'Steering flow is the large-scale environmental wind after the selected cyclone\u2019s own circulation has been removed. A tropical cyclone\u2019s motion is determined by this surrounding flow rather than by anything inside the storm, and the layer is published at three depths: low (850\u2013700 hPa) for a shallow vortex such as a monsoon depression or a tropical depression; middle (850\u2013500 hPa), the classical steering level and the default for a tropical storm or a developing typhoon; and deep (850\u2013200 hPa) for a mature, vertically coherent typhoon and for judging recurvature. The band should match the vertical depth of the vortex: a shallow system follows the low-level flow, while a deep typhoon moves with the deep tropospheric flow. The ribbon behind the lines is the geopotential height of the band\u2019s upper level, so the ridge or trough the flow is following appears in the same picture.',
      'zh-Hant':
        '引導氣流是扣除所選氣旋自身環流後的大尺度環境風。熱帶氣旋的移動方向由這股周圍氣流決定，而非由風暴內部的任何東西驅動；此圖層分為三個氣層：低層（850–700 百帕）對應季風低壓、熱帶低氣壓等淺薄渦旋；中等層（850–500 百帕）是傳統引導氣流層，也是熱帶風暴或發展中颱風的預設選擇；高層（850–200 百帕）則對應成熟、垂直整合的颱風，以及轉向的判斷。氣層的選擇應與渦旋的垂直深度相符：淺弱系統受低層氣流支配，深厚颱風則隨深層對流層氣流移動。流線背後的色帶是該氣層上層的位勢高度，因此引導氣流所繞行的脊與槽會出現在同一幅圖上。',
    },
  },
  {
    key: 'height',
    intro: {
      en:
        'Geopotential height is the altitude of a pressure surface, and its contours describe the ridges and troughs that make up the steering pattern. The colour is the height anomaly relative to the zonal mean at each latitude: teal marks a trough, red a ridge, and the transparent band is the ordinary height for that latitude, so the subtropical ridge stands apart from the tropical background. The shade darkens as the anomaly grows, and the trough side of the scale is wider because a trough is usually deeper than a ridge is high. Teal rather than blue keeps the troughs distinct from the navy sea. The orange dotted line is the subtropical ridge boundary \u2014 the easterly/westerly reversal, not the height crest; where the product publishes one, a white dashed line marks a trough axis. Contours remain absolute height at a fixed interval; at 500 hPa the 5880 gpm contour is drawn heavier as the subtropical-ridge reference. In the deep tropics the subtropical ridge is the dominant influence on a cyclone\u2019s track, while the vertical alignment of ridges and troughs indicates how coherently the environment will steer the vortex.',
      'zh-Hant':
        '位勢高度是氣壓面所在的高度，其等高線的脊與槽構成引導氣流，決定熱帶氣旋的路徑。顏色顯示相對於各緯度平均位勢高度的高度距平：藍綠色為槽、紅色為脊，接近緯度平均的區域透明，因此副熱帶高壓脊能從熱帶背景中分離出來。距平越大顏色越深；藍綠色一側的尺度較寬，因槽通常比脊更深；選用藍綠色而非深藍，是為了讓槽在海面上仍然清楚。橙色點線是副高邊界（東風轉西風的位置），並非高度脊頂；如圖層提供槽軸，會以白色虛線標示。等值線仍是絕對位勢高度，間距固定；500 百帕的 5880 位勢米等值線會加粗，作為副熱帶高壓脊的參考。在低緯度，副熱帶高壓脊是影響氣旋移動的主要系統；脊與槽的垂直配置，亦反映環境能否一致地引導渦旋。',
    },
  },
  {
    key: 'shear',
    intro: {
      en:
        'Vertical wind shear is the difference between the wind at upper and lower levels. A tropical cyclone depends on a vertically aligned warm core; shear tilts and ventilates that core, displaces convection from the centre and limits intensification. Persistent shear also produces asymmetric rainfall and can expose the storm to dry air.',
      'zh-Hant':
        '垂直風切變是高低層風的向量差。熱帶氣旋依靠垂直對齊的暖心維持結構；切變會使暖心傾斜、削弱其垂直對稱，把對流推離中心，限制增強。持續的切變亦會造成降水不對稱，並令乾空氣更容易卷入環流。',
    },
  },
  {
    key: 'outflow',
    intro: {
      en:
        'A tropical cyclone is a heat engine: it draws moist air in near the surface and exhausts it aloft. The upper-level outflow carries the mass and heat away from the core, and a blocked or strongly asymmetric outflow limits how much convection the storm can sustain; the low-level inflow is the same circuit\u2019s intake. The signed shading shows where the air is spreading apart (divergence aloft) or converging (the low-level inflow), while the streamlines show the direction it is moving. Both are read from the same wind field, so the colour and the lines cannot describe different flow.',
      'zh-Hant':
        '熱帶氣旋是一部熱機：近地面吸入潮濕空氣，並在高層把空氣排出。高層外流帶走核心的質量與熱量；外流受阻或嚴重不對稱，會限制風暴能維持的對流。低層入流則是同一循環的進氣口。帶正負號的陰影顯示空氣散開（高層輻散）或匯聚（低層輻合）的位置，流線則顯示空氣流動的方向。兩者讀自同一份風場，因此顏色與流線不會描述兩股不同的流。',
    },
  },
  {
    key: 'sst',
    intro: {
      en:
        'Sea surface temperature is the primary energy source for a tropical cyclone. Warm water supplies the latent and sensible heat that sustains convection and the warm core; below about 26.5 \u00b0C the ocean generally cannot support further intensification, and a storm over cooler water will weaken or begin extratropical transition.',
      'zh-Hant':
        '海面溫度是熱帶氣旋的主要能量來源。暖海水提供維持對流與暖心所需的潛熱及感熱；水溫低於約 26.5 \u00b0C 時，海洋一般不足以支持進一步增強，風暴在較冷海水上會減弱或開始轉為溫帶氣旋。',
    },
  },
  {
    key: 'pressure',
    intro: {
      en:
        'Mean sea level pressure describes the depth of a cyclone\u2019s circulation and the pressure gradient that drives its surface winds. A falling central pressure indicates deepening, while the spacing of the isobars shows where the strongest winds are likely, independently of the single minimum value.',
      'zh-Hant':
        '平均海平面氣壓反映熱帶氣旋環流的深度，以及驅動地面風的氣壓梯度。中心氣壓下降代表風暴正在加深；等壓線的間距則顯示強風可能出現的位置，不能僅以最低氣壓值判斷。',
    },
  },
  {
    key: 'rain',
    intro: {
      en:
        'Rainfall is one of the most damaging effects of a tropical cyclone and is not proportional to its wind speed. Eyewall convection, spiral rainbands and orographic lifting can produce prolonged heavy rain far from the centre, and a slow-moving or weakening system can deliver a more serious flood hazard than a fast-moving intense one.',
      'zh-Hant':
        '降雨是熱帶氣旋最具破壞性的影響之一，且與風速不成正比。眼牆對流、螺旋雨帶與地形抬升可在遠離中心處帶來持續豪雨；移動緩慢或正在減弱的系統，其洪災風險往往高於快速移動的強颱風。',
    },
  },
  {
    key: 'temperature',
    intro: {
      en:
        'Temperature reveals the air masses and vertical structure in which a tropical cyclone is embedded. A warm core that extends through a deep layer is the signature of a mature, vertically coherent vortex; intrusions of cooler or drier air, and the cooling of the sea surface beneath a slow storm, are common reasons for weakening.',
      'zh-Hant':
        '氣溫場反映熱帶氣旋所處的氣團與垂直結構。伸展至深厚層的暖心是成熟且垂直整合渦旋的特徵；較冷或較乾空氣的入侵，以及移動緩慢的風暴下方海面降溫，都是常見的減弱原因。',
    },
  },
  {
    key: 'humidity',
    intro: {
      en:
        'Water vapour is the fuel of a tropical cyclone. Moist low-level inflow sustains convection, while mid-level humidity determines whether that convection can persist; dry air entrained into the circulation evaporates and cools, weakening the updraught and making the rainfall more asymmetric.',
      'zh-Hant':
        '水氣是熱帶氣旋的燃料。低層濕潤入流維持對流，中層濕度則決定對流能否持續；卷入環流的乾空氣會因蒸發而冷卻，削弱上升運動，並使降水分佈更不對稱。',
    },
  },
  {
    key: 'verticalMotion',
    intro: {
      en:
        'Vertical motion is the engine of a tropical cyclone. Low-level convergence and the ascent of warm, moist air release latent heat in the core, which drives the next stage of ascent; subsidence in the eye maintains its clear centre. The strength and organisation of ascent therefore govern convection, rainfall and warm-core heating.',
      'zh-Hant':
        '垂直運動是熱帶氣旋的引擎。低層輻合與暖濕空氣上升在核心釋放潛熱，推動下一輪上升；眼內的下沉運動則維持清晰的風眼。因此，上升運動的強度與組織決定對流、降雨及暖心加熱。',
    },
  },
  {
    key: 'cloud',
    intro: {
      en:
        'Cloud cover shows how convection is organised and where the storm is exhausting heat. A symmetric central dense overcast with a clear eye and spiral bands is characteristic of a mature cyclone; a warming cloud top, a filled eye or strongly asymmetric convection usually signals weakening or an unfavourable environment.',
      'zh-Hant':
        '雲量顯示對流的組織方式，以及風暴向外輸出熱量的位置。對稱的中心密集雲區、清晰風眼與螺旋雨帶，是成熟氣旋的特徵；雲頂變暖、風眼填塞或對流嚴重不對稱，通常表示風暴正在減弱或環境轉為不利。',
    },
  },
  {
    key: 'probability',
    intro: {
      en:
        'Forecast track probability shows how often the ensemble members take a cyclone\u2019s centre within 100 km of a place over the whole forecast. A compact high-probability area means the members agree; a broad or branching area means the track is less certain. It describes the centre\u2019s possible path, not the wind or rain footprint.',
      'zh-Hant':
        '預報路徑概率顯示集合預報成員中，熱帶氣旋中心在整個預報期內經過某地 100 公里範圍內的比例。高概率區集中表示成員路徑一致；範圍寬闊或出現分支則表示路徑不確定性較大。它描述中心可能經過的路徑，而非風雨影響範圍。',
    },
  },
  {
    key: 'satellite',
    intro: {
      en:
        'Satellite imagery is the observation against which a forecast is read. In the infrared, cold cloud tops are bright and the warm eye is a dark spot inside the central dense overcast; in visible light the texture of the eyewall and the spiral bands is visible during daylight. The loop is a record of what the storm has done, not a prediction, and the imagery is displayed in the same timeline slot the model fields use so the two can be compared at the same hour.',
      'zh-Hant':
        '衛星影像是用來核對預報的實際觀測。在紅外線影像中，寒冷雲頂較亮，溫暖的風眼則是中心密集雲區內的一個暗點；可見光影像則在日間顯示眼牆與螺旋雨帶的紋理。動畫記錄的是風暴已經走過的路，而不是預測；影像與模式欄位共用同一條時間軸，方便在同一小時互相對照。',
    },
  },
  {
    key: 'radar',
    intro: {
      en:
        'Weather radar measures precipitation directly, from the ground up, rather than inferring cloud from the top down. It is the sharpest short-range check on where rain is falling, but each national network covers only a few hundred kilometres around its own radars. The app therefore offers a basin-wide composite for overview and separate official products for the regions where higher-resolution radar is published.',
      'zh-Hant':
        '天氣雷達直接從地面測量降水，而不是從雲頂向下推斷，因此是短時間內檢查降雨位置最銳利的工具。不過，每個國家的雷達網絡只覆蓋其雷達周圍數百公里；平台因此提供全盆地的合成圖作概覽，並在設有較高解像度雷達的地區提供官方產品。',
    },
  },
]

const LAYER_ARTICLES: Record<string, Record<Language, LayerArticle>> = {
  wind: {
    en: {
      title: '10 m wind',
      group: 'wind',
      what:
        'This layer shows the mean horizontal wind about ten metres above the sea surface, the model output closest to what a surface station or a vessel would observe. The strongest winds are normally found in the eyewall and the outer rainbands rather than exactly at the centre, and the field is commonly asymmetric: the storm\u2019s translation adds to the wind on one side and subtracts from it on the other, while environmental flow distorts the outer circulation.',
      when:
        'Read this layer first for any storm, because it locates the centre, indicates the intensity and defines the area exposed to gale and storm-force winds. A weak tropical depression may have a diffuse field with no clear centre, so it should be read together with pressure; a mature typhoon normally shows a compact eyewall, a distinct eye and a broad outer wind field, and the eyewall and the downwind flank deserve particular attention before landfall.',
      lookFor:
        'Follow the packed contours around the centre: the tighter the gradient, the stronger the winds, and it is that gradient rather than the single highest number that describes the damage potential. Compare the wind on either side of the track, and read the shades between the labelled ticks rather than the labels alone.',
      caveat:
        'The 10 m wind is a model estimate over the sea; local terrain, buildings and exposure can change the wind at a particular coast or city.',
    },
    'zh-Hant': {
      title: '10 米風速',
      group: 'wind',
      what:
        '此圖層顯示海面以上約十米的平均水平風，是模式輸出中最接近地面氣象站或船舶觀測的數值。最強風通常位於眼牆及外圍雨帶，而非幾何中心；風場亦往往不對稱：風暴移動會在一側疊加風速、另一側抵銷，環境氣流則會扭曲外圍環流。',
      when:
        '任何強度的風暴都應先讀此層，用以定位中心、判斷強度，並界定受烈風及暴風影響的範圍。弱的熱帶低氣壓風場可能鬆散、中心不清，宜與氣壓場一併判讀；成熟的颱風通常可見緊密眼牆、清晰風眼及廣闊外圍風場，登陸前尤應注意眼牆與順風側的風區。',
      lookFor:
        '沿中心周圍的密集等值線判讀：梯度越緊，風越強；造成破壞的是這個梯度，而非地圖上單一最大數值。比較路徑兩側的風速，並閱讀刻度標籤之間的深淺，而非只看標籤。',
      caveat:
        '10 米風為海面上的模式估算；局部地形、建築物及地表粗糙度會改變特定海岸或城市的實際風速。',
    },
  },
  steering: {
    en: {
      title: 'Steering flow',
      group: 'steering',
      what:
        'The three composites show the mean wind from 850\u2013700, 850\u2013500 and 850\u2013200 hPa, with the selected cyclone\u2019s own circulation removed at every level before averaging. The low band describes the flow that carries a vertically shallow vortex; the middle band is the classical steering picture and represents most developed tropical cyclones; the deep band describes a strong, vertically stacked typhoon. The ribbon behind the lines is the height of the band\u2019s upper level \u2014 700, 500 and 300 hPa respectively \u2014 so the ridge or trough the flow is following appears in the same picture.',
      when:
        'Choose the band that matches the vortex. Use the low band when the storm is weak or shallow, embedded in the low-level monsoon flow, or still at an early stage with no vertical coherence. Use the middle band for a tropical storm or a developing typhoon, and as the first check when the subtropical ridge is expected to control the track. Use the deep band when the cyclone is intense and vertically coherent \u2014 a deep warm core, a clear eye and organised outflow \u2014 and when recurvature is possible: an upper trough or a retreating ridge turns the storm poleward and then eastward. When the bands disagree, an intense typhoon is usually better described by the deep flow, while a shallow system follows the low-level flow.',
      lookFor:
        'Follow the lines westward from the cyclone: a long, unbroken fetch from the east or southeast is the flow carrying it west. Lines that curve back on themselves ahead of the storm indicate a closing circulation, typically a building ridge and an approaching turn. In the middle and deep bands a trough may also appear \u2014 lines fanning apart and then closing in from behind \u2014 which pushes the cyclone forward rather than holding it. Where the deep lines turn from westerly to northerly or northeasterly as the storm approaches, that is the signature of recurvature.',
      caveat:
        'Each composite is a mean over two levels, not the wind at either of them. A vortex that is shallow near the surface and deep aloft, or a tilted vortex whose centre is displaced at 500 hPa, is not well described by one band. The deep average also spans both the inflow and the outflow, so it is the most sensitive to how the storm\u2019s circulation is removed.',
    },
    'zh-Hant': {
      title: '引導氣流',
      group: 'steering',
      what:
        '三個組合分別顯示 850–700、850–500 及 850–200 百帕的平均風，並在每一層分別扣除所選氣旋自身的環流後才取平均。低層描述牽引垂直淺薄渦旋的氣流；中等層是傳統引導氣流圖所採用的氣層，最能代表多數成熟熱帶氣旋；高層則描述結構垂直整合的強颱風。流線背後的色帶是該氣層上層的位勢高度——分別為 700、500 及 300 百帕——因此引導氣流所繞行的脊與槽會出現在同一幅圖上。',
      when:
        '應選擇與渦旋深度相符的氣層。風暴較弱或淺薄、鑲嵌於低層季風氣流之中，或預報仍處於初期而渦旋尚未垂直整合時，以低層為主。熱帶風暴或發展中颱風使用中等層，這也是預期副熱帶高壓脊主導路徑時首先應查看的一層。氣旋強烈且垂直整合——具備深厚暖心、清晰風眼及有組織的外流——或可能出現轉向時，使用高層：高空槽或副熱帶高壓脊東退，會把風暴轉往北、再轉向東。當各層指向不一致時，強颱風通常以深層氣流為準，淺薄系統則跟隨低層氣流。',
      lookFor:
        '由氣旋往西追蹤流線：由東或東南方向延伸而來的完整長流，是推動它西行的氣流；前方流線自我彎折，表示該處環流正在閉合，通常代表高壓脊建立、氣旋即將轉向。中等層及高層亦可能出現低壓槽——流線張開後又從後方閉合——這會推著氣旋向前，而不是把它牽制住。高層流線在氣旋接近時由西風轉為北風或東北風，就是轉向的特徵。',
      caveat:
        '每個組合都是兩個氣層的平均，而非其中任一層的風。近地面淺薄、高空深厚的渦旋，或 500 百帕中心較地面中心偏離的傾斜渦旋，都不適合只用單一氣層描述。高層平均同時涵蓋入流與外流，因此對環流扣除方式最為敏感。',
    },
  },
  height: {
    en: {
      title: 'Geopotential height',
      group: 'height',
      what:
        'This layer shows the geopotential height of the selected pressure surface. The colour is the height anomaly from the zonal mean at each latitude: teal for a trough, red for a ridge, and transparent where the height is close to the latitude\u2019s ordinary value. The contours are absolute height, so the field can still be read in gpm. At 500 hPa the subtropical ridge is the dominant steering feature for northwest Pacific cyclones; the lower levels (850\u2013700 hPa) show the flow that governs shallow systems, while 300\u2013250 hPa reveals the upper troughs and ridges that can initiate recurvature.',
      when:
        'Start with 500 hPa for a track forecast, use 850\u2013700 hPa first for a weak or shallow system, and add 300\u2013250 hPa when a mature typhoon approaches an upper-level trough or is expected to recurve. When ridge and trough positions differ between levels, the vertical structure of the environment is complex and the track is likely to be more uncertain.',
      lookFor:
        'Follow the red anomaly band to locate the ridge and the teal band for the trough; the transparent band is the ordinary height for that latitude. The 5880 gpm contour marks the subtropical ridge\u2019s southern edge. The orange dotted line is the ridge boundary \u2014 the easterly/westerly reversal \u2014 not the height crest; where a trough axis is published it is the white dashed line. Read the bends and the spacing of the contours for the absolute pattern and the strength of the height gradient: a ridge guides a cyclone along its western or southern flank, while a trough draws it poleward and can accelerate it. Widely spaced contours indicate weak flow, in which beta drift and nearby systems may become comparatively important.',
      caveat:
        'The colour is an anomaly relative to the zonal mean, not an absolute height; the probe and the contour labels report absolute gpm. Two systems under the same contour can move in opposite directions, so height alone does not determine a track; it must be read with the steering flow.',
    },
    'zh-Hant': {
      title: '位勢高度',
      group: 'height',
      what:
        '此圖層顯示所選氣壓面的位勢高度。顏色為相對各緯度平均位勢高度的高度距平：藍綠色為槽、紅色為脊，接近緯度平均的區域透明；等值線仍是絕對位勢高度，因此仍可讀出位勢米數值。在 500 百帕，副熱帶高壓脊是主導西北太平洋氣旋路徑的主要系統；較低層（850 至 700 百帕）顯示支配淺薄系統的氣流，而 300 至 250 百帕則揭示可能觸發轉向的高空槽與脊。',
      when:
        '預報路徑時應先看 500 百帕；若系統較弱或淺薄，宜先參考 850 至 700 百帕；當成熟颱風接近高空槽或預期轉向時，則需加入 300 至 250 百帕。若各層的脊與槽位置不一致，表示環境的垂直結構複雜，路徑不確定性通常較高。',
      lookFor:
        '紅色距平帶為高壓脊，藍綠色距平帶為槽；透明帶代表該緯度的平均高度。500 百帕的 5880 位勢米等值線標示副熱帶高壓脊的南緣。橙色點線是副高邊界（東風轉西風的位置），並非高度脊頂；如有槽軸，會以白色虛線標示。等高線的彎曲與間距仍用於判讀絕對形勢與高度梯度：脊會引導氣旋沿其西側或南側移動；槽則把它拉向高緯，並可能使其加速。等高線稀疏表示氣流微弱，此時偏西向北偏移及鄰近系統的影響會相對重要。',
      caveat:
        '顏色是相對緯度平均的高度距平，不是絕對高度；探針及等值線數值才是絕對位勢米。同一條等高線下的兩個系統，可能正朝相反方向移動。高度場本身不足以決定路徑，必須配合引導氣流判讀。',
    },
  },
  shear: {
    en: {
      title: 'Vertical wind shear',
      group: 'shear',
      what:
        'This layer shows environmental vertical wind shear: the vector difference between the winds at two pressure levels after every tracked storm’s circulation has been removed and the cleaned winds have been averaged over the 200\u2013800 km annulus. Three layers are published: 200\u2013850 hPa for the conventional deep-layer strength signal, 200\u2013500 hPa for the upper-level environment, and 850\u2013925 hPa for low-level shear in shallow systems. Strong shear tilts the vortex, displaces convection downshear and allows dry air to enter the core; weak shear allows latent heating to remain concentrated near the centre.',
      when:
        'Use it to assess the environment for genesis, intensification and weakening, particularly for a new or reorganising system. Weak systems are usually the most sensitive: a few metres per second of additional shear can decide whether they organise at all. A mature typhoon can tolerate moderate shear, but strong or persistently increasing shear will still weaken it, expose the low-level centre and make the rainfall strongly asymmetric.',
      lookFor:
        'Start with 200\u2013850 hPa: low environmental shear over the storm and along its forecast track favours intensification, while a band of high shear crossing the track favours weakening. Compare the upper and low-level layers for structure; the three layers can disagree. Read the colour as the environmental shear after the storm has been removed, not as the storm’s own vertical wind difference.',
      caveat:
        'The scale marks the Dvorak shear categories at 7.7 and 25.7 m/s, but the colours are a presentation choice. Environmental shear is a large-scale diagnostic: a vortex fit that fails leaves some of the storm’s own circulation in the field, and a single snapshot is less informative than the shear trend over 12\u201324 hours.',
    },
    'zh-Hant': {
      title: '垂直風切變',
      group: 'shear',
      what:
        '此圖層顯示環境垂直風切變：先在每個氣壓層移除所有已追蹤風暴的自身環流，再把清潔後的風場在中心周圍 200 至 800 公里的環狀範圍內平均，最後取兩個氣壓層的向量差。平台提供三層：200 至 850 百帕是傳統的深層強度指標，200 至 500 百帕反映高層環境，850 至 925 百帕則是淺薄系統的低層風切。強切變會使渦旋傾斜、把對流推向順切變側，並讓乾空氣進入核心；弱切變則容許潛熱集中在中心附近。',
      when:
        '用以評估生成、增強及減弱的環境條件，尤其適用於新形成或正在重整的系統。弱系統通常最為敏感：每秒數公尺的額外切變，已足以決定它能否組織起來。成熟颱風可承受中等切變，但強勁或持續增強的切變仍會令其減弱、暴露低層中心，並使降水分佈嚴重不對稱。',
      lookFor:
        '先看 200 至 850 百帕：風暴所在及預報路徑上的環境風切偏弱，有利增強；強風切帶橫過路徑，則傾向減弱。再比較 200 至 500 百帕與 850 至 925 百帕兩層，了解高低層結構；三層可以出現分歧。圖上的顏色是移除風暴自身環流後的環境風切，而非風暴本身的垂直風速差。',
      caveat:
        '色階在 7.7 及 25.7 米／秒標示 Dvorak 風切分類，但顏色仍是展示選擇。環境風切是大尺度診斷：若渦旋擬合失敗，部分風暴環流仍會留在場中；單一時間的數值亦不如 12 至 24 小時的風切趨勢有用。',
    },
  },
  outflow: {
    en: {
      title: 'Outflow and inflow',
      group: 'outflow',
      what:
        'This layer shows the wind and its divergence at one pressure level: 200 hPa is the mainstream upper-level outflow layer, 150 and 250 hPa are advanced alternatives, and 850 hPa is the low-level inflow side. Teal shading is convergence (negative divergence, air flowing together), orange-red is divergence (air spreading apart), and the streamlines are the same wind the shading is computed from. The cyclone\u2019s own circulation is deliberately kept: aloft the lines leave the storm along its outflow channels, while at 850 hPa they turn into the low-level centre. Arrowheads on the lines point downstream, so the direction is readable without relying on the dash animation.',
      when:
        'Use the upper levels on a mature or intensifying cyclone to see whether it has an open outflow channel, whether the outflow is symmetric, and which side is being ventilated. Use 850 hPa when judging whether low-level inflow is reaching the core, especially for a system that is organising or interacting with dry air. Compare the layer with vertical wind shear: strong shear and a blocked or strongly asymmetric outflow usually point the same way.',
      lookFor:
        'Aloft, follow the streamlines and their arrows away from the centre: a broad, connected poleward or equatorward channel is an efficient exhaust, while outflow that is squeezed into one quadrant suggests the storm is being sheared. At 850 hPa, look for a closed convergence ring around the centre and whether the inflow spokes are symmetric. The shading and the lines are one field, so a bright outflow channel should have lines running through it in the same direction.',
      caveat:
        'The wind is published at half a degree and six-hourly; the layer blends the two surrounding steps, so a time between steps is an interpolation rather than a separate model forecast. The shading is computed from those quantised values, so the smallest filaments are smoothed. Divergence is a display diagnostic, not the advisory\u2019s intensity factor; it is total divergence, so an annulus can be net convergent while a radial outflow channel still exists. The advisory reads the radial flow in its own band, not the shading. Deep convection can also produce small-scale divergence noise that is not the storm-scale outflow.',
    },
    'zh-Hant': {
      title: '外流與入流',
      group: 'outflow',
      what:
        '此圖層顯示單一氣壓面的風場及其輻散：200 百帕是主流的高層外流層，150 及 250 百帕為進階選擇，850 百帕則是低層入流一側。藍綠色陰影是輻合（負輻散，空氣匯聚），橙紅色是輻散（空氣散開），流線與陰影來自同一份風場。圖層刻意保留氣旋自身的環流：高層流線沿外流通道離開風暴，850 百帕的流線則捲入低層中心。線上的箭頭指向空氣流動的方向，不必依賴虛線動畫也能讀出流向。',
      when:
        '成熟或正在增強的氣旋，可用高層圖層判斷外流通道是否開放、外流是否對稱，以及哪一側受到通風；850 百帕則用於判斷低層入流能否抵達核心，尤其適合正在組織或受乾空氣影響的系統。應與垂直風切一併比較：強切變與受阻或嚴重不對稱的外流，通常指向同一結論。',
      lookFor:
        '高層方面，沿流線及其箭頭離開中心：寬闊而連貫的向極或向赤道通道代表有效排氣；外流被擠到單一象限，則暗示風暴正受切變影響。850 百帕方面，留意中心周圍是否有閉合的輻合環，以及入流輻條是否對稱。陰影與流線是同一個場，所以明亮的外流通道上，流線應以相同方向穿過。',
      caveat:
        '風場以半度、每六小時發布；圖層會混合前後兩個時步，因此兩個時步之間是插值，而非另一次模式預報。陰影亦由這些量化值計算，最細的絲狀結構會被平滑。輻散是展示用的診斷，並非簡報中的強度因子；它是總輻散，因此某個環帶可以淨輻合，同時仍存在徑向外流通道。簡報讀取的是它自己所屬環帶的徑向流，而非陰影。深對流亦可產生不屬於風暴尺度外流的小尺度輻散雜訊。',
    },
  },
  sst: {
    en: {
      title: 'Sea surface temperature',
      group: 'sst',
      what:
        'This layer shows the temperature of the top few centimetres of the ocean. It governs the heat and moisture supply to the storm, and therefore its potential to intensify; the same field also records the cooling left behind as a slow-moving cyclone mixes cooler water to the surface.',
      when:
        'Use it when a system is forming, reorganising or forecast to intensify, and check the water temperature continuously along the forecast track. Weak or newly formed systems are especially sensitive to whether the underlying water is warm enough, while a strong, slow-moving typhoon can cool its own wake and begin to weaken; the layer therefore matters both before and after the peak.',
      lookFor:
        'Read the gradient along the track rather than the colour at the centre. A continuous warm tongue above about 26.5 \u00b0C supports development; a cooler patch, a shelf edge or an upwelling zone can explain weakening that the wind and pressure fields alone do not.',
      caveat:
        'A degree or two is enough to change whether a system intensifies, so a small difference should not be read as a definite difference between two outcomes. Sea temperature is necessary but not sufficient for intensification.',
    },
    'zh-Hant': {
      title: '海面溫度',
      group: 'sst',
      what:
        '此圖層顯示海洋最上層數厘米的溫度。它決定供應風暴的熱量與水氣，因而影響其增強潛力；同一片海溫場亦會記錄移動緩慢的氣旋把深層冷水翻上海面後所留下的降溫。',
      when:
        '當系統正在形成、重整或預期增強時應使用此層，並沿預報路徑持續檢查水溫。弱或新形成的系統對海溫是否足夠尤其敏感；強烈而移動緩慢的颱風則會冷卻自身尾流，繼而開始減弱。因此，此層在風暴高峰期前後同樣重要。',
      lookFor:
        '沿路徑判讀溫度梯度，而非只看中心的顏色。連續高於約 26.5 °C 的暖水舌有利發展；較冷的水塊、陸棚邊緣或湧升流區，可解釋單看風場與氣壓場時無法理解的減弱。',
      caveat:
        '一兩度的差距已足以改變系統是否增強，因此不應把微小差異當成兩種結果的確定分野。海溫是增強的必要的條件，而非充分條件。',
    },
  },
  pressure: {
    en: {
      title: 'Mean sea level pressure',
      group: 'pressure',
      what:
        'This layer shows mean sea level pressure. The closed isobars define the cyclone\u2019s circulation, the minimum gives a first indication of its depth, and the pressure gradient is the direct driver of the surface wind. Central pressure is maintained by the warm core and by the latent heating of convection, so a deep low is evidence of an organised storm rather than an independent cause of it.',
      when:
        'Use it to locate the centre, to judge whether a storm is deepening or filling, and to identify the tightly packed isobars that accompany strong winds. A weak depression may produce only a shallow, broad low with an ill-defined centre; a mature typhoon normally has closed, closely spaced isobars. After landfall, a rising central pressure is one of the clearest signs that the circulation is decaying.',
      lookFor:
        'Look at the spacing and shape of the closed isobars, not only at the central value. A deep low with loose isobars may be a weak, decaying system, whereas a moderate low with tightly packed isobars can drive damaging winds. Compare the pressure pattern with the wind field.',
      caveat:
        'Pressure is observed far more reliably than it is forecast, so a smooth, confident low may reflect the initial analysis rather than a prediction. A single central pressure also says nothing about the size of the wind field.',
    },
    'zh-Hant': {
      title: '平均海平面氣壓',
      group: 'pressure',
      what:
        '此圖層顯示平均海平面氣壓。閉合等壓線界定氣旋的環流範圍，最低氣壓值提供深度的初步指標，而氣壓梯度則是地面風的直接驅動力。中心氣壓由暖心及對流潛熱釋放維持，因此深厚的低壓是有組織風暴的證據，而不是獨立成因。',
      when:
        '用於定位中心、判斷風暴正在加深還是填塞，以及辨識伴隨強風的密集等壓線。弱的低氣壓可能只有淺而廣的低壓區，中心並不清楚；成熟颱風通常有閉合而緊密的等壓線。登陸後中心氣壓回升，是環流正在衰減的最清晰徵兆之一。',
      lookFor:
        '觀察閉合等壓線的間距與形狀，而非只看中心數值。低壓很深但等壓線鬆散，可能是正在衰減的弱系統；中等低壓但等壓線密集，反而可帶來破壞性強風。應把氣壓型態與風場一併比較。',
      caveat:
        '氣壓的觀測遠比預報可靠，因此平滑而肯定的低壓可能反映初始分析，而非預測結果。單一中心氣壓亦無法說明風圈的大小。',
    },
  },
  rain: {
    en: {
      title: 'Rainfall',
      group: 'rain',
      what:
        'This layer shows accumulated rainfall over the selected period, either total or convective, and either since the model run or over the last six hours. Rain in a tropical cyclone falls mainly in the eyewall and spiral bands, where air is forced upward, and is enhanced where the flow meets mountainous terrain. The centre itself is often comparatively dry.',
      when:
        'Use this layer whenever a storm is approaching land, making landfall or decaying over land, because the flood hazard can outlast the wind. A slow-moving or weak system can produce extreme totals over several days, whereas a fast-moving intense typhoon may cause more damage through wind than rain. Read the six-hour window for intensity and the since-run total for the cumulative flood risk.',
      lookFor:
        'Look for rainbands that repeatedly cross the same area, and compare the six-hour and total fields. Separate convective rain from total rain to see how much of the accumulation is produced by organised convection. Also check the upwind slopes of hills and mountains, where orographic lifting can greatly increase rainfall.',
      caveat:
        'Convection is difficult to place on a grid. The shape of a rain area is guidance on where to look, not a street-level forecast of how much fell at a particular place.',
    },
    'zh-Hant': {
      title: '降雨量',
      group: 'rain',
      what:
        '此圖層顯示所選時段的累積降雨，可為總降雨或對流降雨，亦可為自起報時間累計或過去六小時。熱帶氣旋的降雨主要落在空氣被迫上升的眼牆及螺旋雨帶，並在氣流遇上山脈地形時增幅；中心本身反而往往較為乾燥。',
      when:
        '當風暴接近陸地、登陸或於陸上減弱時，應使用此層，因為洪災風險可持續至風勢減弱之後。移動緩慢或較弱的系統可在數日內帶來極端累積雨量；快速移動的強颱風則可能以風害為主。六小時窗適合判讀降雨強度，自起報累計則用於評估整體洪災風險。',
      lookFor:
        '尋找重複掠過同一地區的雨帶，並比較六小時與累積雨量。把對流降雨與總降雨分開，可看出累積量中有多少由有組織對流產生。亦應檢查山丘與山脈的迎風坡，地形抬升可大幅增加降雨。',
      caveat:
        '對流難以在格點上準確定位；雨區的形狀是指引讀者往哪裡看，而非對某一街道雨量的定點預報。',
    },
  },
  temperature: {
    en: {
      title: 'Temperature',
      group: 'temperature',
      what:
        'This layer shows air temperature at the selected surface or pressure level. Near the surface, it reflects the sea, cloud cover and evaporative cooling; aloft, it is used to identify the warm core. A centre that is warmer than its surroundings over a deep layer is the signature of a mature tropical cyclone, while a shallow or absent warm core suggests a weak or non-tropical system.',
      when:
        'Use the upper-level fields when assessing warm-core depth, extratropical transition or the arrival of a cold air mass; use the 2 m field for conditions over land and for the diurnal cycle. A weak depression may show little or no warm core, whereas a mature typhoon should have a warm anomaly extending through several levels. After landfall, low-level temperature and moisture changes help explain the loss of structure.',
      lookFor:
        'Compare the centre with the surrounding air at the same level rather than reading an absolute value. Follow the warm anomaly upward: the higher it extends, the more vertically coherent the vortex. Watch for cool, dry air entering the circulation and for the cooling of the low-level inflow after landfall.',
      caveat:
        'The 2 m temperature is strongly influenced by the surface and by day and night, and cannot be used as a substitute for sea surface temperature. A warm core is a relative feature, not a single threshold value.',
    },
    'zh-Hant': {
      title: '氣溫',
      group: 'temperature',
      what:
        '此圖層顯示所選地面或氣壓面的氣溫。近地面氣溫受海面、雲量及蒸發冷卻影響；高層氣溫則用於辨識暖心。中心在深厚氣層內持續較周圍暖，是成熟熱帶氣旋的特徵；暖心淺薄或不存在，則多見於弱系統或非熱帶系統。',
      when:
        '評估暖心深度、溫帶氣旋轉化或冷空氣入侵時，應使用高層氣溫場；近地面 2 米氣溫則用於陸地情況及日夜變化。弱的低氣壓可能沒有明顯暖心，成熟颱風則應在多個層面呈現暖距平。登陸後，低層氣溫與水氣的變化有助解釋風暴結構的崩解。',
      lookFor:
        '把中心與同高度的周圍空氣比較，而非只看絕對數值。沿暖距平向上追蹤：伸展得越高，渦旋的垂直整合越強。留意乾冷空氣是否進入環流，以及登陸後低層入流的降溫。',
      caveat:
        '2 米氣溫受地表及日夜變化影響很大，不能取代海表溫度。暖心是相對特徵，並非單一門檻數值。',
    },
  },
  humidity: {
    en: {
      title: 'Humidity',
      group: 'humidity',
      what:
        'This layer shows specific humidity at the selected pressure level, total column water, or 2 m dewpoint. Low-level moisture is the fuel supply drawn into the circulation; mid-level humidity determines whether convection can persist; a dry slot or a tongue of dry air entering the core is one of the common causes of weakening.',
      when:
        'Check it during genesis, intensification and reorganisation, and whenever the storm is near dry air or a monsoon break. Weak or newly formed systems are especially vulnerable to dry intrusions, while a mature typhoon can maintain a moist core through its own circulation. Even then, sustained entrainment of very dry air will erode the convection and make the rainfall more asymmetric.',
      lookFor:
        'Look for a moist low-level tongue feeding the centre and for the mid-level dry slot that often wraps into the circulation. Compare total column water with the cloud and rain fields; high relative humidity alone does not prove that the moisture flux is strong.',
      caveat:
        'Specific humidity and relative humidity are different measures and should not be compared directly. High relative humidity in a cool air mass can contain less water than a drier but warmer one.',
    },
    'zh-Hant': {
      title: '濕度',
      group: 'humidity',
      what:
        '此圖層顯示所選氣壓面的比濕、整層水氣，或 2 米露點。低層水氣是卷入環流的燃料供應；中層濕度決定對流能否持續；乾槽或卷入核心的乾空氣舌，則是常見的減弱原因之一。',
      when:
        '在生成、增強及重整期間，以及風暴接近乾空氣或季風中斷時，都應檢查此層。弱或新形成的系統特別容易受乾空氣入侵影響；成熟颱風可藉自身環流維持濕潤核心，但若持續卷入非常乾的空氣，對流仍會被侵蝕，降水亦會變得更不對稱。',
      lookFor:
        '尋找供應中心的低層濕舌，以及經常卷入環流的中層乾槽。把整層水氣與雲、降雨場比較；單看高相對濕度，並不足以證明水氣通量強勁。',
      caveat:
        '比濕與相對濕度是不同量度，不應直接比較。冷氣團中的高相對濕度，所含水量可能少於較暖但較乾的空氣。',
    },
  },
  verticalMotion: {
    en: {
      title: 'Vertical motion',
      group: 'verticalMotion',
      what:
        'This layer shows vertical velocity at the selected pressure level, expressed as omega (negative values indicate ascent). Low-level ascent (850\u2013700 hPa) reflects forced lifting in rainbands and the inner core; mid- to upper-level ascent (500\u2013300 hPa) marks the deep convection where latent heat is released. The eye is normally a region of subsidence surrounded by a ring of strong ascent.',
      when:
        'Use it to diagnose whether a storm is organising or weakening and to locate active rainbands. A weak or newly formed system may show scattered ascent that is not aligned with the centre; a mature typhoon should show a coherent ring of ascent around the eyewall and descent within the eye. If the ascent is displaced well away from the centre, suspect shear, a tilted vortex or an exposed low-level centre.',
      lookFor:
        'Check whether ascent forms a ring around the centre and whether the eye is a distinct area of descent. Follow the ascent as it deepens with time, and compare it with the cloud and rainfall patterns. In the upper levels, broad ascent can also indicate the outflow layer rather than the core.',
      caveat:
        'Vertical velocity is a small quantity in absolute terms and is sensitive to model resolution and parameterisation. Read the pattern and its evolution rather than a single grid value.',
    },
    'zh-Hant': {
      title: '垂直運動',
      group: 'verticalMotion',
      what:
        '此圖層顯示所選氣壓面的垂直速度，以 omega 表示（負值代表上升）。低層上升運動（850 至 700 百帕）反映雨帶與內核的強迫抬升；中高層上升運動（500 至 300 百帕）則標示釋放潛熱的深對流所在。風眼通常是下沉區，外圍則環繞著強烈上升帶。',
      when:
        '用於診斷風暴正在組織還是減弱，以及定位活躍雨帶。弱或新形成的系統，上升運動可能零散且未與中心對齊；成熟颱風則應在眼牆周圍出現完整的上升環，並在眼內出現下沉。若上升區明顯偏離中心，應考慮切變、渦旋傾斜或低層中心外露。',
      lookFor:
        '檢查上升運動是否圍繞中心形成環狀，以及風眼是否為明顯的下沉區。觀察上升運動隨時間加深的過程，並與雲量及降雨型態比較。在高層，寬廣的上升區亦可能反映外流層，而非風暴核心。',
      caveat:
        '垂直速度的絕對值很小，且對模式解析度及參數化敏感。應判讀型態及其演變，而非單一格點數值。',
    },
  },
  cloud: {
    en: {
      title: 'Cloud cover',
      group: 'cloud',
      what:
        'This layer shows total cloud cover or its low, middle and high components. Total cloud shows the overall canopy; high cloud helps identify the cirrus outflow; low cloud shows the low-level circulation and rainbands, although it may be hidden by high cloud above. A symmetric central dense overcast with a clear eye and spiral bands is the classic mature structure.',
      when:
        'Use it to identify the eye, the central dense overcast and the spiral bands when satellite imagery is unavailable or needs confirmation. A weak system typically has scattered, asymmetric convection without a clear eye; a mature typhoon should display a compact central overcast and a well-defined eye. When high cloud completely covers the centre, the total cloud field may conceal the low-level structure, so compare the level fields.',
      lookFor:
        'Check whether the eye is clear and whether the central overcast is symmetric. Look for spiral bands that wrap into the centre and for the direction of the high-cloud outflow. A cloud top that is warming, an eye that is filling in, or a strongly asymmetric canopy usually indicates weakening or an unfavourable environment.',
      caveat:
        'At the model\u2019s grid resolution, thin cirrus and deep convection can look similar. Cloud cover is not the same as rainfall and should not be read as a direct measure of it.',
    },
    'zh-Hant': {
      title: '雲量',
      group: 'cloud',
      what:
        '此圖層顯示總雲量，或低、中、高雲的組成。總雲量呈現整體雲蓋；高雲量有助辨識卷雲外流；低雲量則顯示低層環流與雨帶，但可能被上方高雲遮蔽。對稱的中心密集雲區配合清晰風眼與螺旋雨帶，是成熟氣旋的典型結構。',
      when:
        '在衛星影像不可用或需要輔助確認時，可用此層辨識風眼、中心密集雲區及螺旋雨帶。弱系統通常只有零散、不對稱的對流，沒有清晰風眼；成熟颱風則應見緊密而對稱的中心密集雲區與明確風眼。若高雲完全覆蓋中心，總雲量可能掩蓋低層結構，此時應比較各高度雲量。',
      lookFor:
        '檢查風眼是否清晰、中心密集雲區是否對稱。尋找卷入中心的螺旋雨帶，以及高雲外流的方向。雲頂變暖、風眼填塞或中心密集雲區嚴重不對稱，通常表示風暴正在減弱或環境轉為不利。',
      caveat:
        '在模式網格解析度下，薄卷雲與深對流可能看起來相似。雲量並不等同降雨，不應直接視為雨量的量度。',
    },
  },
  probability: {
    en: {
      title: 'Forecast track probability',
      group: 'probability',
      what:
        'This layer shows the probability that the centre of the selected cyclone passes within 100 km of a place at some point during the forecast. It is computed from the ensemble members\u2019 tracks, so a compact high-probability corridor means the members agree and a broad or branching field means they do not. The probability is cumulative over the whole forecast and does not show when the centre passes.',
      when:
        'Use it when the deterministic track looks plausible but the confidence is unclear, especially near a recurvature point or when the storm is weak and the environment is split. A tight corridor supports a confident track; a wide fan or multiple branches should be read as a warning that the forecast may change. Compare successive runs to see whether the ensemble is converging.',
      lookFor:
        'Read the shape and position of the high-probability area rather than a single percentage. A narrow corridor is a more confident track; a fan that opens with lead time is normal growing uncertainty; two or more separate branches mean the members disagree about the direction. The probability is for the centre within 100 km, not for wind or rain, so a low value does not mean the place is safe.',
      caveat:
        'The members are a finite sample, and the field says nothing about intensity, wind radii or rainfall. A low probability is not zero risk, and a high probability is not a promise.',
    },
    'zh-Hant': {
      title: '預報路徑概率',
      group: 'probability',
      what:
        '此圖層顯示所選熱帶氣旋中心在整個預報期內，經過某地 100 公里範圍內的概率。概率由集合預報成員的路徑計算，高概率區集中表示成員路徑一致，範圍寬闊或出現分支則表示路徑不確定性較大。概率是整個預報期的累積值，不顯示中心經過的時間。',
      when:
        '當決定性路徑看似合理但信心不明，尤其在接近轉向點、風暴較弱或環境形勢分歧時，可使用此層。高概率帶狹窄而集中，支持較確定的路徑；範圍呈扇形展開或出現多個分支，則應視為預報可能改變的警號。比較不同起報時間，可觀察集合預報是否趨向一致。',
      lookFor:
        '判讀高概率區的形狀及位置，而非單一百分比。狹窄的走廊代表較確定的路徑；隨預報時間展開的扇形屬正常的不確定性增長；兩個或以上分開的分支，表示成員對移動方向有分歧。概率只描述中心經過 100 公里範圍內的可能性，並非風雨影響概率，因此低概率不等於安全。',
      caveat:
        '集合成員數目有限，概率場亦不包含強度、風圈或降雨資訊。低概率不等於零風險，高概率亦不是保證。',
    },
  },
  satellite: {
    en: {
      title: 'Satellite imagery',
      group: 'satellite',
      what:
        'This layer shows free geostationary and polar satellite imagery from NASA GIBS. In the northwest Pacific, Himawari Clean Infrared is the primary all-hours product: cold cloud tops are bright and the warm eye appears as a dark spot inside the central dense overcast. Himawari Visible adds daylight texture at one-kilometre resolution, Air Mass RGB distinguishes cloud and air-mass structure at night, and GOES-East/West provide the same kind of view over the Americas and eastern Pacific. MODIS and VIIRS true-colour images are daily polar overpasses and are the sharpest daylight check on eye and eyewall structure. The settings are in the gear dialog: history window, frame interval, image opacity, cache clearing and a refresh action. Source, resolution and cadence are listed here rather than on the map.',
      when:
        'Use the infrared loop to follow the storm through both day and night, especially when an eye is forming, clearing or filling. Use visible or true-colour imagery during daylight to inspect the eyewall texture, the shape of the eye and the spiral bands at higher resolution. The observed loop is the record against which the forecast fields should be compared: switch back to a model field to see what the model expected at the same hour. Product availability differs: geostationary archives are usually weeks to months deep, while MODIS/VIIRS go back years. A product with no intersection with the visible map is disabled in the layer list; a product that only clips the edge of the view remains selectable.',
      lookFor:
        'In infrared, look for a persistent dark, warm spot surrounded by a cold, bright canopy: that is the eye. A ragged or partly filled eye, a warming canopy or a strongly asymmetric cloud shield usually accompanies weakening or an unfavourable environment. In visible and true colour, look at the symmetry of the central dense overcast, the sharpness of the eyewall and whether the bands wrap smoothly into the centre. A storm whose centre is displaced from the cloud shield may be sheared or tilted.',
      caveat:
        'The imagery is a visualization, not a calibrated brightness-temperature product. The advisory prefers calibrated raw Band 13 data when available and labels estimated cloud-top heights; resolution, colour mapping and the ten-minute cadence still limit how precisely an eye can be measured. GIBS advertises a granule before all of its tiles are processed, so the loop uses an observation at least 60 minutes old for geostationary products and one day old for daily products. Cloud motion between frames and the satellite viewing angle also matter. Use the observation as evidence and the model fields as the forecast, not the other way round. Imagery is provided by NASA GIBS; Himawari is from JMA, GOES from NOAA, and MODIS/VIIRS from NASA.',
    },
    'zh-Hant': {
      title: '衛星影像',
      group: 'satellite',
      what:
        '此圖層顯示來自 NASA GIBS 的免費地球同步及極軌衛星影像。西北太平洋以向日葵清晰紅外線為主要全天候產品：寒冷雲頂較亮，溫暖的風眼則是中心密集雲區內的一個暗點。向日葵可見光提供一公里解像度的日間紋理；氣團 RGB 在夜間顯示雲與氣團結構；GOES-東、西則覆蓋美洲及東太平洋。MODIS 與 VIIRS 真彩屬每日極軌過境影像，是日間檢查風眼及眼牆結構最銳利的參考。設定集中於齒輪對話框：回顧時間、影格間隔、影像不透明度、清除快取及重新載入；產品來源、解像度與更新頻率則列於本文，不佔用地圖介面。',
      when:
        '紅外線動畫適合日夜持續追蹤風暴，尤其當風眼正在形成、清空或填塞時。日間可使用可見光或真彩影像，以較高解像度檢查眼牆紋理、風眼形狀及螺旋雨帶。觀測動畫是用來核對預報的紀錄：如要查看模式在同一小時的預期，切換回模式欄位即可。不同產品的可回溯期間不一：地球同步衛星通常只有數週至數月，MODIS／VIIRS 則可追溯多年。若目前地圖範圍與產品完全沒有交集，該選項會在圖層清單中停用；只要邊緣有部分覆蓋，仍可選用。',
      lookFor:
        '在紅外線影像中，尋找被寒冷明亮雲蓋包圍、持續存在的暗而溫暖的斑點，那就是風眼。風眼邊緣破爛、部分填塞、雲頂變暖或雲蓋嚴重不對稱，通常伴隨減弱或不利環境。在可見光及真彩影像中，留意中心密集雲區是否對稱、眼牆是否清晰，以及雨帶是否順暢地捲入中心。若中心明顯偏離雲蓋，可能表示風暴正受切變影響或出現傾斜。',
      caveat:
        '這些影像是視覺化產品，並非校準後的亮溫資料；警報會在可用時優先使用校準的第 13 波段原始資料，並標明雲頂高度屬估計值。解像度、色階對應及十分鐘的時間間隔，仍會限制風眼量測的精確度；雲的移動與衛星視角亦會造成差異。GIBS 會在下載圖磚尚未齊全時就公布觀測時刻，因此地球同步產品使用至少六十分鐘前的影像，每日產品則使用至少一天前的影像。應把觀測視為證據、模式欄位視為預報。影像由 NASA GIBS 提供；向日葵來自 JMA，GOES 來自 NOAA，MODIS／VIIRS 來自 NASA。',
    },
  },
  radar: {
    en: {
      title: 'Radar',
      group: 'radar',
      what:
        'This layer shows observed weather radar: the rainfall rate measured by national radar networks, not a model forecast. RainViewer is a composite of many national networks and gives a basin-wide overview. The HKO and JMA products are official single-network radars with higher resolution and shorter update intervals, and are offered only where their footprints cover the map. Radar sees precipitation at a few kilometres above the ground; it does not see cloud, and it cannot see through mountains.',
      when:
        'Use radar when a storm or its rainbands are near land and you need to know where rain is actually falling now. It is the best short-range check on the position of the eyewall and the spiral bands as a cyclone approaches the coast. Use RainViewer to follow the broad pattern across the basin, and switch to HKO or JMA when the map is inside their footprints. Radar is an observation, so it answers what has happened, not what will happen; compare it with the model rain and satellite fields for the forecast.',
      lookFor:
        'Look for the ring of heaviest echoes around the centre and for bands that spiral inward. A closed, symmetric eyewall is a sign of an organised storm; an open or displaced eyewall may mean shear, a tilted vortex or a centre that is not where the cloud suggests. Over land, check the upwind slopes: orographic lift can produce heavy rain well away from the centre. HKO and JMA are labelled in mm/h; RainViewer is qualitative because its composite mixes networks. The source and frame time are the precise facts.',
      caveat:
        'Radar coverage is local and incomplete over the open ocean. The composite mixes networks with different resolutions, cadences and quality control, and its public API is limited to zoom 7. On RainViewer, shaded areas have no radar coverage; they are not areas without rain. HKO\u2019s rectangular image also shades the corners outside its circular 64/128/256 km range for the same reason. HKO imagery is used under its non-commercial terms and carries its disclaimer; RainViewer is an aggregated composite, not an official single-network product. Beam blockage, clutter and the height of the radar beam all affect what is seen, and rainfall at 2–3 km is not the same as rainfall at the ground.',
    },
    'zh-Hant': {
      title: '雷達',
      group: 'radar',
      what:
        '此圖層顯示實際天氣雷達觀測，即各國雷達網絡測得的降雨率，而非模式預報。RainViewer 是多個國家網絡的合成圖，提供全盆地概覽；香港天文台與日本氣象廳產品則是官方單一網絡雷達，解像度較高、更新較密，只在地圖落入其覆蓋範圍時提供。雷達觀測的是離地數公里的降水，不會看見雲，也無法穿透山脈。',
      when:
        '當風暴或其雨帶接近陸地，而你需要知道此刻實際降雨位置時，應使用雷達。它是氣旋逼近海岸時，檢查眼牆及螺旋雨帶位置的最佳短時間工具。RainViewer 適合追蹤全盆地的整體型態；地圖進入香港或日本覆蓋範圍時，則可切換至當地官方產品。雷達是觀測，回答的是已經發生的事，而非將會發生的事；預報仍需配合模式降雨及衛星欄位判讀。',
      lookFor:
        '尋找中心周圍最強的回波環，以及向內捲入的雨帶。閉合而對稱的眼牆表示風暴組織良好；眼牆缺口或偏離中心，可能代表切變、渦旋傾斜，或中心並不在雲區所示的位置。陸地上應檢查迎風坡：地形抬升可在遠離中心處造成豪雨。香港天文台及日本氣象廳以毫米／小時標示；RainViewer 為定性色階，因為其合成圖混合多個網絡。來源與影格時間才是精確事實。',
      caveat:
        '雷達覆蓋是局部的，開闊海洋上並不完整。合成圖混合了不同解像度、更新頻率及品質控制的網絡，其公開 API 最高只到 zoom 7。RainViewer 圖上的陰影範圍表示沒有雷達覆蓋，而不是沒有降雨；香港天文台長方形影像的四角，同樣會在其 64、128 或 256 公里圓形範圍以外加上陰影。香港天文台影像按非商業條款使用，並須展示其免責聲明；RainViewer 是聚合合成圖，並非單一官方網絡產品。波束遮擋、地物雜波及雷達波束高度都會影響所見，而 2 至 3 公里高度的降雨亦不等於地面降雨。',
    },
  },
}

/** The Chinese long-form source for each article, rendered instead of the short fields. */
const ARTICLE_BODIES: Record<string, string> = {
  wind: windMarkdown,
  steering: steeringMarkdown,
  height: heightMarkdown,
  shear: shearMarkdown,
  sst: sstMarkdown,
  pressure: pressureMarkdown,
  rain: rainMarkdown,
  temperature: temperatureMarkdown,
  humidity: humidityMarkdown,
  verticalMotion: verticalMotionMarkdown,
  cloud: cloudMarkdown,
  probability: probabilityMarkdown,
  satellite: satelliteMarkdown,
  radar: radarMarkdown,
}

/**
 * How to read the steering lines, in one place.
 *
 * Appended to the three steering articles rather than written into each. The lines carry
 * two encodings that nothing about their appearance reveals on its own -- a dash density
 * that means speed, and a dash that travels, which means direction -- so a reader who has
 * not been told is looking at a pattern rather than at a measurement. Each band would also
 * drift from the other two on its own if the explanation lived in three copies of it.
 *
 * It has to admit the quantisation. The bands are four fixed speeds, not a gradient, and
 * the travel rate is exaggerated far past real time -- the steering flow crosses a 1400 km
 * line in about a minute, which reads as a rendering fault rather than as motion. Saying so
 * keeps the comparison between lines honest while making clear the movement itself is not
 * to scale.
 */
const STEERING_FLOW_NOTE: Record<Language, string> = {
  en:
    'The lines are streamlines of the wind in this band, with the selected cyclone\u2019s own ' +
    'circulation taken out, so what is drawn is the flow around the storm rather than the storm. ' +
    'The dashes travel along each line, which is the direction the wind is going; watch which ' +
    'way they run. The small arrows on the lines are fixed and point the same way, so the ' +
    'direction is still readable in a screenshot or with reduced motion. Everything here is ' +
    'that one field: the lines follow the wind, the colour is the wind\u2019s speed, and the ' +
    'shading behind is the same wind again, so bright water under a set of dashes is water the ' +
    'dashes are going through. They are packed closer where the flow is faster, in four fixed ' +
    'bands rather than a continuous scale, and the movement is exaggerated well beyond real ' +
    'time. There is a gap around the cyclone itself, because inside that radius the wind has ' +
    'had the storm\u2019s own spin taken out of it and what is left is not a steering flow. And ' +
    'the ridge is a feature of the height field at the band\u2019s upper level (700, 500 or ' +
    '300 hPa), while these lines are the band mean: near a ridge the two do not always agree, ' +
    'and where they do not, the wind is the one that is telling you where the air is going.',
  'zh-Hant':
    '這些線是該氣層風場的流線，並已扣除所選氣旋本身的環流，所以畫出來的是氣旋周圍的流，而不是氣旋本身。' +
    '虛線沿著每條線移動，那就是風吹去的方向；留意它們往哪邊跑。線上的小箭頭固定不動，指向同一方向，' +
    '所以靜態截圖或減少動態模式下仍可讀出流向。這裡所有東西都來自同一個場：線沿著風，' +
    '顏色是風速，背後的底色也是同一陣風，所以虛線下方明亮的海水，就是虛線正要經過的海水。流速較快處線條較密，' +
    '速度分為四個固定區段而非連續刻度，移動速度亦遠超真實時間。氣旋周圍留有空白，因為在該半徑內，' +
    '風裡已扣除氣旋本身的旋轉，餘下的並非引導氣流。另請注意：脊是該氣層上層高度場（700、500 或 300 百帕）的特徵，' +
    '而這些線是氣層平均；在脊附近兩者未必一致，不一致時，風才是那個告訴你空氣往哪裡去的。',
}

/**
 * Which article a published field key resolves to.
 *
 * The keys above are articles rather than fields, and the fields a run actually publishes
 * are neither: `msl`, `gh500`, `t850`, `q850`, `shear200to850`, `prate`, `tcc` and a dozen
 * more (`pipeline/archive.py`). The lookup used to be an exact key with two hand-written
 * aliases, so it resolved for `wind`, `sst` and the three steering composites and nothing
 * else -- every height, temperature, humidity, shear, rain and cloud layer, and mean sea
 * level pressure, whose article was filed under the name `pressure` rather than the field
 * that is published. The icon beside the layer name opened nothing for most of the layer
 * menu, which reads as a broken feature rather than an absent one.
 *
 * Patterns rather than a hand-written entry per level, because the levels come from the
 * model and a fixed table would go stale the next time one is added. Ordered and anchored
 * rather than loose prefixes, because `t` is a temperature level and `tcc` is total cloud
 * cover, and a prefix rule that matched either would hand a reader the wrong explanation.
 */
const LAYER_KEY_RULES: readonly (readonly [RegExp, string])[] = [
  [/^msl$/, 'pressure'],
  [/^gh\d+$/, 'height'],
  [/^q\d+$/, 'humidity'],
  [/^tcw$/, 'humidity'],
  [/^shear\d+to\d+$/, 'shear'],
  [/^div(?:150|200|250|850)$/, 'outflow'],
  [/^(?:prate|tp|cp|tp6h|cp6h)$/, 'rain'],
  [/^(?:tcc|lcc|mcc|hcc)$/, 'cloud'],
  [/^t\d+$/, 'temperature'],
  [/^(?:2t|skt)$/, 'temperature'],
  [/^2d$/, 'humidity'],
  [/^(?:10|100)[uv]$/, 'wind'],
  [/^wind\d*$/, 'wind'],
  [/^w\d+$/, 'verticalMotion'],
  [/^steer_/, 'steering'],
  [/^storm-probability$/, 'probability'],
  [/^sat:/, 'satellite'],
  [/^radar:/, 'radar'],
]

/**
 * The article key a layer key resolves to, or '' when it resolves to nothing.
 *
 * An article key first, so a key that is already one is never re-matched by a rule and
 * cannot be shadowed by a pattern that happens to fit it.
 */
const resolveLayerKey = (layerKey: string): string => {
  if (layerKey in LAYER_ARTICLES) return layerKey
  for (const [match, article] of LAYER_KEY_RULES) {
    if (match.test(layerKey)) return article
  }
  return ''
}

/** Whether a selectable layer has an article, which is what the topic list is built from. */
export const hasLayerArticle = (layerKey: string): boolean => resolveLayerKey(layerKey) !== ''

/**
 * The article key a layer key resolves to, or '' when it has none.
 *
 * Exported because the topic list needs the same answer the lookup gives: the menu is built
 * from article keys, and the layer on screen selects one of them, so anything that resolved
 * them separately would eventually disagree with the article actually shown.
 */
export const layerArticleKey = (layerKey: string): string => resolveLayerKey(layerKey)

/** Every article key this module can resolve to, for the topic list. */
export const LAYER_ARTICLE_KEYS: readonly string[] = Object.keys(LAYER_ARTICLES)

/**
 * One short sentence per layer family for the picker's hover card.
 *
 * The article's `what` and `when` paragraphs are written to be read at leisure; the
 * picker has room for a glance. These summaries answer the two questions a reader has
 * while choosing a layer: what it is, and when it is worth opening.
 */
const FAMILY_HOVER_SUMMARIES: Record<string, Record<Language, string>> = {
  wind: {
    en: "The 10 m surface wind field shows the storm's strength and the area exposed to gale-force winds. Read it first for any storm.",
    'zh-Hant': '海面 10 米風場，顯示風暴強度與受烈風影響的範圍。任何風暴都應先看此層。',
  },
  steering: {
    en: "The environmental flow left after removing the storm's own circulation shows where it will be steered. Pick the band that matches the vortex depth.",
    'zh-Hant': '已扣除風暴自身環流的引導氣流，顯示風暴將被帶往哪裡。選擇與渦旋深度相符的氣層。',
  },
  height: {
    en: 'Geopotential height at the selected level; its ridges and troughs steer the storm. Start with 500 hPa when judging a track.',
    'zh-Hant': '各氣壓面的位勢高度，脊與槽決定引導氣流。預報路徑時先看 500 百帕。',
  },
  shear: {
    en: 'The difference between upper- and lower-level winds shows whether the storm can stay vertically coherent. Most useful for a new or reorganising system.',
    'zh-Hant': '高低層風的差異，反映風暴能否維持垂直結構。新形成或重整中的系統尤其適用。',
  },
  outflow: {
    en: 'Signed divergence and streamlines at one level: upper outflow aloft (200 hPa default), low-level inflow at 850 hPa. Arrows point downstream; watch whether the exhaust is open and symmetric.',
    'zh-Hant': '單一氣壓面的帶正負號輻散與流線：高層外流（預設 200 百帕）及 850 百帕低層入流。箭頭指向流向；留意排氣通道是否開放及對稱。',
  },
  sst: {
    en: 'Sea surface temperature is the energy source for intensification. Check it when a system is forming, reorganising or forecast to strengthen.',
    'zh-Hant': '海面水溫，是風暴增強的能量來源。系統形成、重整或預期增強時應檢查。',
  },
  pressure: {
    en: 'The mean sea level pressure field locates the centre and shows whether a storm is deepening or filling.',
    'zh-Hant': '海平面氣壓場，用於定位中心及判斷風暴加深或填塞。',
  },
  rain: {
    en: 'Accumulated rainfall over the selected period, total or convective. Most useful as a storm approaches land or makes landfall.',
    'zh-Hant': '所選時段的累積降雨，包括總雨量與對流雨。風暴接近陸地或登陸時最有用。',
  },
  temperature: {
    en: 'Air temperature at the selected level or surface, used to judge warm-core depth and cold-air intrusions.',
    'zh-Hant': '所選高度或地面的氣溫，用於評估暖心深度及冷空氣入侵。',
  },
  humidity: {
    en: 'Specific humidity, column water or dewpoint; it shows whether the storm can sustain convection. Check it during genesis, intensification or dry-air intrusion.',
    'zh-Hant': '所選氣壓面的濕度或整層水氣，反映風暴能否維持對流。生成、增強或接近乾空氣時查看。',
  },
  verticalMotion: {
    en: 'Vertical velocity at the selected level, used to diagnose whether a storm is organising or weakening and where the active rainbands are.',
    'zh-Hant': '所選氣壓面的垂直速度，用於判斷風暴正在組織還是減弱，以及定位活躍雨帶。',
  },
  cloud: {
    en: 'Total cloud cover and its low, middle and high components, used to find the eye, central dense overcast and spiral bands.',
    'zh-Hant': '總雲量及其高低層組成，用於辨識風眼、中心密集雲區及螺旋雨帶。',
  },
  probability: {
    en: 'The chance that an ensemble member takes the centre within 100 km of a place. Most useful when the deterministic track looks plausible but confidence is unclear.',
    'zh-Hant': '集合成員經過某地 100 公里範圍的概率。決定性路徑信心不明時尤其有用。',
  },
  satellite: {
    en: 'Real-time satellite imagery for following structure day and night. Most useful when an eye is forming, clearing or filling.',
    'zh-Hant': '實時衛星影像，用於日夜追蹤風暴結構。風眼形成、清空或填塞時最有用。',
  },
  radar: {
    en: 'Observed radar rainfall, not a model forecast. Use it to confirm where rain is actually falling as a storm or its bands near land.',
    'zh-Hant': '實際雷達降雨觀測，而非模式預報。風暴或雨帶接近陸地時用來確認雨區。',
  },
  'forecast-tracks': {
    en: 'Compare the AIFS path with traditional NWP and official tracks side by side. The same layer can draw one source’s 10-minute gale area, with its forecast envelope, when that source publishes wind radii.',
    'zh-Hant': '把 AIFS 與各傳統數值預報及官方機構的路徑並列比較；同一圖層亦可顯示單一來源的 10 分鐘烈風圈及其預報範圍（如該來源提供風半徑）。',
  },
}

/**
 * The short hover sentence for a picker layer, in the reader's language.
 *
 * Field keys resolve through the same rules as the articles, so every temperature level
 * shares the temperature summary and every satellite product shares the satellite one.
 * Forecast tracks are not an article, so they answer to their own key.
 */
export const layerHoverSummary = (layerKey: string, language: Language): string => {
  const exact = LAYER_HOVER_SUMMARIES[layerKey]
  if (exact) return exact[language]
  const resolved = resolveLayerKey(layerKey)
  return FAMILY_HOVER_SUMMARIES[resolved || layerKey]?.[language] ?? ''
}

/** The shared introduction for a layer family, shown above the article-specific text. */
export const layerGroupIntro = (group: LayerGroupKey, language: Language): string =>
  LAYER_GROUPS.find((entry) => entry.key === group)?.intro[language] ?? ''

/**
 * The article for a layer, if there is one.
 *
 * Resolves the field key to an article key first, then returns that article. The steering
 * bands get the shared line-reading note appended to `lookFor`, because the note describes
 * an encoding common to all three and has no meaning on the other layers.
 */
export const layerArticle = (
  layerKey: string,
  language: Language,
): LayerArticle | undefined => {
  const resolved = resolveLayerKey(layerKey)
  if (!resolved) return undefined
  const article = LAYER_ARTICLES[resolved]?.[language]
  if (!article) return undefined
  const body = language === 'zh-Hant' ? ARTICLE_BODIES[resolved] : undefined
  const withBody = body ? { ...article, body } : article
  if (resolved !== 'steering') return withBody
  return {
    ...withBody,
    lookFor: `${article.lookFor} ${STEERING_FLOW_NOTE[language]}`,
  }
}
