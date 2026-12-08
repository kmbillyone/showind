import type { Callout } from './types'

export interface ScreenRect {
  left: number
  top: number
  width: number
  height: number
}

export interface CalloutLayoutAnchor {
  id: string
  x: number
  y: number
}

export interface CalloutLayoutSize {
  width: number
  height: number
}

export interface CalloutLayoutPosition {
  /** Label's top-left in the map stage. */
  left: number
  top: number
  /** The anchor the tether starts at. */
  anchorX: number
  anchorY: number
  /** Where the tether meets the label. */
  lineX: number
  lineY: number
  /** True when the anchor is outside the viewport and the label is replaced by an arrow. */
  edge: boolean
  /** Direction to point the edge arrow, in degrees, when `edge` is true. */
  edgeAngle: number
  edgeX: number
  edgeY: number
  visible: boolean
}

export interface CalloutLayoutInput {
  anchors: CalloutLayoutAnchor[]
  sizes: Record<string, CalloutLayoutSize>
  viewport: { width: number; height: number }
  avoid: ScreenRect[]
  placement?: Callout['placement']
  /** The label count that may be displayed; extra anchors become numbered dots only. */
  maxLabels?: number
  margin?: number
  /** Minimum distance between the anchor and the label's nearest edge. */
  gap?: number
}

const intersects = (left: ScreenRect, right: ScreenRect): boolean =>
  left.left < right.left + right.width &&
  left.left + left.width > right.left &&
  left.top < right.top + right.height &&
  left.top + left.height > right.top

const overlapArea = (left: ScreenRect, right: ScreenRect): number => {
  const width = Math.max(
    0,
    Math.min(left.left + left.width, right.left + right.width) - Math.max(left.left, right.left),
  )
  const height = Math.max(
    0,
    Math.min(left.top + left.height, right.top + right.height) - Math.max(left.top, right.top),
  )
  return width * height
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max)

const edgePoint = (
  x: number,
  y: number,
  width: number,
  height: number,
  margin: number,
): { x: number; y: number; angle: number } => {
  const cx = width / 2
  const cy = height / 2
  const dx = x - cx
  const dy = y - cy
  if (dx === 0 && dy === 0) return { x: cx, y: margin, angle: 0 }
  const scale = Math.min(
    Math.abs((cx - margin) / (dx || Number.EPSILON)),
    Math.abs((cy - margin) / (dy || Number.EPSILON)),
  )
  return {
    x: clamp(cx + dx * scale, margin, width - margin),
    y: clamp(cy + dy * scale, margin, height - margin),
    angle: (Math.atan2(dy, dx) * 180) / Math.PI,
  }
}

const candidate = (
  side: 'top' | 'right' | 'bottom' | 'left',
  anchorX: number,
  anchorY: number,
  size: CalloutLayoutSize,
  gap: number,
): { left: number; top: number; lineX: number; lineY: number; sideLength: number } => {
  switch (side) {
    case 'top':
      return {
        left: anchorX - size.width / 2,
        top: anchorY - gap - size.height,
        lineX: anchorX,
        lineY: anchorY - gap,
        sideLength: size.height,
      }
    case 'right':
      return {
        left: anchorX + gap,
        top: anchorY - size.height / 2,
        lineX: anchorX + gap,
        lineY: anchorY,
        sideLength: size.width,
      }
    case 'bottom':
      return {
        left: anchorX - size.width / 2,
        top: anchorY + gap,
        lineX: anchorX,
        lineY: anchorY + gap,
        sideLength: size.height,
      }
    case 'left':
    default:
      return {
        left: anchorX - gap - size.width,
        top: anchorY - size.height / 2,
        lineX: anchorX - gap,
        lineY: anchorY,
        sideLength: size.width,
      }
  }
}

