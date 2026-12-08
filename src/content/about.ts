import type { Language } from '../lib/i18n'

/**
 * About ShoWIND 風報, as page copy rather than interface strings.
 *
 * The layer articles live beside this in `layers.ts` for the same reason: this is prose a
 * reader sits down to read, with its own headings, not a label attached to a control. The
 * build stamp stays in the component, because it is a fact about the running site rather
 * than part of the description.
 */
export interface AboutFeature {
  heading: string
  body: string
}

/**
 * One basemap provider, with the credit and the link the map's own attribution widget
 * used to carry.
 *
 * The widget was removed from the map: on a phone it sat under the timeline's wash and
 * on a desktop it was a white plate in the corner of the field. The licence is still
 * honoured, in the place a reader goes to ask what the site is made of.
 */
export interface AboutCredit {
  name: string
  url: string
  detail: string
}

export interface AboutContent {
  title: string
  intro: string
  /** The developer's name as it appears in the intro and as the link text. */
  labName: string
  featuresHeading: string
  features: AboutFeature[]
  contactHeading: string
  contactBody: string
  contactEmail: string
  creditsHeading: string
  credits: AboutCredit[]
  /**
   * A legal notice that belongs on the About page rather than in a layer article.
   *
   * The HKO conditions require the full disclaimer to be reproduced, but it is several
   * paragraphs of legal text; the page keeps it in a collapsed footer so the reader can
   * open it when they need it without pushing the credits off the page.
   */
  disclaimerHeading: string
  disclaimerBody: string
}

