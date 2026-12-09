import type { MemoryEdge, MemoryNode } from './types'

export type SimBody = {
  x: number
  y: number
  vx: number
  vy: number
  mass: number
  pin: boolean
}

export type SimLink = { a: number; b: number; rest: number }

export type SimState = {
  bodies: SimBody[]
  links: SimLink[]
}

const REPULSE = 3200
const SOFT = 40
const SPRING = 0.018
const CENTER = 0.01
const DAMP = 0.84
const MAX_SPEED = 28
const THETA = 0.85

type FCell = {
  x: number
  y: number
  w: number
  h: number
  cx: number
  cy: number
  mass: number
  count: number
  index: number
  nw: FCell | null
  ne: FCell | null
  sw: FCell | null
  se: FCell | null
}

function makeCell(x: number, y: number, w: number, h: number): FCell {
  return { x, y, w, h, cx: 0, cy: 0, mass: 0, count: 0, index: -1, nw: null, ne: null, sw: null, se: null }
}

function absorb(cell: FCell, body: SimBody) {
  const mass = cell.mass + body.mass
  if (mass > 0) {
    cell.cx = (cell.cx * cell.mass + body.x * body.mass) / mass
    cell.cy = (cell.cy * cell.mass + body.y * body.mass) / mass
  }
  cell.mass = mass
}

function ensureKids(cell: FCell) {
  if (cell.nw) return
  const hw = cell.w / 2
  const hh = cell.h / 2
  cell.nw = makeCell(cell.x, cell.y, hw, hh)
  cell.ne = makeCell(cell.x + hw, cell.y, hw, hh)
  cell.sw = makeCell(cell.x, cell.y + hh, hw, hh)
  cell.se = makeCell(cell.x + hw, cell.y + hh, hw, hh)
}

function childOf(cell: FCell, body: SimBody) {
  const right = body.x >= cell.x + cell.w / 2
  const bottom = body.y >= cell.y + cell.h / 2
  if (!right && !bottom) return cell.nw!
  if (right && !bottom) return cell.ne!
  if (!right && bottom) return cell.sw!
  return cell.se!
}

export function seedLayout(count: number) {
  const xy = new Float32Array(Math.max(0, count) * 2)
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < count; i += 1) {
    const radius = 16 * Math.sqrt(i + 1)
    const angle = i * golden
    xy[i * 2] = Math.cos(angle) * radius
    xy[i * 2 + 1] = Math.sin(angle) * radius * 0.92
  }
  return xy
}

export function createSimulation(
  nodes: Pick<MemoryNode, 'id' | 'degree'>[],
  edges: Pick<MemoryEdge, 'source' | 'target' | 'kind'>[],
  xy: ArrayLike<number>
): SimState {
  const index = new Map(nodes.map((node, i) => [node.id, i]))
  const bodies: SimBody[] = nodes.map((node, i) => ({
    x: Number(xy[i * 2]) || 0,
    y: Number(xy[i * 2 + 1]) || 0,
    vx: 0,
    vy: 0,
    mass: 1 + node.degree * 0.35,
    pin: false,
  }))
  const links: SimLink[] = []
  for (const edge of edges) {
    const a = index.get(edge.source)
    const b = index.get(edge.target)
    if (a == null || b == null || a === b) continue
    links.push({ a, b, rest: edge.kind === 'version' ? 62 : 92 })
  }
  return { bodies, links }
}

function insert(cell: FCell, bodies: SimBody[], index: number, depth: number) {
  const body = bodies[index]
  if (cell.count === 0) {
    cell.index = index
    cell.count = 1
    cell.mass = body.mass
    cell.cx = body.x
    cell.cy = body.y
    return
  }
  if (depth >= 16 || cell.w < 1 || cell.h < 1) {
    absorb(cell, body)
    cell.count += 1
    return
  }
  if (!cell.nw) {
    const old = cell.index
    cell.index = -1
    ensureKids(cell)
    if (old >= 0) insert(childOf(cell, bodies[old]), bodies, old, depth + 1)
  }
  insert(childOf(cell, body), bodies, index, depth + 1)
  absorb(cell, body)
  cell.count += 1
}

