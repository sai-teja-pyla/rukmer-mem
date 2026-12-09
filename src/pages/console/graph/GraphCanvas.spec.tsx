import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { buildMemoryGraph } from './buildGraph'
import { GraphCanvas } from './GraphCanvas'

const model = buildMemoryGraph(
  {
    nodes: [
      {
        id: 'ent',
        label: 'User',
        kind: 'memory',
        containerTag: 'u_me',
        facts: [
          {
            id: 'old',
            subject: 'User',
            predicate: 'prefers',
            object: 'tea',
            originalText: 'User: drank tea',
            isLatest: false,
            containerTag: 'u_me',
            recordedAt: '2024-01-01T00:00:00.000Z',
          },
          {
            id: 'next',
            subject: 'User',
            predicate: 'prefers',
            object: 'coffee',
            originalText: 'User: drinks coffee now',
            isLatest: true,
            containerTag: 'u_me',
            recordedAt: '2025-06-01T00:00:00.000Z',
          },
        ],
      },
    ],
    edges: [],
  },
  { space: 'all', memoryScope: 'private' }
)

const camera = { x: 0, y: 0, k: 1 }
const positions = {
  old: { x: 80, y: 100 },
  next: { x: 220, y: 100 },
}

function point(type: string, x: number, y: number) {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    pointerId: 1,
    pointerType: 'mouse',
  })
}

describe('GraphCanvas hover and popover', () => {
  let root: Root | null = null
  let host: HTMLDivElement | null = null

  afterEach(() => {
    act(() => root?.unmount())
    host?.remove()
    root = null
    host = null
  })

  async function render() {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => {
      root?.render(
        <GraphCanvas
          model={model}
          theme="dark"
          colorMode="space"
          showLabels
          showVersions
          query=""
          fitTick={0}
          lockedPositions={positions}
          initialCamera={camera}
          frame={{ width: 400, height: 300 }}
        />
      )
    })
    const canvas = host.querySelector('canvas')
    if (!canvas) throw new Error('canvas missing')
    canvas.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 400,
        bottom: 300,
        width: 400,
        height: 300,
        toJSON() {
          return {}
        },
      }) as DOMRect
    return { canvas, wrap: host.querySelector('[data-focus]') as HTMLElement }
  }

  it('shows memory text, space, date, and tags on hover and keeps them when pinned', async () => {
    const { canvas, wrap } = await render()
    await act(async () => {
      canvas.dispatchEvent(point('pointermove', 80, 100))
    })
    const tip = host?.querySelector('[role="tooltip"]')
    expect(tip?.textContent).toContain('drank tea')
    expect(tip?.textContent).toContain('Personal')
    expect(tip?.textContent).toContain('1 Jan 2024')
    expect(tip?.textContent).toContain('prefers')
    expect(tip?.textContent).toContain('Space')
    expect(tip?.textContent).toContain('Date')
    expect(tip?.textContent).toContain('Tags')
    expect(wrap.getAttribute('data-hovered')).toBe('old')
    expect(wrap.getAttribute('data-focus') || '').toContain('next')

    await act(async () => {
      canvas.dispatchEvent(point('pointerdown', 80, 100))
      canvas.dispatchEvent(point('pointerup', 80, 100))
    })
    await act(async () => {
      canvas.dispatchEvent(point('pointermove', 8, 8))
    })
    expect(host?.querySelector('[role="tooltip"]')?.textContent).toContain('drank tea')
    expect(wrap.getAttribute('data-selected')).toBe('old')
    expect(wrap.getAttribute('data-hovered')).toBe('')

    await act(async () => {
      canvas.dispatchEvent(point('pointerdown', 8, 8))
      canvas.dispatchEvent(point('pointerup', 8, 8))
    })
    expect(host?.querySelector('[role="tooltip"]')).toBeNull()
    expect(wrap.getAttribute('data-selected')).toBe('')
  })
})