/**
 * Place callout labels without covering the panel, the controls or one another.
 *
 * The calculation is pure and uses measured boxes, so the component only has to project
 * the anchors and pass the results in. It is deliberately deterministic: a slightly
 * longer tether is preferred over a label that moves by a pixel every frame.
 */
export const layoutCallouts = ({
  anchors,
  sizes,
  viewport,
  avoid,
  placement = 'auto',
  maxLabels = 4,
  margin = 10,
  gap = 18,
}: CalloutLayoutInput): Record<string, CalloutLayoutPosition> => {
  const placed: ScreenRect[] = [...avoid]
  const result: Record<string, CalloutLayoutPosition> = {}
  let labelled = 0

  for (const anchor of anchors) {
    const size = sizes[anchor.id] ?? { width: 0, height: 0 }
    const offscreen =
      anchor.x < -margin ||
      anchor.y < -margin ||
      anchor.x > viewport.width + margin ||
      anchor.y > viewport.height + margin
    if (offscreen) {
      const edge = edgePoint(anchor.x, anchor.y, viewport.width, viewport.height, margin)
      result[anchor.id] = {
        left: edge.x,
        top: edge.y,
        anchorX: edge.x,
        anchorY: edge.y,
        lineX: edge.x,
        lineY: edge.y,
        edge: true,
        edgeAngle: edge.angle,
        edgeX: edge.x,
        edgeY: edge.y,
        visible: false,
      }
      continue
    }
    if (labelled >= maxLabels) {
      result[anchor.id] = {
        left: anchor.x,
        top: anchor.y,
        anchorX: anchor.x,
        anchorY: anchor.y,
        lineX: anchor.x,
        lineY: anchor.y,
        edge: false,
        edgeAngle: 0,
        edgeX: anchor.x,
        edgeY: anchor.y,
        visible: false,
      }
      continue
    }
    labelled += 1

    const sides: ('top' | 'right' | 'bottom' | 'left')[] =
      placement === 'auto' ? ['top', 'right', 'bottom', 'left'] : [placement]
    let best: {
      side: 'top' | 'right' | 'bottom' | 'left'
      left: number
      top: number
      lineX: number
      lineY: number
      score: number
    } | null = null
    for (const side of sides) {
      for (const offset of [gap, gap + 20, gap + 40, gap + 68, gap + 96]) {
        const proposal = candidate(side, anchor.x, anchor.y, size, offset)
        const box = {
          left: proposal.left,
          top: proposal.top,
          width: size.width,
          height: size.height,
        }
        const outside =
          box.left < margin ||
          box.top < margin ||
          box.left + box.width > viewport.width - margin ||
          box.top + box.height > viewport.height - margin
        const collision = placed.reduce((sum, rect) => sum + overlapArea(box, rect), 0)
        const score =
          (outside ? 1_000_000 : 0) +
          collision * 20 +
          proposal.sideLength +
          offset * 0.2 +
          (side === sides[0] ? 0 : 3)
        if (!best || score < best.score) {
          best = { side, ...proposal, score }
        }
      }
    }
    const fallback = best ?? {
      side: 'top' as const,
      ...candidate('top', anchor.x, anchor.y, size, gap),
      score: 0,
    }
    const box = {
      left: clamp(fallback.left, margin, Math.max(margin, viewport.width - size.width - margin)),
      top: clamp(fallback.top, margin, Math.max(margin, viewport.height - size.height - margin)),
      width: size.width,
      height: size.height,
    }
    placed.push(box)
    result[anchor.id] = {
      left: box.left,
      top: box.top,
      anchorX: anchor.x,
      anchorY: anchor.y,
      lineX: fallback.lineX,
      lineY: fallback.lineY,
      edge: false,
      edgeAngle: 0,
      edgeX: anchor.x,
      edgeY: anchor.y,
      visible: true,
    }
  }

  return result
}

export const rectFromElement = (element: Element | null): ScreenRect | null => {
  if (!element) return null
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

export const intersectsRect = intersects
