import { describe, expect, it } from 'vitest'
import { PointIndex, hitTest, type HitItem } from './quadtree'

function brute(items: HitItem[], x: number, y: number, slop: number) {
  let best: HitItem | null = null
  let bestD = Infinity
  for (const item of items) {
    const d = Math.hypot(item.x - x, item.y - y)
    if (d <= item.r + slop && d < bestD) {
      best = item
      bestD = d
    }
  }
  return best?.id || null
}

describe('spatial index', () => {
  it('returns nothing for an empty index and misses far from a point', () => {
    expect(hitTest(new PointIndex(), 0, 0, 0)).toBeNull()
    const index = new PointIndex([{ id: 'a', x: 10, y: 10, r: 4 }])
    expect(hitTest(index, 80, 80, 0)).toBeNull()
    expect(hitTest(index, 10, 10, 0)?.id).toBe('a')
  })

  it('picks the closest node when two circles overlap', () => {
    const items: HitItem[] = [
      { id: 'wide', x: 0, y: 0, r: 20 },
      { id: 'near', x: 8, y: 0, r: 6 },
    ]
    const index = new PointIndex(items)
    expect(hitTest(index, 8, 0, 0)?.id).toBe('near')
    expect(hitTest(index, 0, 0, 0)?.id).toBe('wide')
  })

  it('matches a brute-force hit test across a crowd of points', () => {
    const items: HitItem[] = []
    for (let i = 0; i < 180; i += 1) {
      items.push({ id: `n${i}`, x: (i % 18) * 12, y: Math.floor(i / 18) * 14, r: 4 + (i % 3) })
    }
    const index = new PointIndex(items)
    const probes = [
      [0, 0],
      [12, 14],
      [40.2, 18.4],
      [200, 10],
      [90, 70],
      [-20, -20],
    ]
    for (const [x, y] of probes) {
      expect(hitTest(index, x, y, 2)?.id || null).toBe(brute(items, x, y, 2))
    }
  })

  it('uses slop so a near miss still hits', () => {
    const index = new PointIndex([{ id: 'a', x: 0, y: 0, r: 5 }])
    expect(hitTest(index, 9, 0, 0)).toBeNull()
    expect(hitTest(index, 9, 0, 4)?.id).toBe('a')
  })
})
