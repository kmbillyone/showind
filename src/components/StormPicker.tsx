import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { TropicalStorm } from '../types/weather'
import type { Language } from '../lib/i18n'
import { displayName, groupByRegion } from '../lib/stormRegions'
import { hasAgencyName } from '../lib/storms'

/**
 * Choose which cyclone the panel is about, grouped by the sea it is in.
 *
 * A menu rather than a select because the storms are grouped, and a native select cannot
 * group -- it would flatten every basin into one alphabetical list and lose the only thing
 * that makes a list of a dozen systems navigable. Portalled to the body and fixed under the
 * control that opened it, like the map-layer menu, so it reads as an overlay attached to the
 * storm name rather than a dialog that hides the map.
 *
 * Escape, a click outside and choosing a storm all close it. A reader who opened this by
 * accident should not have to find a close button.
 */
export const StormPicker = ({
  storms,
  selected,
  language,
  anchorRef,
  onSelect,
  onClose,
}: {
  storms: TropicalStorm[]
  selected: TropicalStorm | null
  language: Language
  /**
   * The control the menu hangs from: the storm name in the panel, or the corner storm
   * button once the panel has been dismissed.
   */
  anchorRef: React.RefObject<HTMLElement | null>
  onSelect: (storm: TropicalStorm) => void
  onClose: () => void
}) => {
  const menuRef = useRef<HTMLDivElement>(null)
  const items = useRef(new Map<string, HTMLButtonElement>())
  const onCloseRef = useRef(onClose)
  const selectedId = selected?.id ?? null
  const [menuBox, setMenuBox] = useState<{
    left: number
    top: number
    width: number
    maxHeight: number
  } | null>(null)

  // Measure from the opening control rather than pinning the menu to a corner. The storm
  // name moves with the panel and the corner button with the viewport, so a position read
  // once would go stale.
  useLayoutEffect(() => {
    const update = () => {
      const anchor = anchorRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const margin = 12
      const width = Math.min(
        Math.max(260, rect.width),
        window.innerWidth - margin * 2,
      )
      const left = Math.max(
        margin,
        Math.min(rect.left, window.innerWidth - margin - width),
      )
      const top = rect.bottom + 8
      const maxHeight = Math.max(
        120,
        Math.min(420, window.innerHeight - top - margin),
      )
      setMenuBox({ left, top, width, maxHeight })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [anchorRef])

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const selectedItem = selectedId ? items.current.get(selectedId) : null
    const first = items.current.values().next().value
    ;(selectedItem ?? first)?.focus()

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onCloseRef.current()
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return
      onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [anchorRef, selectedId])

  const groups = groupByRegion(
    // Unnamed single-point tracks are tracker detections no agency picked up -- frequently
    // noise like 28W, a lone point with no forecast to scrub and no position outside its
    // own hour to fly to. Listing them beside real cyclones invites selecting a storm the
    // map cannot show. They stay in the run itself, where the steering fit and the
    // advisory still see them; they just do not get offered as something to look at. A
    // named singleton stays: a real system with one point is still a real system.
    storms.filter((storm) => hasAgencyName(storm) || storm.points.length > 1),
  )

  const orderedItems = (): HTMLButtonElement[] =>
    [...items.current.values()].filter((item) => !item.disabled)

  const move = (direction: 1 | -1) => {
    const list = orderedItems()
    if (list.length === 0) return
    const current = list.indexOf(document.activeElement as HTMLButtonElement)
    const next = current === -1
      ? 0
      : (current + direction + list.length) % list.length
    list[next]?.focus()
  }

  const close = () => {
    onCloseRef.current()
    anchorRef.current?.focus()
  }

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      move(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      move(-1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      orderedItems()[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      const list = orderedItems()
      list[list.length - 1]?.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Tab') {
      // The menu is portalled at the end of the body. Letting Tab continue from there would
      // put the reader at the end of the document; return to the anchor instead.
      close()
    }
  }

  return createPortal(
    <div
      ref={menuRef}
      className="storm-picker"
      role="listbox"
      aria-label={language === 'zh-Hant' ? '選擇熱帶氣旋' : 'Choose a tropical cyclone'}
      style={
        menuBox
          ? {
              left: menuBox.left,
              top: menuBox.top,
              width: menuBox.width,
              maxHeight: menuBox.maxHeight,
            }
          : { visibility: 'hidden' }
      }
      onKeyDown={onMenuKeyDown}
    >
      <div className="storm-picker-list">
        {groups.map((group) => {
          const label =
            group.key === 'other'
              ? language === 'zh-Hant'
                ? '其他海域'
                : 'Other basins'
              : REGION_LABEL(group.key, language)
          return (
            <section key={group.key} className="storm-picker-group" role="group" aria-label={label}>
              <h3 className="storm-picker-region">{label}</h3>
              {group.storms.map((storm) => (
                <button
                  key={storm.id}
                  ref={(element) => {
                    if (element) items.current.set(storm.id, element)
                    else items.current.delete(storm.id)
                  }}
                  type="button"
                  role="option"
                  aria-selected={storm.id === selected?.id}
                  className={[
                    'storm-picker-item',
                    storm.id === selected?.id ? 'is-selected' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => {
                    onSelect(storm)
                    onCloseRef.current()
                  }}
                >
                  {displayName(storm, language)}
                </button>
              ))}
            </section>
          )
        })}
      </div>
    </div>,
    document.body,
  )
}

const REGION_LABEL = (key: string, language: Language): string => {
  const labels: Record<string, [string, string]> = {
    scs: ['South China Sea', '南海'],
    wp: ['West Pacific', '西北太平洋'],
    ep: ['East Pacific', '東太平洋'],
    np: ['North Pacific', '北太平洋'],
    sp: ['South Pacific', '南太平洋'],
    io: ['Indian Ocean', '印度洋'],
  }
  const entry = labels[key]
  if (!entry) return key
  return language === 'zh-Hant' ? entry[1] : entry[0]
}
