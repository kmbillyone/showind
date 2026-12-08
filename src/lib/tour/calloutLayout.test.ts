import { describe, expect, it } from 'vitest'
import { layoutCallouts } from './calloutLayout'

const viewport = { width: 1200, height: 800 }
const size = { width: 160, height: 48 }

describe('callout layout', () => {
  it('keeps labels on screen and apart from the panel', () => {
    const layout = layoutCallouts({
      anchors: [
        { id: 'a', x: 600, y: 400 },
        { id: 'b', x: 620, y: 420 },
        { id: 'c', x: 640, y: 440 },
      ],
      sizes: { a: size, b: size, c: size },
      viewport,
      avoid: [{ left: 0, top: 70, width: 360, height: 600 }],
      maxLabels: 4,
    })
    for (const position of Object.values(layout)) {
      expect(position.left).toBeGreaterThanOrEqual(10)
      expect(position.top).toBeGreaterThanOrEqual(10)
      expect(position.left + size.width).toBeLessThanOrEqual(viewport.width - 10)
      expect(position.top + size.height).toBeLessThanOrEqual(viewport.height - 10)
    }
    const boxes = Object.values(layout).map((position) => ({
      left: position.left,
      top: position.top,
      width: size.width,
      height: size.height,
    }))
    for (let index = 0; index < boxes.length; index += 1) {
      for (let other = index + 1; other < boxes.length; other += 1) {
        const left = boxes[index]
        const right = boxes[other]
        const overlap =
          left.left < right.left + right.width &&
          left.left + left.width > right.left &&
          left.top < right.top + right.height &&
          left.top + left.height > right.top
        expect(overlap).toBe(false)
      }
    }
  })

  it('turns an off-screen anchor into an edge arrow', () => {
    const layout = layoutCallouts({
      anchors: [{ id: 'far', x: 1800, y: 400 }],
      sizes: { far: size },
      viewport,
      avoid: [],
    })
    expect(layout.far.edge).toBe(true)
    expect(layout.far.visible).toBe(false)
    expect(layout.far.edgeX).toBeLessThan(viewport.width)
    expect(layout.far.edgeY).toBeGreaterThan(0)
  })

  it('limits displayed labels on a phone', () => {
    const layout = layoutCallouts({
      anchors: [
        { id: 'a', x: 100, y: 100 },
        { id: 'b', x: 300, y: 200 },
        { id: 'c', x: 500, y: 300 },
      ],
      sizes: { a: size, b: size, c: size },
      viewport: { width: 375, height: 700 },
      avoid: [],
      maxLabels: 2,
    })
    expect(layout.a.visible).toBe(true)
    expect(layout.b.visible).toBe(true)
    expect(layout.c.visible).toBe(false)
  })

  it('honours an explicit placement when there is room', () => {
    const layout = layoutCallouts({
      anchors: [{ id: 'a', x: 600, y: 400 }],
      sizes: { a: size },
      viewport,
      avoid: [],
      placement: 'right',
    })
    expect(layout.a.left).toBeGreaterThan(600)
  })
})
