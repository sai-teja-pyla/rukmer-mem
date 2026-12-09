import { describe, expect, it } from 'vitest'
import { buildMemoryGraph } from './buildGraph'
import { hitTest, PointIndex } from './quadtree'
import { createSimulation, stepSimulation } from './simulate'
import type { ApiGraph } from './types'

function synthetic(count: number): ApiGraph {
  const edges = []
  for (let i = 0; i < count; i += 1) {
    const chain = i % 23 === 0 || i % 23 === 1
    const tag = chain ? 'u_me' : i % 11 === 0 ? 'tm_crew' : i % 7 === 0 ? 'org_acme' : 'u_me'
    edges.push({
      id: `f${i}`,
      label: chain ? 'prefers' : i % 5 === 0 ? 'lives_in' : 'owns',
      subject: chain ? 'User' : i % 4 === 0 ? 'User' : `Ada ${i % 30}`,
      object: chain ? (i % 23 === 0 ? `old ${i}` : `new ${i}`) : `item ${i % 40}`,
      isLatest: i % 23 !== 0,
      containerTag: tag,
      recordedAt: new Date(Date.UTC(2024, 0, 1) + i * 3_600_000).toISOString(),
      originalText: `User: memory ${i} about item ${i % 40}`,
    })
  }
  return { nodes: [], edges }
}

describe('graph performance', () => {
  it('builds, indexes, and steps 2000 memories quickly', () => {
    const started = performance.now()
    const model = buildMemoryGraph(synthetic(2000), { space: 'all', memoryScope: 'all' })
    const built = performance.now() - started
    expect(model.nodes.length).toBe(2000)
    expect(model.edges.some((edge) => edge.kind === 'version')).toBe(true)
    expect(model.nodes.every((node) => !/^user\b/i.test(node.label))).toBe(true)
    expect(built).toBeLessThan(800)

    const items = model.nodes.map((node, index) => ({
      id: node.id,
      x: (index % 50) * 18,
      y: Math.floor(index / 50) * 18,
      r: node.radius,
    }))
    const indexStarted = performance.now()
    const index = new PointIndex(items)
    let hits = 0
    for (let i = 0; i < 400; i += 1) {
      const found = hitTest(index, (i % 50) * 18, Math.floor(i / 50) * 18, 2)
      if (found) hits += 1
    }
    const indexed = performance.now() - indexStarted
    expect(hits).toBeGreaterThan(300)
    expect(indexed).toBeLessThan(500)

    const xy = new Float32Array(model.nodes.length * 2)
    model.nodes.forEach((node, i) => {
      xy[i * 2] = (i % 50) * 18
      xy[i * 2 + 1] = Math.floor(i / 50) * 18
    })
    const sim = createSimulation(model.nodes, model.edges, xy)
    sim.bodies[0].pin = true
    const pinnedX = sim.bodies[0].x
    const simStarted = performance.now()
    for (let step = 0; step < 8; step += 1) stepSimulation(sim)
    const simulated = performance.now() - simStarted
    expect(sim.bodies[0].x).toBeCloseTo(pinnedX)
    expect(sim.bodies.every((body) => Number.isFinite(body.x) && Number.isFinite(body.y))).toBe(true)
    expect(simulated).toBeLessThan(2500)
  })

  it('pushes nearby nodes apart and leaves a pinned node in place', () => {
    const loose = createSimulation(
      [
        { id: 'a', degree: 0 },
        { id: 'b', degree: 0 },
      ],
      [],
      Float32Array.from([0, 0, 2, 0])
    )
    const before = Math.abs(loose.bodies[0].x - loose.bodies[1].x)
    for (let step = 0; step < 20; step += 1) stepSimulation(loose)
    expect(Math.abs(loose.bodies[0].x - loose.bodies[1].x)).toBeGreaterThan(before)

    const pinned = createSimulation(
      [
        { id: 'a', degree: 1 },
        { id: 'b', degree: 1 },
      ],
      [{ source: 'a', target: 'b', kind: 'link' }],
      Float32Array.from([0, 0, 40, 0])
    )
    pinned.bodies[0].pin = true
    const x = pinned.bodies[0].x
    for (let step = 0; step < 15; step += 1) stepSimulation(pinned)
    expect(pinned.bodies[0].x).toBeCloseTo(x)
    expect(pinned.bodies[0].y).toBeCloseTo(0)
    expect(Number.isFinite(pinned.bodies[1].x)).toBe(true)
  })
})