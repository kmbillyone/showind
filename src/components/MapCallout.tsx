import { useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

/**
 * The flag: a white dot on the probed pixel, a vertical white line, a layer name above
 * a white card, and the reading inside the card.
 *
 * It replaces a card that sat beside the dot wherever there was room. Which side that
 * was changed with the position, so the figure jumped around the dot as the reader
 * scrubbed, and connecting the number to the place was left to the reader twice over. A
 * flag reads one way everywhere: the dot is the place, the line is the tether, the name
 * says what is being read, the card says the reading.
 *
 * The card drags. A static flag answers one pixel; a reader who wants the next pixel over
 * had to dismiss and re-click, which is two precise taps for a small move. Dragging the
 * card moves the dot with it and the reading follows, because the value is sampled from
 * the point, not stored with it. The dot does not jump to the pointer on grab: it keeps
 * the offset it was grabbed with, so the cursor stays where it was inside the card, and
 * the figure is read at the dot rather than at the cursor.
 */
export const MapCallout = ({
  screenX,
  screenY,
  layerName,
  value,
  unit,
  coordinates,
  closeLabel,
  containerWidth,
  containerHeight,
  onClose,
  onMove,
}: {
  screenX: number
  screenY: number
  layerName: string
  /** The layer's figure at the point, already formatted. Null when there is nothing to say. */
  value: string | null
  unit: string
  /** Always shown at the foot of the card, so the reading is pinned to a place. */
  coordinates: string
  closeLabel: string
  containerWidth: number
  containerHeight: number
  onClose: () => void
  /** Client pixels where the dot belongs; the caller turns them into a probe point. */
  onMove: (clientX: number, clientY: number) => void
}) => {
  const rootRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  // Pointer minus dot, in client pixels, fixed for the drag. Keeping it -- rather than
  // putting the dot under the pointer -- is what stops the flag jumping on grab: the
  // cursor stays where it was inside the card, and the dot, the line and the card all
  // translate together from there.
  const grabOffset = useRef<{ x: number; y: number } | null>(null)
  // The stack's own size, so it can be centred on the dot and kept on screen.
  //
  // Measured rather than assumed. The stack's width depends on the layer's name and on
  // how many figures its value prints, so any constant would be wrong for some layer; and
  // a card that runs off the edge of the screen is worse than no card, because the figure
  // it holds is then off the screen with it.
  const [box, setBox] = useState({ width: 0, height: 0 })

  useLayoutEffect(() => {
    const node = cardRef.current
    if (!node) return undefined
    const measure = () => {
      const rect = node.getBoundingClientRect()
      setBox({ width: rect.width, height: rect.height })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [screenX, screenY, layerName, value, unit, coordinates, containerWidth, containerHeight])

  const { width, height } = box
  // Pulled inside the container, leaving the margin. The upper bound subtracts the
  // stack's own size: clamping its *left* edge to the container's right edge puts the
  // whole flag off the screen, which is the thing being prevented.
  const clampX = (x: number) =>
    Math.min(Math.max(x, MARGIN), Math.max(MARGIN, containerWidth - width - MARGIN))
  // Above the dot unless the top edge says otherwise, in which case below it. The line
  // follows: it always runs between the dot and the stack's near edge, so it never
  // crosses the stack and never dangles past the dot.
  const below = height > 0 && screenY - LINE_LENGTH - height < MARGIN
  const x = clampX(screenX - width / 2)
  const y = below ? screenY + LINE_LENGTH : screenY - LINE_LENGTH - height

  return (
    <div
      ref={rootRef}
      className="map-callout"
      style={{ left: `${screenX}px`, top: `${screenY}px` }}
      role="status"
      aria-live="polite"
    >
      {/* The dot, on the probed pixel. Not offset like everything else, because it is the
          one thing here that is not placed. */}
      <span className="map-callout-dot" aria-hidden="true" />

      {/* The tether, dot to stack, always vertical. A fixed length, up or down, so the
          flag reads one way everywhere rather than aiming wherever there is room. */}
      <span
        className={`map-callout-flagline${below ? ' is-below' : ''}`}
        aria-hidden="true"
      />

      <div
        ref={cardRef}
        className="map-callout-stack"
        style={{ left: x - screenX, top: y - screenY }}
      >
        {/* The layer, outside the card and above it, where a heading belongs. On the map
            rather than on the white, so it holds a firm halo to stand off it. */}
        <div className="map-callout-layer">{layerName}</div>
        <div className="map-callout-card">
          <button
            type="button"
            className="map-callout-close"
            aria-label={closeLabel}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              onClose()
            }}
          >
            <X aria-hidden="true" size={14} />
          </button>
          {/* The whole card body is the handle. Pointer capture keeps the drag even when
              the pointer outruns the card, and touch-action none keeps a touch drag from
              scrolling the page instead of moving the dot. */}
          <div
            className="map-callout-body"
            style={{ touchAction: 'none', cursor: dragging ? 'grabbing' : 'grab' }}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              event.preventDefault()
              const root = rootRef.current?.getBoundingClientRect()
              // Where the pointer is relative to the dot, kept for the whole drag. The
              // root sits with its origin on the dot, so this difference is the grab
              // offset with no other measurement.
              grabOffset.current = root
                ? { x: event.clientX - root.left, y: event.clientY - root.top }
                : { x: 0, y: 0 }
              event.currentTarget.setPointerCapture(event.pointerId)
              setDragging(true)
            }}
            onPointerMove={(event) => {
              if (!dragging) return
              const offset = grabOffset.current ?? { x: 0, y: 0 }
              onMove(event.clientX - offset.x, event.clientY - offset.y)
            }}
            onPointerUp={() => {
              grabOffset.current = null
              setDragging(false)
            }}
            onPointerCancel={() => {
              grabOffset.current = null
              setDragging(false)
            }}
          >
            {value !== null ? (
              <div className="map-callout-reading">
                <span className="map-callout-value">{value}</span>
                <span className="map-callout-unit">{unit}</span>
              </div>
            ) : null}
            <div className="map-callout-coords">{coordinates}</div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** The tether's length, dot to stack. Fixed, so the flag reads one way everywhere. */
const LINE_LENGTH = 56

/** How close to the edge of the map the stack is allowed to come. */
const MARGIN = 8
