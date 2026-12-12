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

  function touchPointer(type: string, x: number, y: number, id = 1, primary = true) {
    return new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      pointerId: id,
      pointerType: 'touch',
      isPrimary: primary,
    })
  }

  it('pans with touch and still pans after the finger lifts', async () => {
    const { canvas, wrap } = await render()
    await act(async () => {
      canvas.dispatchEvent(touchPointer('pointerdown', 20, 250))
      canvas.dispatchEvent(touchPointer('pointermove', 70, 260))
      canvas.dispatchEvent(touchPointer('pointerup', 70, 260))
    })
    expect(wrap.dataset.gesture || '').toBe('')
    expect(wrap.dataset.camX).toBe('50.00')
    expect(wrap.dataset.camY).toBe('10.00')
    expect(wrap.dataset.camK).toBe('1.000')

    await act(async () => {
      canvas.dispatchEvent(touchPointer('pointerdown', 20, 250))
      canvas.dispatchEvent(touchPointer('pointermove', 40, 250))
      canvas.dispatchEvent(touchPointer('pointerup', 40, 250))
    })
    expect(wrap.dataset.gesture || '').toBe('')
    expect(wrap.dataset.camX).toBe('70.00')
    expect(wrap.dataset.camK).toBe('1.000')
  })

  it('recovers when pointerup never arrives and the next touch still pans', async () => {
    const { canvas, wrap } = await render()
    await act(async () => {
      canvas.dispatchEvent(touchPointer('pointerdown', 20, 250))
      canvas.dispatchEvent(touchPointer('pointermove', 80, 250))
    })
    expect(wrap.dataset.gesture).toBe('pan')
    const ended = new Event('touchend', { bubbles: true, cancelable: true })
    Object.defineProperty(ended, 'touches', { value: [] })
    await act(async () => {
      window.dispatchEvent(ended)
    })
    expect(wrap.dataset.gesture || '').toBe('')

    await act(async () => {
      canvas.dispatchEvent(touchPointer('pointerdown', 20, 250))
      canvas.dispatchEvent(touchPointer('pointermove', 50, 270))
    })
    expect(wrap.dataset.gesture).toBe('pan')
    expect(wrap.dataset.camK).toBe('1.000')
    expect(Number(wrap.dataset.camX)).toBeGreaterThan(60)
  })

  it('treats a new primary touch as a fresh pan when an older finger was never released', async () => {
    const { canvas, wrap } = await render()
    await act(async () => {
      canvas.dispatchEvent(touchPointer('pointerdown', 20, 250, 1, true))
      canvas.dispatchEvent(touchPointer('pointerdown', 30, 250, 2, true))
      canvas.dispatchEvent(touchPointer('pointermove', 70, 250, 2, true))
    })
    expect(wrap.dataset.gesture).toBe('pan')
    expect(wrap.dataset.camK).toBe('1.000')
    expect(wrap.dataset.camX).toBe('40.00')
  })

  it('zooms with two fingers and pans again after both lift', async () => {
    const { canvas, wrap } = await render()
    await act(async () => {
      canvas.dispatchEvent(touchPointer('pointerdown', 80, 220, 1, true))
      canvas.dispatchEvent(touchPointer('pointerdown', 140, 220, 2, false))
      canvas.dispatchEvent(touchPointer('pointermove', 40, 220, 1, true))
      canvas.dispatchEvent(touchPointer('pointermove', 200, 220, 2, false))
    })
    expect(wrap.dataset.gesture).toBe('pinch')
    expect(Number(wrap.dataset.camK)).toBeGreaterThan(1.4)
    await act(async () => {
      canvas.dispatchEvent(touchPointer('pointerup', 40, 220, 1, true))
      canvas.dispatchEvent(touchPointer('pointerup', 200, 220, 2, false))
    })
    expect(wrap.dataset.gesture || '').toBe('')
    const zoomed = wrap.dataset.camK
    await act(async () => {
      canvas.dispatchEvent(touchPointer('pointerdown', 30, 240, 3, true))
      canvas.dispatchEvent(touchPointer('pointermove', 80, 250, 3, true))
      canvas.dispatchEvent(touchPointer('pointerup', 80, 250, 3, true))
    })
    expect(wrap.dataset.gesture || '').toBe('')
    expect(wrap.dataset.camK).toBe(zoomed)
  })

  it('resizes the canvas bitmap once while the view stays the same', async () => {
    const writes: number[] = []
    const proto = HTMLCanvasElement.prototype
    const desc = Object.getOwnPropertyDescriptor(proto, 'width')
    Object.defineProperty(proto, 'width', {
      configurable: true,
      get() {
        return desc?.get ? desc.get.call(this) : 0
      },
      set(value: number) {
        writes.push(value)
        desc?.set?.call(this, value)
      },
    })
    try {
      const { canvas } = await render()
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(resolve))
      })
      const afterFirst = writes.length
      expect(afterFirst).toBeGreaterThan(0)
      await act(async () => {
        canvas.dispatchEvent(touchPointer('pointerdown', 20, 250))
        canvas.dispatchEvent(touchPointer('pointermove', 80, 280))
        canvas.dispatchEvent(touchPointer('pointermove', 90, 280))
        await new Promise((resolve) => requestAnimationFrame(resolve))
        await new Promise((resolve) => requestAnimationFrame(resolve))
      })
      expect(writes.length).toBe(afterFirst)
    } finally {
      if (desc) Object.defineProperty(proto, 'width', desc)
    }
  })
})
