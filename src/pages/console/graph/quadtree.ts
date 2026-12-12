export type HitItem = { id: string; x: number; y: number; r: number }

type Cell = {
  x: number
  y: number
  w: number
  h: number
  items: HitItem[]
  kids: Cell[] | null
}

const CAP = 8
const MAX_DEPTH = 12

function makeCell(x: number, y: number, w: number, h: number): Cell {
  return { x, y, w, h, items: [], kids: null }
}

function circleHitsRect(cx: number, cy: number, r: number, x: number, y: number, w: number, h: number) {
  const nx = Math.max(x, Math.min(cx, x + w))
  const ny = Math.max(y, Math.min(cy, y + h))
  const dx = cx - nx
  const dy = cy - ny
  return dx * dx + dy * dy <= r * r
}

/**
 * Point quadtree used only for pointer hit-testing.
 * The force layout keeps a separate Barnes-Hut tree inside the simulation.
 */
export class PointIndex {
  private root: Cell | null = null
  maxR = 0
  size = 0

  constructor(items: HitItem[] = []) {
    if (items.length) this.build(items)
  }

  build(items: HitItem[]) {
    this.size = items.length
    this.maxR = 0
    if (!items.length) {
      this.root = null
      return
    }
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const item of items) {
      this.maxR = Math.max(this.maxR, item.r)
      minX = Math.min(minX, item.x)
      minY = Math.min(minY, item.y)
      maxX = Math.max(maxX, item.x)
      maxY = Math.max(maxY, item.y)
    }
    const pad = Math.max(8, this.maxR)
    this.root = makeCell(minX - pad, minY - pad, Math.max(1, maxX - minX) + pad * 2, Math.max(1, maxY - minY) + pad * 2)
    for (const item of items) this.insert(this.root, item, 0)
  }

  private insert(cell: Cell, item: HitItem, depth: number) {
    if (cell.kids) {
      this.insert(this.child(cell, item.x, item.y), item, depth + 1)
      return
    }
    cell.items.push(item)
    if (cell.items.length <= CAP || depth >= MAX_DEPTH) return
    cell.kids = this.split(cell)
    const parked = cell.items
    cell.items = []
    for (const parkedItem of parked) this.insert(this.child(cell, parkedItem.x, parkedItem.y), parkedItem, depth + 1)
  }

  private split(cell: Cell) {
    const hw = cell.w / 2
    const hh = cell.h / 2
    return [
      makeCell(cell.x, cell.y, hw, hh),
      makeCell(cell.x + hw, cell.y, hw, hh),
      makeCell(cell.x, cell.y + hh, hw, hh),
      makeCell(cell.x + hw, cell.y + hh, hw, hh),
    ]
  }

  private child(cell: Cell, x: number, y: number) {
    const kids = cell.kids!
    const right = x >= cell.x + cell.w / 2
    const bottom = y >= cell.y + cell.h / 2
    return kids[(bottom ? 2 : 0) + (right ? 1 : 0)]
  }

  queryCircle(x: number, y: number, radius: number) {
    const found: HitItem[] = []
    if (!this.root || radius < 0) return found
    this.walk(this.root, x, y, radius, found)
    return found
  }

  private walk(cell: Cell, x: number, y: number, radius: number, found: HitItem[]) {
    if (!circleHitsRect(x, y, radius, cell.x, cell.y, cell.w, cell.h)) return
    for (const item of cell.items) found.push(item)
    if (!cell.kids) return
    for (const kid of cell.kids) this.walk(kid, x, y, radius, found)
  }
}

export function hitTest(index: PointIndex, x: number, y: number, slop = 0): HitItem | null {
  if (!index.size) return null
  const reach = index.maxR + Math.max(0, slop)
  const candidates = index.queryCircle(x, y, reach)
  let best: HitItem | null = null
  let bestD = Infinity
  for (const item of candidates) {
    const d = Math.hypot(item.x - x, item.y - y)
    const limit = item.r + slop
    if (d > limit) continue
    if (d < bestD - 1e-6 || (best && Math.abs(d - bestD) <= 1e-6 && item.r < best.r)) {
      best = item
      bestD = d
    }
  }
  return best
}
