import { describe, expect, it } from 'vitest'
import { MAX_ZOOM, MIN_ZOOM, clampZoom, fitCamera, panBy, screenToWorld, viewPadding, worldToScreen, zoomAt } from './viewport'

describe('viewport', () => {
  it('round-trips a world point through the camera', () => {
    const cam = { x: 30, y: -12, k: 1.5 }
    const screen = worldToScreen(cam, 12, 40)
    const world = screenToWorld(cam, screen.x, screen.y)
    expect(world.x).toBeCloseTo(12)
    expect(world.y).toBeCloseTo(40)
  })

  it('zooms toward the cursor and keeps that world point fixed', () => {
    const cam = { x: 10, y: 20, k: 1 }
    const world = screenToWorld(cam, 100, 80)
    const next = zoomAt(cam, 100, 80, 1.8)
    const screen = worldToScreen(next, world.x, world.y)
    expect(next.k).toBeCloseTo(1.8)
    expect(screen.x).toBeCloseTo(100)
    expect(screen.y).toBeCloseTo(80)
  })

  it('clamps zoom without letting the cursor point drift', () => {
    const cam = { x: 0, y: 0, k: 2 }
    const world = screenToWorld(cam, 40, 50)
    const next = zoomAt(cam, 40, 50, 10)
    const screen = worldToScreen(next, world.x, world.y)
    expect(next.k).toBe(MAX_ZOOM)
    expect(screen.x).toBeCloseTo(40)
    expect(screen.y).toBeCloseTo(50)
    expect(clampZoom(0)).toBe(MIN_ZOOM)
    expect(panBy(cam, 5, -3)).toEqual({ x: 5, y: -3, k: 2 })
  })

  it('keeps a phone-width graph in the middle instead of a left column', () => {
    const phone = viewPadding(390, 844)
    const desktop = viewPadding(1280, 800, false)
    expect(phone.left).toBeLessThan(48)
    expect(phone.right).toBeLessThan(48)
    expect(desktop.left).toBeGreaterThan(phone.left)
    const cam = fitCamera(
      [
        { x: 0, y: 0 },
        { x: 200, y: 80 },
      ],
      390,
      844,
      phone
    )
    const mid = worldToScreen(cam, 100, 40)
    expect(mid.x).toBeGreaterThan(80)
    expect(mid.x).toBeLessThan(310)
  })

  it('fits points inside the padded view', () => {
    const cam = fitCamera(
      [
        { x: 0, y: 0 },
        { x: 100, y: 50 },
      ],
      300,
      200,
      20
    )
    expect(cam.k).toBeCloseTo(2.6)
    const a = worldToScreen(cam, 0, 0)
    const b = worldToScreen(cam, 100, 50)
    for (const point of [a, b]) {
      expect(point.x).toBeGreaterThanOrEqual(20 - 0.01)
      expect(point.x).toBeLessThanOrEqual(280 + 0.01)
      expect(point.y).toBeGreaterThanOrEqual(20 - 0.01)
      expect(point.y).toBeLessThanOrEqual(180 + 0.01)
    }
  })
})
