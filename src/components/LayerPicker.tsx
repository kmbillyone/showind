import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Info, Loader2, Search, X } from 'lucide-react'
import { layerHoverSummary } from '../content/layers'
import { FIELD_GROUPS } from '../lib/fieldGroups'
import {
  LAYER_CATEGORIES,
  layerCategoryForGroup,
  type LayerCategoryKey,
} from '../lib/layerCategories'
import type { Language } from '../lib/i18n'
import type { FieldPalette } from '../lib/windHeatmap'

/**
 * The layer picker, as a menu rather than a native select.
 *
 * The native select was the platform's list: it got the keyboard and the mobile picker
 * for free, but its popup is owned by the browser, so its scrollbar and item inset could
 * not be styled and a dozen layers had to fit in one narrow scrolling column. This is a
 * dialog with the same options, a portal so a wide menu can extend over the map, and a
 * category-first layout that keeps the list readable as the model gains fields.
 *
 * The button is the whole row: name, loading ring and caret. The menu is portalled to the
 * body rather than nested in the title row, because the title row is a stacking context
 * and a wide menu inside it would be cut by the advisory panel beside it.
 */
export interface LayerPickerItem {
  key: string
  label: string
  /** A product with no coverage over the current viewport is listed but cannot be chosen. */
  disabled?: boolean
  /** Why it is disabled, shown beside the label and as the button's title. */
  hint?: string
}

export interface LayerPickerExtraGroup {
  /** A field-group key extends that group; any other key opens its own section. */
  key: string
  label: string
  items: LayerPickerItem[]
}

interface LayerPickerProps {
  value: string
  /** The active layer's display name, group and item, as the title row reads it. */
  name: string
  /** The palettes the current run can actually draw. */
  palettes: FieldPalette[]
  /**
   * Layers that belong in the list but cannot be chosen for the current model or run.
   *
   * Kept separate from `palettes` so the list still explains what the model does not
   * publish. Hiding a layer is a silent claim that it does not exist; a disabled row with
   * a reason is the honest version.
   */
  unavailable?: ReadonlyMap<string, string>
  /**
   * Groups that are not model fields: satellite products, today.
   *
   * Kept separate from `palettes` rather than given a fake FieldPalette, because a
   * satellite product has no scalar, no unit and no manifest field. The picker only
   * needs a key and a label, so that is all the extra group has to provide.
   */
  extraGroups?: LayerPickerExtraGroup[]
  loading: boolean
  onSelect: (key: string) => void
  language: Language
  t: (key: string) => string
}

interface LayerGroup {
  key: string
  label: string
  /** Groups sharing this key are stacked in one column instead of placed side by side. */
  column?: string
  members: LayerPickerItem[]
}

