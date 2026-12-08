import type { Language } from '../lib/i18n'

/**
 * Per-layer hover sentences, keyed by the layer key the menu selects.
 *
 * These are deliberately one glance rather than an article: what the layer shows, and
 * when it is worth opening. Keys not present here fall back to the family summary in
 * `layers.ts`, so a future model level still has something useful to say.
 */
export const LAYER_HOVER_SUMMARIES: Record<string, Record<Language, string>> = {
  "sat:himawari-ir": {
    en: "Shows cloud-top temperatures to reveal convection and storm structure day and night; the primary layer for tracking a cyclone's position, centre and intensity changes.",
    'zh-Hant': "以雲頂溫度顯示對流強弱與風暴結構，日夜皆可用，是追蹤熱帶氣旋位置、中心及強度變化的主要圖層。",
  },
  "sat:himawari-visible": {
    en: "Reveals low-level cloud lines and eyewall detail to help locate the low-level circulation centre, but only during daylight hours.",
    'zh-Hant': "可清楚顯示低層雲線與眼牆，有助判斷低層環流中心，但只限日間使用。",
  },
  "sat:himawari-airmass": {
    en: "Colour-codes dry air, moist air and upper-level flow; useful for spotting dry-air intrusion and environmental conditions that point to weakening or extratropical transition.",
    'zh-Hant': "以顏色區分乾空氣、暖濕空氣及高層氣流，適合分析氣旋周圍的乾空氣入侵及環境條件，例如判斷減弱或溫帶氣旋化的跡象。",
  },
  "sat:goes-east-geocolor": {
    en: "Near-natural-colour daytime imagery over the eastern Pacific and Atlantic; good for viewing the overall cloud pattern of cyclones in those basins.",
    'zh-Hant': "提供接近真實色彩的日間影像，覆蓋東太平洋及大西洋，適合觀察這些海域熱帶氣旋的整體雲系外觀。",
  },
  "sat:goes-east-ir": {
    en: "Infrared view of convection over the eastern Pacific and Atlantic, day and night; suited to tracking hurricane development and intensity there.",
    'zh-Hant': "以紅外線顯示東太平洋及大西洋的對流強度，日夜皆可用，適合追蹤這些海域颶風的發展與強度。",
  },
  "sat:goes-west-geocolor": {
    en: "Daytime true-colour imagery from the central to eastern Pacific; useful for viewing cloud structure of storms near Hawaii and in the eastern Pacific.",
    'zh-Hant': "提供中太平洋至東太平洋的日間真彩影像，適合觀察夏威夷附近及東太平洋颶風的雲系結構。",
  },
  "sat:goes-west-ir": {
    en: "Infrared monitoring of convection over the central to eastern Pacific, day and night; suited to cyclones crossing the dateline or approaching Hawaii.",
    'zh-Hant': "以紅外線監測中太平洋至東太平洋的對流，日夜皆可用，適合追蹤跨越國際換日線或靠近夏威夷的氣旋。",
  },
  "sat:modis-terra-truecolor": {
    en: "A once-daily high-resolution true-colour image showing eye and cloud detail; best for review or confirming a cyclone's actual appearance, but not real-time.",
    'zh-Hant': "每日一次的高解析度真彩影像，可清楚看到風眼及雲系細節，適合事後回顧或確認氣旋的實際外觀，但非即時更新。",
  },
  "sat:viirs-noaa20-truecolor": {
    en: "High-resolution true-colour imagery from daily satellite passes, showing eye, rainbands and storm extent; best for detailed daytime inspection after a pass.",
    'zh-Hant': "每日經過時提供高解析度真彩影像，可清楚顯示風眼、雲帶及風暴範圍，適合日間在衛星過境後作細節檢視。",
  },
  "radar:best": {
    en: "Automatically picks the most suitable radar source for the area; the default layer for watching rainbands, eyewall and rain intensity once a cyclone nears land.",
    'zh-Hant': "自動選用涵蓋該地區最合適的雷達來源，氣旋接近陸地時作為觀察雨帶、眼牆及降雨強度的預設圖層。",
  },
  "radar:rainviewer-nwp": {
    en: "RainViewer's multi-country radar rainfall mosaic; useful for checking rainbands and rain distribution along coasts outside HKO and JMA radar coverage.",
    'zh-Hant': "RainViewer 整合多國雷達的降雨圖，適合在香港及日本雷達範圍以外的沿岸地區，查看氣旋的雨帶及降雨分布。",
  },
  "radar:jma-hrpn": {
    en: "JMA's high-resolution precipitation nowcast; relevant when a cyclone approaches Japan, the Ryukyu Islands and nearby waters, to follow rainbands and short-term rain changes.",
    'zh-Hant': "日本氣象廳的高解像度降水臨近預報，適合氣旋靠近日本、琉球群島及鄰近海域時，查看雨帶及短時降雨變化。",
  },
  "radar:hko-radar-256": {
    en: "Covers a 256 km radius, showing the cyclone's overall circulation and outer rainbands; best when it is within roughly 300 km of Hong Kong.",
    'zh-Hant': "涵蓋半徑約 256 公里，可看到氣旋的整體環流及外圍雨帶，適合氣旋進入香港約 300 公里範圍內時使用。",
  },
  "radar:hko-radar-128": {
    en: "Covers a 128 km radius with clearer rainband structure and strong convective cells; best as the cyclone closes in and its outer rainbands begin to affect Hong Kong.",
    'zh-Hant': "涵蓋半徑約 128 公里，能較清晰顯示雨帶結構及強對流區，適合氣旋逼近香港、外圍雨帶開始影響本港時使用。",
  },
  "radar:hko-radar-064": {
    en: "Covers a 64 km radius with the most detail, showing eyewall and eye features; best for short-term monitoring when the cyclone is very close to or making landfall near Hong Kong.",
    'zh-Hant': "涵蓋半徑約 64 公里，細節最多，可看到眼牆及風眼，適合氣旋非常接近或登陸香港附近時作短時監察。",
  },
  "shear200to850": {
    en: "Deep-layer vertical wind shear between 200 and 850 hPa, the main environmental control on intensity; low shear favours intensification, strong shear tilts and weakens the cyclone.",
    'zh-Hant': "顯示 200 至 850 百帕的深層垂直風切變，是影響氣旋強度的主要環境因素;切變小有利增強，切變大則會令氣旋傾斜、減弱。",
  },
  "shear200to500": {
    en: "Wind shear between 200 and 500 hPa in the mid-to-upper troposphere; checks whether the mid-level circulation and upper outflow stay aligned, especially when an upper-level trough approaches.",
    'zh-Hant': "顯示 200 至 500 百帕的中上層風切變，用來檢查中層環流與高層出流是否對齊，尤其適合高空槽接近時使用。",
  },
  "shear850to925": {
    en: "Low-level shear between 850 and 925 hPa; useful for shallow or newly forming systems and for the near-surface structure and rainband organisation before landfall.",
    'zh-Hant': "顯示 850 至 925 百帕的低層風切變，適合評估較淺薄或剛形成的系統，以及登陸前近地面的環流結構與雨帶組織。",
  },
  "q925": {
    en: "Specific humidity at 925 hPa (near the surface), showing the low-level moisture feeding the cyclone; useful for judging rainband and coastal rainfall potential.",
    'zh-Hant': "顯示 925 百帕(近地面)的比濕，反映流入氣旋的低層水氣供應，適合評估雨帶及近岸降雨潛力。",
  },
  "q700": {
    en: "Specific humidity at 700 hPa in the mid-troposphere; shows whether dry air is entering the core, since dry mid-levels suppress convection and can weaken or distort the cyclone.",
    'zh-Hant': "顯示 700 百帕的中層比濕，可看出乾空氣有否侵入氣旋核心;中層偏乾會抑制對流，令氣旋減弱或結構不對稱。",
  },
  "q500": {
    en: "Specific humidity at 500 hPa; used to judge whether dry air is wrapping in from the side and whether convection around the storm can be sustained.",
    'zh-Hant': "顯示 500 百帕的中高層比濕，用來判斷高空乾空氣是否從側面侵入，以及風暴外圍的對流能否持續。",
  },
  "tcw": {
    en: "Total water vapour in the whole atmospheric column, reflecting overall moisture supply and rainfall potential; highlights moist rainbands and areas wrapped by dry air.",
    'zh-Hant': "顯示整層大氣的水氣總量，反映氣旋的整體水氣供應及降雨潛力，可找出水氣充沛的雨帶或乾空氣包圍的區域。",
  },
  "t925": {
    en: "Air temperature at 925 hPa near the surface, showing low-level warm and cold air; useful for watching monsoon surges or cold air interacting with the cyclone.",
    'zh-Hant': "顯示 925 百帕(近地面)氣溫，可看出低層冷暖空氣分布，適合觀察冬季季候風或冷空氣與氣旋的互動。",
  },
  "t850": {
    en: "Air temperature at 850 hPa, commonly used to examine the warm core and warm or cold advection; helps judge whether a cyclone is starting extratropical transition.",
    'zh-Hant': "顯示 850 百帕氣溫，常用於分析暖心結構及冷暖平流，有助判斷氣旋是否開始變性為溫帶氣旋。",
  },
  "t700": {
    en: "Air temperature at 700 hPa, showing mid-level warm-core strength and warm stable layers that can suppress convection.",
    'zh-Hant': "顯示 700 百帕氣溫，可看出中層暖心強度及可能抑制對流的暖穩定層，幫助判斷對流是否容易發展。",
  },
  "2d": {
    en: "Dewpoint at 2 m, indicating near-surface moisture; useful around landfall to see whether moist air is ample or dry, cooler air is moving in.",
    'zh-Hant': "顯示 2 米露點，反映近地面空氣的濕度，適合在氣旋登陸前後判斷水氣是否充足，或有否乾冷空氣南下。",
  },
  "2t": {
    en: "Air temperature at 2 m, showing land-sea contrasts; useful for watching weakening after landfall and cold air meeting the cyclone.",
    'zh-Hant': "顯示 2 米氣溫，可看出陸地與海洋的冷暖對比，適合觀察登陸後減弱，以及冷空氣與氣旋相遇的情況。",
  },
  "sst": {
    en: "Sea surface temperature, the cyclone's main energy source; warm water supports intensification, while cool water or areas cooled by the storm's own mixing tend to weaken it.",
    'zh-Hant': "顯示海面溫度，是氣旋最主要的能量來源;暖水有利增強，冷水或被風暴攪動而降溫的海面則會令氣旋減弱。",
  },
  "w850": {
    en: "Vertical motion at 850 hPa, showing where low-level convergence and ascent occur; helps locate convective activity near the centre and in rainbands.",
    'zh-Hant': "顯示 850 百帕的垂直運動，反映低層輻合上升的位置，有助找出氣旋中心附近及雨帶的對流活動。",
  },
  "w700": {
    en: "Vertical motion at 700 hPa, representing mid-level ascent; used to identify areas of stronger rain and convection.",
    'zh-Hant': "顯示 700 百帕的垂直運動，代表中層上升氣流，用來判斷降雨及對流較強的區域。",
  },
  "w500": {
    en: "Vertical motion at 500 hPa, reflecting the strength of deep convective ascent; useful for checking how well the eyewall and rainbands are organised.",
    'zh-Hant': "顯示 500 百帕的垂直運動，反映深厚對流的上升強度，可用來檢視眼牆及雨帶的組織程度。",
  },
  "w300": {
    en: "Vertical motion at 300 hPa, representing upper-level ascent; helps show whether deep convection reaches the upper troposphere and how outflow is behaving.",
    'zh-Hant': "顯示 300 百帕的垂直運動，代表高層上升氣流，有助判斷深對流是否伸展至高空及高層出流的情況。",
  },
  "steer_lo": {
    en: "Mean wind over 850-700 hPa, the steering flow for shallow or weak cyclones; suited to tropical depressions and newly formed systems.",
    'zh-Hant': "顯示 850 至 700 百帕的平均風場，代表較淺薄或較弱的氣旋的引導氣流，適用於熱帶低壓或剛形成的系統。",
  },
  "steer_mid": {
    en: "Mean wind over 850-500 hPa, suited to moderate-strength cyclones for estimating their general direction and speed of motion.",
    'zh-Hant': "顯示 850 至 500 百帕的平均風場，適合中等強度的氣旋，用來預測其大致移動方向及速度。",
  },
  "steer_deep": {
    en: "Mean wind over 850-200 hPa, the steering flow for deep, strong cyclones such as typhoons; the main reference for forecasting the track of intense storms.",
    'zh-Hant': "顯示 850 至 200 百帕的平均風場，代表深厚而強的氣旋(如颱風)的引導氣流，是預測強颱風路徑的主要參考。",
  },
  "gh850": {
    en: "Geopotential height at 850 hPa, showing the monsoon trough, low-level circulations and the northeast monsoon; helps read the low-level flow around the cyclone.",
    'zh-Hant': "顯示 850 百帕位勢高度，可看出低層季風槽、環流及東北季候風，有助判斷氣旋周邊的低層氣流。",
  },
  "gh700": {
    en: "Geopotential height at 700 hPa, showing lower-to-mid level ridges and troughs; a useful backdrop for the steering of shallower cyclones.",
    'zh-Hant': "顯示 700 百帕位勢高度，反映中低層的脊與槽，適合檢視較淺薄氣旋的引導氣流背景。",
  },
  "gh500": {
    en: "Geopotential height at 500 hPa, showing the position and strength of the subtropical ridge; a key layer for judging whether a cyclone will recurve or keep moving west.",
    'zh-Hant': "顯示 500 百帕位勢高度，可看出副熱帶高壓的位置和強度，是判斷氣旋轉向或繼續西行的關鍵圖層。",
  },
  "gh300": {
    en: "Geopotential height at 300 hPa, showing upper-level troughs, ridges and jets; useful for anticipating whether a trough will turn or accelerate the cyclone.",
    'zh-Hant': "顯示 300 百帕位勢高度，可看出高空槽、脊及急流，適合預判氣旋會否受高空槽影響而轉向或加速。",
  },
  "gh250": {
    en: "Geopotential height at 250 hPa, showing the upper-level anticyclone and outflow environment; good outflow favours intensification, so it helps with both intensity and track changes.",
    'zh-Hant': "顯示 250 百帕位勢高度，反映高層反氣旋與出流環境，出流良好有利氣旋增強，適合觀察強度與路徑變化。",
  },
  "msl": {
    en: "Mean sea level pressure, used to locate the centre and gauge depth; the pressure gradient indicates wind strength, including strong winds produced when the cyclone combines with the monsoon.",
    'zh-Hant': "顯示海平面氣壓，可定位氣旋中心及判斷其深度，氣壓梯度亦反映風力大小，也可看出與季候風疊加造成的強風。",
  },
  "wind": {
    en: "10 m wind speed, used to anticipate where strong winds will occur; model resolution is limited, so peak winds near the centre may be underestimated.",
    'zh-Hant': "顯示 10 米風速，用來預計大風的影響範圍;模式解像度有限，可能低估近中心的最大風速。",
  },
  "tp6h": {
    en: "Total rainfall over the last 6 hours, showing short-term rain intensity; useful for assessing heavy rain and flooding risk as a cyclone approaches or makes landfall.",
    'zh-Hant': "顯示過去 6 小時的總降雨量，適合查看短時間內的降雨強度，評估氣旋接近或登陸時的暴雨及水浸風險。",
  },
  "cp6h": {
    en: "Convective rainfall over the last 6 hours, helping separate intense rainband and eyewall convection from stratiform rain.",
    'zh-Hant': "顯示過去 6 小時由對流過程產生的降雨量，可區分雨帶及眼牆的強對流與層狀降雨的貢獻。",
  },
  "tp": {
    en: "Accumulated total rainfall since the forecast run started; useful for estimating storm-total rain and flash flood or flooding risk.",
    'zh-Hant': "顯示由預報起報至今的累積總降雨量，適合評估整個氣旋過程的總雨量及山洪、水浸風險。",
  },
  "cp": {
    en: "Accumulated convective rainfall since the forecast run started; compared with total rainfall, it shows how much of the heavy rain comes from strong convection.",
    'zh-Hant': "顯示由預報起報至今的累積對流降雨量，與總降雨比較，可看出暴雨區有多少來自強對流。",
  },
  "tcc": {
    en: "Total cloud cover, showing the overall extent of the cyclone's cloud shield; handy to compare with satellite imagery to check the forecast looks realistic.",
    'zh-Hant': "顯示總雲量，可看出氣旋雲系的整體範圍，適合與衛星圖比較，檢驗預報的外觀是否合理。",
  },
  "lcc": {
    en: "Low cloud cover, reflecting near-surface cloud and the low-level circulation; helps place the circulation centre and see cloud distribution after landfall.",
    'zh-Hant': "顯示低雲量，反映近地面的雲層及低層環流，有助判斷環流中心位置及登陸後的雲量分布。",
  },
  "mcc": {
    en: "Medium cloud cover, reflecting rainbands and mid-level cloud; can be read alongside rainfall layers to judge the extent of rain areas.",
    'zh-Hant': "顯示中雲量，反映雨帶及中層雲層，可配合降雨圖判斷降雨區的範圍。",
  },
  "hcc": {
    en: "High cloud cover, corresponding to cirrus and upper-level outflow; shows the outflow and cloud canopy and is good to compare with infrared satellite imagery.",
    'zh-Hant': "顯示高雲量，對應卷雲及高層出流，可看出氣旋的外流與雲罩範圍，適合配合衛星紅外線圖對照。",
  },
  "storm-probability": {
    en: "Probability of the cyclone passing near each location across the AIFS ensemble, showing track uncertainty; best for longer lead times when tracks begin to diverge.",
    'zh-Hant': "顯示 AIFS 集合預報中氣旋經過各地的概率，反映路徑的不確定性，適合預報時效較長、路徑開始分歧時使用。",
  },
  "forecast-tracks": {
    en: "Compares tracks from different forecast sources side by side, showing consensus and spread; optionally draws one source's 10-minute gale area and forecast envelope.",
    'zh-Hant': "將不同預報來源的路徑並排比較，可看出路徑共識及分歧大小；亦可每次顯示一個來源的 10 分鐘烈風圈及預報範圍。",
  },
}