export const ABOUT_CONTENT: Record<Language, AboutContent> = {
  en: {
    title: 'About ShoWIND 風報',
    intro:
      'ShoWIND 風報 is a tropical cyclone intelligence platform developed by LittleAI Lab. It brings observations and forecasts from many sources together in one interface, so that people interested in tropical cyclones can analyse them in one place.',
    labName: 'LittleAI Lab',
    featuresHeading: 'Platform features',
    features: [
      {
        heading: 'Map visualisation built on ECMWF AIFS data',
        body:
          'The platform is built mainly on ECMWF AIFS numerical forecast data and presents it on an interactive map. Layers can be overlaid as needed, giving a direct view of the environment around a tropical cyclone and how it is expected to develop.',
      },
      {
        heading: 'Observed satellite imagery on the same timeline',
        body:
          'Free geostationary and polar satellite imagery from NASA GIBS can be laid over the map as an observed layer. The northwest Pacific’s primary product is Himawari Clean Infrared, with visible, air-mass and true-colour products available for daylight and high-resolution checks. The timeline animates the real observation times, so the reader can compare what the storm actually did with what the model expected.',
      },
      {
        heading: 'Observed radar where it is available',
        body:
          'Observed weather radar can be laid over the map alongside the satellite imagery. A northwest-Pacific composite gives a basin-wide overview, while the Hong Kong Observatory and Japan Meteorological Agency products provide higher-resolution radar over their own regions. Radar is local by nature, so the app offers separate coverage-aware products rather than pretending one network sees the whole ocean.',
      },
      {
        heading: 'Automatically written analysis advisories from multiple sources',
        body:
          'The system combines data from the Hong Kong Observatory (HKO), the Japan Meteorological Agency (JMA) and the Joint Typhoon Warning Center (JTWC) to write an analysis advisory automatically. The advisory covers the main factors affecting a tropical cyclone and its structural features. Relevant items in the advisory open the corresponding map layer with one click, so the written analysis and the map can be checked against each other and read much more efficiently.',
      },
      {
        heading: 'Layer explainer articles',
        body:
          'Every map layer has an information icon beside it. Clicking it opens an article about that layer, including how the layer relates to a tropical cyclone. Where layers are similar or connected — vertical wind shear, for example — the article also explains which one is usually the better choice in a given situation, helping the reader choose the right analysis tool.',
      },
      {
        heading: 'Continuing to grow',
        body:
          'We will keep adding reference links to the layer articles, so readers can go on to the original data and further reading, gradually building a complete knowledge base and data library for tropical cyclones.',
      },
    ],
    contactHeading: 'Contact',
    contactBody: 'We welcome your feedback and suggestions.',
    contactEmail: 'contact@littleai.space',
    creditsHeading: 'Map data and attribution',
    credits: [
      {
        name: 'OpenFreeMap',
        url: 'https://openfreemap.org/',
        detail:
          'The Liberty, Positron and Bright basemap styles. © OpenMapTiles, data from OpenStreetMap.',
      },
      {
        name: 'MapTiler',
        url: 'https://www.maptiler.com/copyright/',
        detail:
          'The ocean and data-visualisation basemaps. © MapTiler, map data © OpenStreetMap contributors.',
      },
      {
        name: 'OpenStreetMap contributors',
        url: 'https://www.openstreetmap.org/copyright',
        detail: 'Map data, available under the Open Database License.',
      },
      {
        name: 'OpenMapTiles',
        url: 'https://openmaptiles.org/',
        detail: 'The vector tile schema behind the OpenFreeMap basemaps.',
      },
      {
        name: 'NASA GIBS',
        url: 'https://earthdata.nasa.gov/gibs',
        detail:
          'Satellite imagery tiles. Himawari imagery is from JMA, GOES from NOAA, and MODIS/VIIRS from NASA.',
      },
      {
        name: 'RainViewer',
        url: 'https://www.rainviewer.com/',
        detail:
          'The RainViewer radar composite. It aggregates national radar networks and is used under its personal and educational terms.',
      },
      {
        name: 'Hong Kong Observatory',
        url: 'https://www.hko.gov.hk/en/wxinfo/radars/radar.htm',
        detail:
          'Hong Kong Observatory data, including radar imagery, reproduced for non-commercial use with attribution. The Observatory does not endorse this product.',
      },
      {
        name: 'Japan Meteorological Agency',
        url: 'https://www.jma.go.jp/bosai/nowc/',
        detail: 'Japanese high-resolution precipitation nowcast radar, used under the JMA public data licence.',
      },
      {
        name: 'China Meteorological Administration',
        url: 'https://typhoon.nmc.cn/',
        detail:
          'Typhoon track and official forecast data from the National Meteorological Center, used for comparison with attribution.',
      },
    ],
    disclaimerHeading: 'Hong Kong Observatory data disclaimer',
    disclaimerBody:
      'This website / product contains information that is copied or extracted from data made available on the websites of the Hong Kong Observatory (the "Observatory") including https://www.weather.gov.hk, https://www.hko.gov.hk, and the subdomains of "weather.gov.hk" and "hko.gov.hk". The provision of the information copied or extracted from or a link to the Observatory\'s websites shall not be constituted as any form of co-operation or affiliation by the Observatory with any person in relation to this website / product or any contents herein. Nothing in this website / product shall give rise to any representation, warranty or implication that the Observatory agrees with, approves of, recommends or endorses this website / product. The Observatory does not have any liability, obligation or responsibility whatsoever for any loss, destruction or damages (including without limitation consequential loss, destruction or damages) howsoever arising from or in respect of your use or misuse of or reliance on or inability to use any contents herein.',
  },
  'zh-Hant': {
    title: '關於 ShoWIND 風報',
    intro:
      '「ShoWIND 風報」是由小艾實驗室開發的熱帶氣旋情報平台，旨在將分散各處的觀測與預報資料整合於同一介面，方便熱帶氣旋愛好者進行分析。',
    labName: '小艾實驗室',
    featuresHeading: '平台特色',
    features: [
      {
        heading: '以 ECMWF AIFS 數據為核心的地圖視覺化',
        body:
          '平台主要採用 ECMWF AIFS 數值預報數據，並以互動地圖形式呈現，使用者可按需要疊加不同圖層，直觀掌握熱帶氣旋的環境場與發展趨勢。',
      },
      {
        heading: '在同一時間軸上疊加衛星觀測',
        body:
          '平台可疊加 NASA GIBS 的免費地球同步及極軌衛星影像作為觀測圖層。西北太平洋預設使用向日葵清晰紅外線，並提供可見光、氣團及真彩影像，方便日間及高解像度檢查。時間軸會按真實觀測時間播放，讓使用者把風暴的實際表現與模式預期互相對照。',
      },
      {
        heading: '在可用地區提供雷達觀測',
        body:
          '平台可疊加實際天氣雷達觀測。RainViewer 合成圖提供全盆地概覽；香港天文台及日本氣象廳產品則在各自覆蓋範圍內提供較高解像度的雷達影像。雷達本質上是局部觀測，因此平台提供多個按覆蓋範圍顯示的產品，而不是假裝單一網絡能看到整個海洋。',
      },
      {
        heading: '整合多方資料的自動分析簡報',
        body:
          '系統結合香港天文台（HKO）、日本氣象廳（JMA）、聯合颱風警報中心（JTWC）等氣象機構的資料，自動撰寫分析簡報，內容涵蓋影響熱帶氣旋的主要因素及其結構特徵。簡報內的相關項目可一鍵開啟對應的地圖圖層，令文字分析與圖像資料互相印證，大幅提升查閱效率。',
      },
      {
        heading: '圖層說明文章',
        body:
          '每個地圖圖層旁均設有資訊圖示，點擊即可開啟該圖層的專題文章，內容包括該圖層與熱帶氣旋之間的關係。對於性質相近或互有關聯的圖層（例如垂直風切變），文章亦會說明在不同情況下通常適宜參考哪一個圖層，協助使用者選用合適的分析工具。',
      },
      {
        heading: '持續擴充',
        body:
          '我們將持續為各圖層文章補充相關參考資料連結，讓使用者可進一步查閱原始資料及延伸閱讀，逐步建立完整的熱帶氣旋知識與資料庫。',
      },
    ],
    contactHeading: '聯絡',
    contactBody: '歡迎提出寶貴意見',
    contactEmail: 'contact@littleai.space',
    creditsHeading: '地圖資料與版權',
    credits: [
      {
        name: 'OpenFreeMap',
        url: 'https://openfreemap.org/',
        detail:
          'Liberty、Positron 與 Bright 底圖樣式。© OpenMapTiles，地圖資料來自 OpenStreetMap。',
      },
      {
        name: 'MapTiler',
        url: 'https://www.maptiler.com/copyright/',
        detail:
          '海洋及數據視覺化底圖。© MapTiler，地圖資料 © OpenStreetMap 貢獻者。',
      },
      {
        name: 'OpenStreetMap 貢獻者',
        url: 'https://www.openstreetmap.org/copyright',
        detail: '地圖資料，依開放資料庫授權（ODbL）提供。',
      },
      {
        name: 'OpenMapTiles',
        url: 'https://openmaptiles.org/',
        detail: 'OpenFreeMap 底圖採用的向量圖磚規格。',
      },
      {
        name: 'NASA GIBS',
        url: 'https://earthdata.nasa.gov/gibs',
        detail:
          '衛星影像圖磚。向日葵影像來自日本氣象廳（JMA），GOES 來自 NOAA，MODIS／VIIRS 來自 NASA。',
      },
      {
        name: 'RainViewer',
        url: 'https://www.rainviewer.com/',
        detail:
          'RainViewer 雷達合成圖。此產品聚合多個國家雷達網絡，按個人及教育用途條款使用。',
      },
      {
        name: '香港天文台',
        url: 'https://www.hko.gov.hk/en/wxinfo/radars/radar.htm',
        detail:
          '香港天文台資料（包括雷達影像），按非商業用途、註明出處的方式轉載。香港天文台並未認可本產品。',
      },
      {
        name: '日本氣象廳',
        url: 'https://www.jma.go.jp/bosai/nowc/',
        detail: '日本高解像度降水臨近預報雷達，按日本氣象廳公共資料利用規約使用。',
      },
      {
        name: '中國氣象局',
        url: 'https://typhoon.nmc.cn/',
        detail: '國家氣象中心的颱風路徑及官方預報資料，按註明出處方式作比較用途。',
      },
    ],
    disclaimerHeading: '香港天文台資料免責聲明',
    disclaimerBody:
      '免責聲明\n本網站／刊物／產品／服務載有一些複製或摘錄自香港天文台（下稱「天文台」）網站的資料，有關網站包括 https://www.weather.gov.hk 和 https://www.hko.gov.hk，以及 weather.gov.hk 和 hko.gov.hk 的子域。本網站／刊物／產品／服務所載任何內容提供複製或摘錄自天文台網站所載的資料或連接至天文台網站的連結，並不構成天文台與任何人就本網站／刊物／產品／服務，或所載任何內容有任何形式的合作或聯繫。本網站／刊物／產品／服務並無任何資料構成任何申述、保證或暗示天文台同意、認可、推薦或批准本網站／刊物／產品／服務的任何內容。對於任何因使用、不當使用、依據或不能使用本網站／刊物／產品／服務的任何內容而引致或涉及的任何損失、毀壞或損害（包括但不限於因而造成的損失、毀壞或損害），天文台概不承擔任何法律責任、義務或責任。',
  },
}