export const LayerPicker = ({
  value,
  name,
  palettes,
  unavailable = new Map(),
  extraGroups = [],
  loading,
  onSelect,
  language,
  t,
}: LayerPickerProps) => {
  const [open, setOpen] = useState(false)
  const [activeCategory, setActiveCategory] = useState<LayerCategoryKey>('storm')
  const [query, setQuery] = useState('')
  const [hoveredLayer, setHoveredLayer] = useState<{ key: string; label: string } | null>(
    null,
  )
  /**
   * The layer whose description is pinned to the bottom of the phone menu.
   *
   * A phone has no hover, so the desktop's floating sentence needs a tap-driven home.
   * Keeping the key rather than the sentence means the panel follows a language change
   * without having to remember what it was showing.
   */
  const [describedLayer, setDescribedLayer] = useState<{
    key: string
    label: string
  } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const tabRefs = useRef(new Map<LayerCategoryKey, HTMLButtonElement>())
  /**
   * Where the portalled menu sits. It is measured from the layer button rather than
   * pinned to a corner of the viewport: the popup belongs to the layer's name, so on a
   * phone its left edge lines up with that name and it never floats away from the
   * control that opened it. The width is the room left to the right edge, capped for a
   * desktop's category panel.
   */
  const [menuBox, setMenuBox] = useState<{ left: number; top: number; width: number } | null>(
    null,
  )
  // Keyed by field, so a field leaving the run deletes its entry instead of leaving a
  // stale button in the arrow-key order. The order itself comes from the groups below,
  // which is the order the buttons are committed in.
  const items = useRef(new Map<string, HTMLButtonElement>())

  const groups: LayerGroup[] = FIELD_GROUPS.flatMap((group) => {
    const members = group.members(palettes)
    return members.length === 0
      ? []
      : [{
          key: group.key,
          label: t(group.labelKey),
          column: group.column,
          members: members.map((member) => {
            const hint = unavailable.get(member.key)
            return {
              key: member.key,
              label: t(member.labelKey),
              ...(hint ? { disabled: true, hint } : {}),
            }
          }),
        }]
  })

  // An extra group whose key matches a field group adds its items to that group instead
  // of opening a second section with the same heading. The forecast-track comparison is
  // the first caller: it belongs under "Forecast tracks", beside the ensemble probability.
  for (const extra of extraGroups) {
    if (extra.items.length === 0) continue
    const members = extra.items.map((item) => {
      const hint = unavailable.get(item.key)
      return hint && !item.hint
        ? { ...item, disabled: true, hint }
        : item
    })
    const existing = groups.find((group) => group.key === extra.key)
    if (existing) existing.members.push(...members)
    else groups.push({ key: extra.key, label: extra.label, members })
  }

  const categoryBuckets = new Map<LayerCategoryKey, LayerGroup[]>()
  for (const category of LAYER_CATEGORIES) categoryBuckets.set(category.key, [])
  for (const group of groups) {
    const category = layerCategoryForGroup(group.key)
    categoryBuckets.get(category.key)?.push(group)
  }

  const categoryViews = LAYER_CATEGORIES.map((category) => {
    const order = new Map(category.groupKeys.map((key, index) => [key, index]))
    const members = (categoryBuckets.get(category.key) ?? [])
      .slice()
      .sort((left, right) => (order.get(left.key) ?? 999) - (order.get(right.key) ?? 999))
    return {
      key: category.key,
      label: t(category.labelKey),
      shortLabel: t(category.shortLabelKey),
      description: t(category.descriptionKey),
      icon: category.icon,
      groups: members,
    }
  }).filter((category) => category.groups.length > 0)

  const groupForValue = groups.find((group) =>
    group.members.some((member) => member.key === value),
  )
  const categoryForValue = groupForValue
    ? layerCategoryForGroup(groupForValue.key).key
    : 'storm'

  const trimmedQuery = query.trim()
  const isSearching = trimmedQuery.length > 0
  const normalizedQuery = trimmedQuery.toLowerCase()
  const matchesQuery = (text: string | undefined): boolean =>
    (text ?? '').toLowerCase().includes(normalizedQuery)

  const searchViews = isSearching
    ? categoryViews.flatMap((category) => {
        const categoryMatches =
          matchesQuery(category.label) || matchesQuery(category.shortLabel)
        const matchingGroups = category.groups.flatMap((group) => {
          const groupMatches = categoryMatches || matchesQuery(group.label)
          const members = groupMatches
            ? group.members
            : group.members.filter(
                (member) =>
                  matchesQuery(member.label) ||
                  matchesQuery(member.hint) ||
                  matchesQuery(member.key),
              )
          return members.length > 0 ? [{ ...group, members }] : []
        })
        return matchingGroups.length > 0
          ? [{ ...category, groups: matchingGroups }]
          : []
      })
    : []

  const activeView =
    categoryViews.find((category) => category.key === activeCategory) ??
    categoryViews[0] ??
    null
  const visibleCategories = isSearching
    ? searchViews
    : activeView
      ? [activeView]
      : []
  const visibleGroups = visibleCategories.flatMap((category) => category.groups)
  const hoveredSummary = hoveredLayer
    ? layerHoverSummary(hoveredLayer.key, language)
    : ''
  const describedSummary = describedLayer
    ? layerHoverSummary(describedLayer.key, language)
    : ''
  const menuClassName = isSearching ? 'layer-menu is-searching' : 'layer-menu'
  const DecorationIcon =
    (isSearching ? searchViews[0]?.icon : activeView?.icon) ?? activeView?.icon ?? null

  const orderedItems = (): HTMLButtonElement[] =>
    visibleGroups
      .flatMap((group) => group.members.map((member) => items.current.get(member.key)))
      .filter((item): item is HTMLButtonElement => item !== undefined)

  const enabledItems = (): HTMLButtonElement[] =>
    orderedItems().filter((item) => !item.disabled)

  const openMenu = () => {
    setQuery('')
    setHoveredLayer(null)
    setDescribedLayer(null)
    setActiveCategory(categoryForValue)
    setOpen(true)
  }

  const toggleMenu = () => {
    if (open) {
      setHoveredLayer(null)
      setDescribedLayer(null)
      setOpen(false)
    } else {
      openMenu()
    }
  }

  // Pin the menu to the layer button. Measured after the menu has been committed to the
  // DOM, and again on resize: the title row's brand, separator and layer name all move
  // when the viewport does, so a position read once would go stale.
  useLayoutEffect(() => {
    if (!open) return undefined
    const update = () => {
      const button = buttonRef.current
      if (!button) return
      const rect = button.getBoundingClientRect()
      const margin = 12
      const narrow = window.innerWidth <= 760
      // Keep a usable sliver even when the button sits at the far right edge; the
      // normal case, including a 320px phone, still gets exact alignment.
      const minimumWidth = Math.min(100, window.innerWidth - margin * 2)
      // A phone menu is a sheet, not a bubble attached to a short layer name. The
      // desktop opens from the button's left edge; the phone spans the gutters.
      const left = narrow
        ? margin
        : Math.max(
            margin,
            Math.min(rect.left, window.innerWidth - margin - minimumWidth),
          )
      const width = narrow
        ? window.innerWidth - margin * 2
        : Math.max(
            minimumWidth,
            Math.min(980, window.innerWidth - left - margin),
          )
      setMenuBox({ left, top: rect.bottom + 8, width })
    }
    const onScroll = (event: Event) => {
      const target = event.target
      if (target instanceof Node && menuRef.current?.contains(target)) return
      update()
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  // Focus the current layer when the menu opens, so a keyboard reader starts where they
  // are rather than at the top of a long list.
  useEffect(() => {
    if (!open) return undefined
    const selected = items.current.get(value)
    const target = selected && !selected.disabled ? selected : enabledItems()[0]
    target?.focus()

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setHoveredLayer(null)
      setDescribedLayer(null)
      setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
    // The visible groups are read only through the committed buttons; the selected field
    // and the open state are the two facts that decide where focus goes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, value])

  const move = (direction: 1 | -1) => {
    const list = enabledItems()
    if (list.length === 0) return
    const current = list.indexOf(document.activeElement as HTMLButtonElement)
    const next = current === -1
      ? 0
      : (current + direction + list.length) % list.length
    list[next]?.focus()
  }

  const close = (returnFocus = true) => {
    setHoveredLayer(null)
    setDescribedLayer(null)
    setOpen(false)
    if (returnFocus) buttonRef.current?.focus()
  }

  const select = (key: string) => {
    onSelect(key)
    close()
  }

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (categoryViews.length === 0) return
    const index = categoryViews.findIndex((category) => category.key === activeCategory)
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') {
      nextIndex = (Math.max(0, index) + 1) % categoryViews.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex =
        (Math.max(0, index) - 1 + categoryViews.length) % categoryViews.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = categoryViews.length - 1
    }
    if (nextIndex === null) return
    event.preventDefault()
    event.stopPropagation()
    const next = categoryViews[nextIndex]
    if (!next) return
    setHoveredLayer(null)
    setDescribedLayer(null)
    setActiveCategory(next.key)
    tabRefs.current.get(next.key)?.focus()
  }

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const typingSearch = event.target === searchRef.current
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      move(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      move(-1)
    } else if (event.key === 'Home' && !typingSearch) {
      event.preventDefault()
      enabledItems()[0]?.focus()
    } else if (event.key === 'End' && !typingSearch) {
      event.preventDefault()
      const list = enabledItems()
      list[list.length - 1]?.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (describedLayer) {
        setDescribedLayer(null)
      } else if (query) {
        setQuery('')
        setHoveredLayer(null)
        searchRef.current?.focus()
      } else {
        close()
      }
    } else if (event.key === 'Tab') {
      // The menu lives at the end of the body; letting Tab continue from here would put
      // the reader at the end of the document. Return to the button, then let the browser
      // take the next Tab from there.
      close()
    }
  }

  const renderGroup = (group: LayerGroup) => (
    <div
      className="layer-menu-group"
      key={group.key}
      data-group={group.key}
      role="group"
      aria-label={group.label}
    >
      <div className="layer-menu-heading">{group.label}</div>
      <div className="layer-menu-items">
        {group.members.map((member) => {
          const selected = member.key === value
          const described = describedLayer?.key === member.key
          return (
            <div className="layer-menu-item-row" key={member.key}>
              <button
                ref={(element) => {
                  if (element) items.current.set(member.key, element)
                  else items.current.delete(member.key)
                }}
                type="button"
                data-field={member.key}
                className={[
                  selected ? 'layer-menu-item is-selected' : 'layer-menu-item',
                  member.disabled ? 'is-unavailable' : '',
                ].filter(Boolean).join(' ')}
                aria-current={selected ? 'true' : undefined}
                aria-disabled={member.disabled || undefined}
                tabIndex={member.disabled ? -1 : undefined}
                title={member.disabled ? member.hint : undefined}
                onMouseEnter={() =>
                  setHoveredLayer({ key: member.key, label: member.label })
                }
                onMouseLeave={() =>
                  setHoveredLayer((current) =>
                    current?.key === member.key ? null : current,
                  )
                }
                onFocus={() =>
                  setHoveredLayer({ key: member.key, label: member.label })
                }
                onBlur={() =>
                  setHoveredLayer((current) =>
                    current?.key === member.key ? null : current,
                  )
                }
                onClick={() => {
                  if (!member.disabled) select(member.key)
                }}
              >
                <span className="layer-menu-item-main">
                  <span className="layer-menu-item-label">{member.label}</span>
                  {selected ? (
                    <Check aria-hidden="true" size={15} className="layer-menu-check" />
                  ) : null}
                </span>
              </button>
              <button
                type="button"
                className={described ? 'layer-menu-info is-open' : 'layer-menu-info'}
                aria-label={`${t('layerMenu.showDescription')}: ${member.label}`}
                title={`${t('layerMenu.showDescription')}: ${member.label}`}
                aria-expanded={described}
                aria-controls="layer-menu-description"
                onClick={() =>
                  setDescribedLayer((current) =>
                    current?.key === member.key
                      ? null
                      : { key: member.key, label: member.label },
                  )
                }
              >
                <Info aria-hidden="true" size={15} />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )

  const renderGroupList = (groups: LayerGroup[]) => {
    // Consecutive groups that name the same column share one flex item, so the
    // upper- and low-level flow families stack vertically instead of widening the
    // menu with a second column. Groups without a column keep their own.
    const columns: { key: string; groups: LayerGroup[] }[] = []
    for (const group of groups) {
      const columnKey = group.column ?? group.key
      const last = columns[columns.length - 1]
      if (last && last.key === columnKey) last.groups.push(group)
      else columns.push({ key: columnKey, groups: [group] })
    }
    return (
      <div className="layer-menu-groups">
        {columns.map((column, index) => (
          <div className="layer-menu-column" key={`${column.key}-${index}`}>
            {column.groups.map(renderGroup)}
          </div>
        ))}
      </div>
    )
  }

  return (
    <>
      <div className="map-layer-picker-wrap">
        <button
          ref={buttonRef}
          type="button"
          className={loading ? 'map-layer-picker is-loading' : 'map-layer-picker'}
          data-field={value}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls="layer-menu"
          onClick={toggleMenu}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              openMenu()
            }
          }}
        >
          <span className="map-layer-name">{name}</span>
          {loading && (
            <Loader2 aria-hidden="true" size={15} className="map-layer-spinner" />
          )}
          <ChevronDown aria-hidden="true" size={18} className="map-layer-chevron" />
        </button>

        {/*
          A visually hidden mirror of the same options, out of the tab order. The reader
          never sees it and the dialog above is the control; it exists so a programmatic
          selection and the e2e suite still have one exact option list to read.
        */}
        <select
          id="map-layer-select"
          className="map-layer-select"
          value={value}
          aria-hidden="true"
          tabIndex={-1}
          onChange={(event) => onSelect(event.target.value)}
        >
          {groups.map((group) => (
            <optgroup key={group.key} label={group.label}>
              {group.members.map((member) => (
                <option key={member.key} value={member.key} disabled={member.disabled}>
                  {member.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            id="layer-menu"
            className={menuClassName}
            role="dialog"
            aria-label={t('layerMenu.title')}
            style={
              menuBox
                ? { left: menuBox.left, top: menuBox.top, width: menuBox.width }
                : undefined
            }
            onKeyDown={onMenuKeyDown}
          >
            {DecorationIcon ? (
              <div className="layer-menu-watermark" aria-hidden="true">
                <DecorationIcon size={180} strokeWidth={0.9} />
              </div>
            ) : null}
            <div className="layer-menu-topbar">
              {!isSearching ? (
                <div
                  className="layer-menu-tabs"
                  role="tablist"
                  aria-label={t('layerMenu.title')}
                  onKeyDown={onTabKeyDown}
                >
                  {categoryViews.map((category) => {
                    const Icon = category.icon
                    const isActive = category.key === activeCategory
                    return (
                      <button
                        key={category.key}
                        ref={(element) => {
                          if (element) tabRefs.current.set(category.key, element)
                          else tabRefs.current.delete(category.key)
                        }}
                        type="button"
                        role="tab"
                        id={`layer-tab-${category.key}`}
                        title={category.description}
                        aria-selected={isActive}
                        aria-controls={`layer-category-${category.key}`}
                        tabIndex={isActive ? 0 : -1}
                        className={isActive ? 'layer-menu-tab is-active' : 'layer-menu-tab'}
                        onClick={() => {
                          setHoveredLayer(null)
                          setDescribedLayer(null)
                          setActiveCategory(category.key)
                        }}
                      >
                        <Icon aria-hidden="true" size={17} />
                        <span className="layer-menu-tab-label">{category.label}</span>
                        <span className="layer-menu-tab-short">{category.shortLabel}</span>
                      </button>
                    )
                  })}
                </div>
              ) : null}
              <div className="layer-menu-search">
                <Search aria-hidden="true" size={15} />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setHoveredLayer(null)
                    setDescribedLayer(null)
                  }}
                  placeholder={t('layerMenu.search')}
                  aria-label={t('layerMenu.search')}
                />
                {query ? (
                  <button
                    type="button"
                    className="layer-menu-search-clear"
                    onClick={() => {
                      setQuery('')
                      setHoveredLayer(null)
                      setDescribedLayer(null)
                      searchRef.current?.focus()
                    }}
                    aria-label={t('layerMenu.clearSearch')}
                    title={t('layerMenu.clearSearch')}
                  >
                    <X aria-hidden="true" size={14} />
                  </button>
                ) : null}
              </div>
            </div>


            {isSearching ? (
              <div className="layer-menu-results" id="layer-menu-results">
                {searchViews.length === 0 ? (
                  <p className="layer-menu-empty">{t('layerMenu.empty')}</p>
                ) : (
                  searchViews.map((category) => {
                    const Icon = category.icon
                    return (
                      <section
                        key={category.key}
                        className="layer-menu-search-category"
                        data-category={category.key}
                      >
                        <div className="layer-menu-search-heading">
                          <Icon aria-hidden="true" size={15} />
                          <span>{category.label}</span>
                        </div>
                        {renderGroupList(category.groups)}
                        <div className="layer-menu-category-watermark" aria-hidden="true">
                          <Icon size={180} strokeWidth={0.9} />
                        </div>
                      </section>
                    )
                  })
                )}
              </div>
            ) : (
              <div className="layer-menu-body">
                {categoryViews.map((category) => {
                  const Icon = category.icon
                  const isActive = category.key === activeCategory
                  const count = category.groups.reduce(
                    (total, group) => total + group.members.length,
                    0,
                  )
                  return (
                    <section
                      key={category.key}
                      className={
                        isActive ? 'layer-menu-category is-active' : 'layer-menu-category'
                      }
                      data-category={category.key}
                    >
                      <button
                        type="button"
                        className="layer-menu-category-toggle"
                        onClick={() => {
                          setHoveredLayer(null)
                          setDescribedLayer(null)
                          setActiveCategory(category.key)
                        }}
                        aria-expanded={isActive}
                        aria-controls={`layer-category-${category.key}`}
                      >
                        <span className="layer-menu-category-icon">
                          <Icon aria-hidden="true" size={16} />
                        </span>
                        <span className="layer-menu-category-copy">
                          <span className="layer-menu-category-name">{category.label}</span>
                          <span className="layer-menu-category-count">{count}</span>
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          size={16}
                          className="layer-menu-category-chevron"
                        />
                      </button>
                      <div
                        className="layer-menu-category-body"
                        id={`layer-category-${category.key}`}
                        role="tabpanel"
                        aria-labelledby={`layer-tab-${category.key}`}
                      >
                        {renderGroupList(category.groups)}
                        {/*
                          A phone has no fixed corner for the watermark: the category
                          itself scrolls, so the icon rides at the end of this category's
                          content rather than hovering over the whole popup.
                        */}
                        <div className="layer-menu-category-watermark" aria-hidden="true">
                          <Icon size={180} strokeWidth={0.9} />
                        </div>
                      </div>
                    </section>
                  )
                })}
              </div>
            )}

            {describedLayer ? (
              <section
                className="layer-menu-description"
                id="layer-menu-description"
                role="region"
                aria-label={t('layerMenu.descriptionLabel')}
                aria-live="polite"
              >
                <div className="layer-menu-description-head">
                  <span className="layer-menu-description-name">
                    {describedLayer.label}
                  </span>
                  <button
                    type="button"
                    className="layer-menu-description-close"
                    onClick={() => setDescribedLayer(null)}
                    aria-label={t('layerMenu.closeDescription')}
                    title={t('layerMenu.closeDescription')}
                  >
                    <X aria-hidden="true" size={15} />
                  </button>
                </div>
                <p className="layer-menu-description-text">{describedSummary}</p>
              </section>
            ) : null}

            {hoveredSummary ? (
              <p className="layer-menu-hover" aria-live="polite">
                {hoveredSummary}
              </p>
            ) : null}
          </div>,
          document.body,
        )}
    </>
  )
}
