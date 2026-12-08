import {
  Activity,
  CloudRainWind,
  Compass,
  GitBranch,
  Satellite,
  type LucideIcon,
} from 'lucide-react'

/**
 * The five categories the layer picker is organised around.
 *
 * A group is a family of fields ("Vertical wind shear", "Steering flow"); a category
 * is the question a reader is asking when they open the list ("what is the environment
 * doing to the storm", "where is it going"). Keeping the mapping here rather than on
 * each field group means the category order and the group order within it are explicit
 * and can be tested as one table.
 */
export type LayerCategoryKey =
  | 'observations'
  | 'intensity'
  | 'steering'
  | 'storm'
  | 'spread'

export interface LayerCategory {
  key: LayerCategoryKey
  labelKey: string
  shortLabelKey: string
  descriptionKey: string
  icon: LucideIcon
  /**
   * Group keys in the order they should appear inside the category.
   *
   * `ensemble` is both a field group and the key the forecast-track extra group merges
   * into. Satellite and radar are extra groups rather than palettes, so they appear here
   * by key alongside the field groups.
   */
  groupKeys: readonly string[]
}

export const LAYER_CATEGORIES: readonly LayerCategory[] = [
  {
    key: 'storm',
    labelKey: 'layerCategory.storm',
    shortLabelKey: 'layerCategory.storm.short',
    descriptionKey: 'layerCategory.storm.description',
    icon: CloudRainWind,
    groupKeys: ['wind', 'rain', 'cloud'],
  },
  {
    key: 'steering',
    labelKey: 'layerCategory.steering',
    shortLabelKey: 'layerCategory.steering.short',
    descriptionKey: 'layerCategory.steering.description',
    icon: Compass,
    groupKeys: ['steering', 'height', 'pressure'],
  },
  {
    key: 'intensity',
    labelKey: 'layerCategory.intensity',
    shortLabelKey: 'layerCategory.intensity.short',
    descriptionKey: 'layerCategory.intensity.description',
    icon: Activity,
    groupKeys: ['shear', 'outflowHigh', 'inflowLow', 'humidity', 'temperature', 'verticalMotion'],
  },
  {
    key: 'observations',
    labelKey: 'layerCategory.observations',
    shortLabelKey: 'layerCategory.observations.short',
    descriptionKey: 'layerCategory.observations.description',
    icon: Satellite,
    groupKeys: ['satellite', 'radar'],
  },
  {
    key: 'spread',
    labelKey: 'layerCategory.spread',
    shortLabelKey: 'layerCategory.spread.short',
    descriptionKey: 'layerCategory.spread.description',
    icon: GitBranch,
    groupKeys: ['ensemble'],
  },
]

const FALLBACK_CATEGORY_KEY: LayerCategoryKey = 'storm'

/**
 * The category a group belongs to.
 *
 * The fallback keeps an unexpected group visible instead of silently deleting it from
 * the custom menu. `layerCategories.test.ts` is what stops a new group from relying on
 * that fallback: every field group and every extra group must be named in the table.
 */
export const layerCategoryForGroup = (groupKey: string): LayerCategory =>
  LAYER_CATEGORIES.find((category) => category.groupKeys.includes(groupKey)) ??
  LAYER_CATEGORIES.find((category) => category.key === FALLBACK_CATEGORY_KEY)!
