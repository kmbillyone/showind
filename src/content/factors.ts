import type { Language } from '../lib/i18n'

/**
 * The 解說 behind each factor: what it is, what to look for, and which map layer it came from.
 *
 * Kept out of the i18n dictionary on purpose. That file is a flat map of key to string and is
 * already several hundred lines; prose of this length inside it would be unreviewable, and a
 * diff on a paragraph inside a hundred-key object tells a reader nothing about what changed.
 * Here each factor is a named record and a diff shows the sentence that moved.
 *
 * Every figure quoted here is the one the pipeline actually uses, and the layer named is the
 * one the factor reads. Where the wording is a display band rather than a sourced threshold,
 * it says so — a reader who cannot tell a measured number from a chosen one will believe both
 * equally, which is the failure this project has been trying to avoid all along.
 */
export interface FactorArticle {
  /** The factor's name in the reader's language. */
  title: string
  /** What this is, and why a cyclone cares about it. */
  what: string
  /** What to look for on the advisory, and which direction favours what. */
  lookFor: string
  /** The map layer this factor's measurement was read from. */
  layer: string
  /** What that layer shows, so the reader can read it rather than just open it. */
  layerNote: string
  /** Where the wording is a choice rather than a measurement. */
  caveat?: string
}

export const FACTOR_ARTICLES: Record<string, Record<Language, FactorArticle>> = {
  shear: {
    en: {
      title: 'Vertical wind shear',
      what: 'The difference in wind between the top and the bottom of the atmosphere — here between 200 and 850 hPa, averaged over the 200–800 km annulus around the centre after the storm’s own circulation has been removed. A cyclone is a rotating column of air. Wind that changes quickly with height tilts that column, and a tilted vortex spills its own energy away instead of concentrating it. Shear is that tilt, measured.',
      lookFor: 'Low shear favours a cyclone that stays tight and can deepen. High shear favours one being pulled apart. Below about 7.7 m/s is the bottom of the Dvorak shear categories; above 25.7 m/s the top.',
      layer: 'shear200to850',
      layerNote:
        'Shaded where the 200–850 hPa environmental wind difference is small, and where it is large. The bands are the two ends of the Dvorak range, which is what the measurement is calibrated against.',
    },
    'zh-Hant': {
      title: '垂直風切變',
      what: '大氣上下兩層之間的風速差——本項目量度的是200至850 hPa之間，先移除氣旋自身環流，再取中心周圍200至800公里環狀範圍的平均。熱帶氣旋是一根旋轉的空氣柱。風速隨高度急增，會令這根柱傾斜；傾斜的旋轉系統會把自身的能量散逸掉，而不是集中起來。垂直風切變量度的就是這個傾斜程度。',
      lookFor: '風切偏弱，有利氣旋維持緊密結構並增強；風切偏強，則容易被扯散。低於約7.7 m/s屬Dvorak風切分類的下限，高於25.7 m/s屬上限。',
      layer: 'shear200to850',
      layerNote:
        '圖中陰影較深處，是200至850 hPa環境風速差較小的範圍；較淺處則是較大。這兩條界線是Dvorak分類的上下限，亦是本量度的依據。',
      caveat: '「偏低、中等、偏強」三個字眼是顯示用的分界，不是源自文獻的門檻。',
    },
  },
  sea: {
    en: {
      title: 'Sea surface temperature',
      what: 'The temperature of the sea under the cyclone. A tropical cyclone draws its energy from the sea, and the rate of transfer rises steeply with temperature. Below about 26.5 °C there is little surplus to draw on, so a cyclone can only slow down or weaken — it cannot build.',
      lookFor: 'Warm water above 26.5 °C gives a cyclone something to intensify with. The figure is the sea surface under the centre, which is where the energy is taken from.',
      layer: 'sst',
      layerNote:
        'Sea surface temperature across the basin. Ocean basins and currents make it uneven, and a patch of cooler water is one reason a cyclone weakens without any change around it.',
      caveat: 'The sea temperature is necessary, not sufficient. Plenty of cyclones sit over warm water and do nothing.',
    },
    'zh-Hant': {
      title: '海面溫度',
      what: '氣旋下方海水的溫度。熱帶氣旋的能量來自海洋，而能量傳遞的速率隨水溫上升而急增。低於約26.5 °C時可供抽取的能量有限，氣旋只能減慢或減弱，無法增強。',
      lookFor: '水溫高於26.5 °C，氣旋才有「本錢」增強。圖上的數值是氣旋中心正下方的海溫，也就是能量被抽取的位置。',
      layer: 'sst',
      layerNote:
        '整個海域的海面溫度。海盆與洋流令分佈不均；局部較冷的水域，正是氣旋在周圍環境不變的情況下轉弱的原因之一。',
      caveat: '海溫是必要條件，不是充分條件。不少氣旋身處暖水之上，最後卻沒有發展。',
    },
  },
  ridge: {
    en: {
      title: 'Subtropical ridge',
      what: 'A belt of high pressure that normally sits over the western Pacific and steers cyclones westward. Where it lies and which way it runs decides where a cyclone goes more often than anything else in the forecast.',
      lookFor: 'A ridge to the north or west of the cyclone pushes it south or east. A ridge to the south, which happens when the subtropical high is further north than usual, lets it travel further west. A ridge that breaks apart leaves the field weak and the cyclone steering itself.',
      layer: 'gh500',
      layerNote:
        'Geopotential height at 500 hPa. The red anomaly band shows the ridge body; the orange dotted line is the subtropical ridge boundary, where the tropical easterlies turn into the westerlies, not the height crest. The heavier 5880 gpm contour marks its southern edge.',
      caveat:
        'Strength here is a display band from the measured height anomaly, not a sourced threshold.',
    },
    'zh-Hant': {
      title: '副熱帶高壓',
      what: '一道通常橫亙西北太平洋、把熱帶氣旋引導向西的高壓帶。它的位置與走向，對氣旋路徑的影響，往往比預報中其他任何因素都大。',
      lookFor: '副高在氣旋以北或以西，會把它推向南或東；副高偏南（這是副熱帶高壓比慣常更偏北的情況），氣旋便可較一路向西。副高一旦斷裂，氣流場轉弱，氣旋便近乎「靠自己走」。',
      layer: 'gh500',
      layerNote:
        '500 hPa 的位勢高度。紅色距平帶顯示副高主體；橙色點線是副高邊界（東風轉西風的位置），並非高度脊頂；加粗的 5880 位勢米等值線標示其南緣。',
      caveat: '此處的「強、中等、弱」是按實測高度距平劃分的顯示分界，並非源自文獻的門檻。',
    },
  },
  warm_core: {
    en: {
      title: 'Warm core',
      what: 'How far up the atmosphere the centre is warmer than the air around it. The engine of a tropical cyclone is warm air rising and condensing in the middle, not rain falling from the top; a core that reaches high into the atmosphere is a storm with the structure to concentrate that rise.',
      lookFor: 'A core reaching 300 hPa or higher is what is conventionally called a deep one. This is measured by walking up from the surface until the centre stops being warmer than its surroundings, so it is a depth and not an intensity.',
      layer: '',
      layerNote:
        'There is no single map layer for this one. It is a comparison against the ring of air around the centre at six or more levels at once, so no single field shows it. The temperature fields at 925, 700, 500, 300, 250, 200, 150 and 100 hPa together are what it is read from.',
      caveat:
        'When it reads 100 hPa it means the core extends beyond the highest level the model reports, so the true top is unknown rather than measured at 100.',
    },
    'zh-Hant': {
      title: '暖核',
      what: '氣旋中心的暖空氣向上伸得多高，仍然比周圍空氣暖。熱帶氣旋的引擎，是中間暖空氣上升並凝結，而不是由上而下降雨；暖核伸得越高，系統越有結構把這種上升集中起來。',
      lookFor: '暖核上升至300 hPa或以上，慣常便稱為「深」。這項量度由地面逐層向上，直到中心不再比周圍暖為止，因此量的是深度，不是強度。',
      layer: '',
      layerNote:
        '這一項沒有單一地圖圖層。它是把中心與周圍環狀空氣在六個或以上的層面逐一比較得出，沒有任何單一場量能顯示。實際讀取的是925、700、500、300、250、200、150及100 hPa的溫度場。',
      caveat: '若讀數是100 hPa，代表暖核已伸越模式所提供的最高層次，真正的頂部是未知，而非量得在100 hPa。',
    },
  },
  moisture: {
    en: {
      title: 'Low-level inflow',
      what: 'How much water vapour the air near the surface carries into the centre. A cyclone needs fuel, and this is the fuel supply. The measurement is specific humidity at 925 hPa — the amount of water per kilogram of air, which is why it is in grams per kilogram rather than a percentage.',
      lookFor: 'Moist inflow feeds the rainfall and, more importantly, keeps the mid-levels humid enough for the engine to run. Dry air aloft is a separate factor and is reported separately.',
      layer: 'q925',
      layerNote: 'Specific humidity at 925 hPa. Higher values mean more water carried into the storm per kilogram of air.',
    },
    'zh-Hant': {
      title: '低層水氣',
      what: '近地面空氣攜帶多少水蒸氣進入氣旋中心。氣旋需要燃料，這就是燃料的供應量。量度的是925 hPa的比濕，即每公斤空氣所含的水量，所以單位是克／公斤而不是百分比。',
      lookFor: '水氣充沛有助維持降雨，更重要的是讓中層保持濕潤，使引擎得以持續運作。高層乾空氣是另一項因素，會分開呈報。',
      layer: 'q925',
      layerNote: '925 hPa的比濕。數值愈高，代表每公斤空氣帶進氣旋的水份愈多。',
    },
  },
  outflow: {
    en: {
      title: 'Upper-level divergence',
      what: 'How fast the air is spreading apart at the top of the storm, 250 hPa. Rising air has to go somewhere: a cyclone with strong divergence aloft keeps drawing more in at the bottom, and that is the circulation that carries the heat away.',
      lookFor: 'Marked divergence at 250 hPa helps a cyclone intensify. Air coming *in* at the top — negative divergence — is the opposite and cuts the engine off.',
      layer: '',
      layerNote:
        'Divergence at 250 hPa. Shaded where the air is spreading apart. This one is sampled at the centre rather than over a disc, so it reads as a single point and is noisier than the factors averaged over an area.',
    },
    'zh-Hant': {
      title: '高空輻散',
      what: '在風暴頂部（250 hPa）空氣散開的速率。上升的空氣總要有去處：氣旋若能在高層維持輻散，底部便會吸進更多，而這個環流正是把熱帶走的方式。',
      lookFor: '250 hPa輻散顯著，有利增強。若空氣由頂部「湧入」——散度為負、輻散反向——作用正好相反，相當於把引擎關掉。',
      layer: '',
      layerNote:
        '250 hPa的水平散度，陰影較深處為空氣散開的範圍。此項取樣自中心一點，而非範圍平均，因此比那些取平均的因素要來得雜。',
    },
  },
  ascent: {
    en: {
      title: 'Ascent',
      what: 'How hard the air is rising at 700 hPa, in the middle of the storm. Ascent is what a tropical cyclone is for: warm moist air rises in the core, condenses, and releases heat that drives the next round of rising.',
      lookFor: 'Strong ascent, shown as a negative vertical velocity, means the engine is running. Subsidence — the air sinking — is the opposite and suppresses development.',
      layer: 'w700',
      layerNote:
        'Vertical velocity at 700 hPa, in pascals per second. Negative means rising. The scale is very small in absolute terms: a few pascals per second is a strong updraught for a tropical cyclone.',
    },
    'zh-Hant': {
      title: '上升運動',
      what: '在風暴中部（700 hPa）空氣上升的強度。上升運動正是熱帶氣旋存在的意義：暖濕空氣在中心上升、凝結，釋放的熱量又推動下一輪上升。',
      lookFor: '上升運動顯著（垂直速度為負）代表引擎正在運作。下沉（空氣下降）則相反，會抑制發展。',
      layer: 'w700',
      layerNote:
        '700 hPa的垂直速度，單位是帕／秒，負值代表上升。絕對數值很小：對熱帶氣旋而言，每秒幾帕已算強上升。',
    },
  },
  dry_air: {
    en: {
      title: 'Mid-level dryness',
      what: 'How dry the air is at 700 hPa. Dry air in the middle of a storm does two things: it lowers the humidity of the rising core, so less heat is released, and entrained into the circulation it evaporates, which cools it further.',
      lookFor: 'Humid mid-levels favour intensification. Dry air aloft suppresses it — which is why this is reported as a separate factor from low-level inflow rather than folded into a single measure of moisture.',
      layer: 'q700',
      layerNote: 'Specific humidity at 700 hPa. The advisory reports this as relative humidity, which is the same air expressed against how much it could hold at that temperature.',
    },
    'zh-Hant': {
      title: '中層乾空氣',
      what: '700 hPa處空氣有多乾。風暴中層的乾空氣有兩重作用：降低上升氣柱的濕度，使釋放的熱量減少；若被捲入環流，還會因蒸發而進一步冷卻氣柱。',
      lookFor: '中層潮濕有利增強。高層乾空氣會抑制發展——這正是它與低層水氣分開呈報、而不併成單一「水氣」指標的原因。',
      layer: 'q700',
      layerNote:
        '700 hPa的比濕。公報以相對濕度呈報，那是同一團空氣以「在該溫度下最多能容納多少」為分母的表達方式。',
    },
  },
  beta_drift: {
    en: {
      title: 'Beta drift',
      what: 'The poleward-and-westward push a cyclone gets from the Earth rotating underneath it. Air thrown outward near the surface is deflected to the right in the northern hemisphere, and conserving that momentum tilts the whole circulation poleward. It is a small effect on its own and it never stops.',
      lookFor: 'This factor matters only when the steering flow is weak. With a firm steering flow the environment overrules beta drift; with a weak one the cyclone drifts on its own, north-west in the northern hemisphere and south-east in the southern.',
      layer: 'gh500',
      layerNote:
        'The steering flow comes from 500 hPa. Where the height contours are widely spaced the flow is weak and beta drift shows; where they are close together it is being overruled.',
      caveat:
        'The threshold is 5 m/s of steering flow, from Kim et al. (2016) on when beta drift is typically secondary.',
    },
    'zh-Hant': {
      title: '偏西向北偏移（Beta drift）',
      what: '地球在氣旋下方自轉，賦予它一股偏北（南半球為偏南）兼偏西的推力。近地面向外拋出的空氣在北半球被偏轉向右，守恆角動量令整個環流傾向上北。這項效應本身很小，而且從不停歇。',
      lookFor: '只有在引導氣流微弱時，這一項才有意義。引導氣流強時，環境會壓過它；引導氣流弱時，氣旋便近乎「靠自己走」——北半球偏西北，南半球偏東南。',
      layer: 'gh500',
      layerNote:
        '引導氣流取自500 hPa。等高線稀疏處氣流弱，偏西向北偏移便浮現；等高線密集處則表示環境主導。',
      caveat: '5 m/s的引導氣流門檻，源自Kim等人（2016）對偏西向北偏移何時屬次要因素的研究。',
    },
  },
  size: {
    en: {
      title: 'Size',
      what: 'How much of the sea the 34 knot winds cover, measured outward from the centre in thirty-six directions and averaged. This is the number a forecaster quotes and a reader can look up against the official page, so it is worth stating in the same terms.',
      lookFor: 'Size is worth knowing for its own sake: a broad system brings squally weather much further from the centre than a compact one, and a track line cannot show that. It says nothing about strength.',
      layer: '10u',
      layerNote:
        'The 10 m wind field this is measured from. The figure is the radius at which the wind drops below 34 kt, which on a 0.25° grid is an area only a few cells across.',
      caveat:
        'The three bands are quartiles of twelve measured cases, not a published scale. A core this small is better read as the centre is quiet and the winds begin a grid cell or two out.',
    },
    'zh-Hant': {
      title: '規模',
      what: '34節風覆蓋了多大範圍的海域，由中心向三十六個方向量度後取平均。這是預報員會引用、讀者亦能在官方頁面核對的數字，所以沿用同一套說法。',
      lookFor: '規模本身就有價值：廣大的系統會把狂風驟雨帶到遠離中心之處，細小的系統則不會，而軌跡線畫不出這一點。規模與強弱無關。',
      layer: '10u',
      layerNote:
        '本項量度所用的10米風場。數值是風速降至34節以下的半徑；在0.25°網格上，這個範圍往往只有幾個格點。',
      caveat:
        '三個級別是十二個實測個案的四分位數，並非官方分級。規模很細時，更恰當的讀法是「中心附近風弱，風力由一兩個格點外開始」。',
    },
  },
}

export const factorArticle = (
  id: string,
  language: Language,
): FactorArticle | undefined => FACTOR_ARTICLES[id]?.[language]