function applyForce(fx: Float64Array, fy: Float64Array, index: number, dx: number, dy: number, dist: number, dist2: number, mass: number) {
  const scale = Math.min(48, (REPULSE * mass) / (dist2 + SOFT))
  fx[index] += (dx / dist) * scale
  fy[index] += (dy / dist) * scale
}

function repel(cell: FCell | null, bodies: SimBody[], index: number, fx: Float64Array, fy: Float64Array) {
  if (!cell || cell.count === 0) return
  const body = bodies[index]
  const dx = body.x - cell.cx
  const dy = body.y - cell.cy
  const dist2 = dx * dx + dy * dy
  const dist = Math.sqrt(dist2) + 0.15
  const inside = body.x >= cell.x && body.x <= cell.x + cell.w && body.y >= cell.y && body.y <= cell.y + cell.h
  if (!cell.nw) {
    if (cell.index === index && cell.count === 1) return
    applyForce(fx, fy, index, dx, dy, dist, dist2, cell.mass)
    return
  }
  if (!inside && cell.w / dist < THETA) {
    applyForce(fx, fy, index, dx, dy, dist, dist2, cell.mass)
    return
  }
  repel(cell.nw, bodies, index, fx, fy)
  repel(cell.ne, bodies, index, fx, fy)
  repel(cell.sw, bodies, index, fx, fy)
  repel(cell.se, bodies, index, fx, fy)
}

/** One Barnes-Hut force step. Returns mean squared speed of unpinned bodies. */
export function stepSimulation(state: SimState) {
  const { bodies, links } = state
  const n = bodies.length
  if (!n) return 0
  for (const body of bodies) {
    if (!Number.isFinite(body.x) || !Number.isFinite(body.y)) {
      body.x = 0
      body.y = 0
      body.vx = 0
      body.vy = 0
    }
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const body of bodies) {
    minX = Math.min(minX, body.x)
    minY = Math.min(minY, body.y)
    maxX = Math.max(maxX, body.x)
    maxY = Math.max(maxY, body.y)
  }
  const pad = 12
  const root = makeCell(minX - pad, minY - pad, Math.max(1, maxX - minX) + pad * 2, Math.max(1, maxY - minY) + pad * 2)
  for (let i = 0; i < n; i += 1) insert(root, bodies, i, 0)

  const fx = new Float64Array(n)
  const fy = new Float64Array(n)
  for (let i = 0; i < n; i += 1) repel(root, bodies, i, fx, fy)

  for (const link of links) {
    const a = bodies[link.a]
    const b = bodies[link.b]
    let dx = b.x - a.x
    let dy = b.y - a.y
    let dist = Math.hypot(dx, dy)
    if (dist < 0.01) {
      dx = 0.01
      dist = 0.01
    }
    const mag = SPRING * (dist - link.rest)
    const ux = (dx / dist) * mag
    const uy = (dy / dist) * mag
    fx[link.a] += ux
    fy[link.a] += uy
    fx[link.b] -= ux
    fy[link.b] -= uy
  }

  let energy = 0
  let moving = 0
  for (let i = 0; i < n; i += 1) {
    const body = bodies[i]
    if (body.pin) {
      body.vx = 0
      body.vy = 0
      continue
    }
    fx[i] -= body.x * CENTER
    fy[i] -= body.y * CENTER
    body.vx = (body.vx + fx[i] / body.mass) * DAMP
    body.vy = (body.vy + fy[i] / body.mass) * DAMP
    const speed = Math.hypot(body.vx, body.vy)
    if (speed > MAX_SPEED) {
      body.vx = (body.vx / speed) * MAX_SPEED
      body.vy = (body.vy / speed) * MAX_SPEED
    }
    body.x += body.vx
    body.y += body.vy
    energy += body.vx * body.vx + body.vy * body.vy
    moving += 1
  }
  return moving ? energy / moving : 0
}
