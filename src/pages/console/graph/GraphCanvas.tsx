import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { drawScene, edgeGeometry, type SceneEdge, type SceneNode } from './drawScene'
import { adjacency } from './focus'
import { defaultSpaceName, graphTheme, nodeColor, type GraphThemeName } from './palette'
import { nodeAlpha } from './lod'
import { formatMemoryDate, nodeMatches } from './labels'
import { hitTest, PointIndex } from './quadtree'
import { createSimulation, seedLayout, stepSimulation, type SimState } from './simulate'
import type { MemoryGraphModel, MemoryNode } from './types'
import { fitCamera, panBy, screenToWorld, viewPadding, worldToScreen, zoomAt, type Camera } from './viewport'

type Props = {
  model: MemoryGraphModel
  theme: GraphThemeName
  colorMode: 'space' | 'tag'
  showLabels: boolean
  showVersions: boolean
  query: string
  fitTick: number
  resolveSpace?: (tag: string) => string
  lockedPositions?: Record<string, { x: number; y: number }>
  initialCamera?: Camera
  frame?: { width: number; height: number }
  className?: string
  ariaLabel?: string
  onFrame?: (pose: { camera: Camera; points: { id: string; sx: number; sy: number }[] }) => void
}

type DragNode = {
  pointerId: number
  index: number
  id: string
  x: number
  y: number
  vx: number
  vy: number
  moved: boolean
  px: number
  py: number
}

type DragPan = { pointerId: number; px: number; py: number; cam: Camera; moved: boolean }

type Driver = {
  pin: (index: number, x: number, y: number) => void
  release: (index: number, vx: number, vy: number) => void
}

function floatsFrom(nodes: MemoryNode[], locked: Record<string, { x: number; y: number }>) {
  const xy = new Float32Array(nodes.length * 2)
  nodes.forEach((node, index) => {
    const point = locked[node.id]
    xy[index * 2] = point?.x || 0
    xy[index * 2 + 1] = point?.y || 0
  })
  return xy
}

function pointsOf(nodes: MemoryNode[], xy: ArrayLike<number>) {
  return nodes.map((node, index) => ({
    x: Number(xy[index * 2]) || 0,
    y: Number(xy[index * 2 + 1]) || 0,
    r: node.radius * 2.6,
  }))
}

export function GraphCanvas({
  model,
  theme,
  colorMode,
  showLabels,
  showVersions,
  query,
  fitTick,
  resolveSpace,
  lockedPositions,
  initialCamera,
  frame,
  className = '',
  ariaLabel = 'Memory graph',
  onFrame,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const posRef = useRef<Float32Array>(new Float32Array())
  const camRef = useRef<Camera>({ x: 0, y: 0, k: 1 })
  const modelRef = useRef(model)
  const themeRef = useRef(theme)
  const colorRef = useRef(colorMode)
  const labelsRef = useRef(showLabels)
  const versionsRef = useRef(showVersions)
  const queryRef = useRef(query)
  const sizeRef = useRef({ width: frame?.width || 0, height: frame?.height || 0 })
  const userMoved = useRef(!!initialCamera)
  const didSettleFit = useRef(!!initialCamera)
  const hoverRef = useRef<string | null>(null)
  const selectedRef = useRef<string | null>(null)
  const dragNode = useRef<DragNode | null>(null)
  const dragPan = useRef<DragPan | null>(null)
  const pinchRef = useRef<{ dist: number; midX: number; midY: number; cam: Camera } | null>(null)
  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map())
  const driverRef = useRef<Driver | null>(null)
  const drawRef = useRef<() => void>(() => {})
  const rafRef = useRef(0)
  const poseGen = useRef(0)
  const indexGen = useRef(-1)
  const indexRef = useRef(new PointIndex())
  const matchRef = useRef<Set<string>>(new Set())
  const onFrameRef = useRef(onFrame)
  onFrameRef.current = onFrame
  const adjRef = useRef(adjacency(model.edges))
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [size, setSize] = useState({ width: frame?.width || 0, height: frame?.height || 0 })

  modelRef.current = model
  themeRef.current = theme
  colorRef.current = colorMode
  labelsRef.current = showLabels
  versionsRef.current = showVersions
  queryRef.current = query
  const width = frame?.width ?? size.width
  const height = frame?.height ?? size.height
  sizeRef.current = { width, height }

  const nameOf = resolveSpace || defaultSpaceName
  const byId = useMemo(() => new Map(model.nodes.map((node) => [node.id, node])), [model])
  const adj = useMemo(() => adjacency(model.edges), [model])
  adjRef.current = adj

  const requestDraw = () => {
    if (rafRef.current) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0
      drawRef.current()
    })
  }

  const placePopover = () => {
    const el = popRef.current
    const id = hoverRef.current || selectedRef.current
    if (!el || !id) return
    const index = modelRef.current.nodes.findIndex((node) => node.id === id)
    if (index < 0) return
    const xy = posRef.current
    const screen = worldToScreen(camRef.current, xy[index * 2] || 0, xy[index * 2 + 1] || 0)
    const boxW = 268
    const boxH = el.offsetHeight || 148
    const view = sizeRef.current
    const candidates = [
      { left: screen.x + 18, top: screen.y - boxH - 14 },
      { left: screen.x + 18, top: screen.y + 18 },
      { left: screen.x - boxW - 18, top: screen.y - boxH - 14 },
      { left: screen.x - boxW - 18, top: screen.y + 18 },
    ]
    const blocks = [
      { x: 0, y: 0, w: Math.min(330, view.width * 0.42), h: 250 },
      { x: 0, y: Math.max(0, view.height - 230), w: 270, h: 230 },
    ]
    const hits = (left: number, top: number) =>
      blocks.some((block) => left < block.x + block.w && left + boxW > block.x && top < block.y + block.h && top + boxH > block.y)
    let placed = candidates[0]
    for (const candidate of candidates) {
      const left = Math.max(8, Math.min(candidate.left, view.width - boxW - 8))
      const top = Math.max(8, Math.min(candidate.top, view.height - boxH - 8))
      placed = { left, top }
      if (!hits(left, top)) break
    }
    el.style.transform = `translate(${Math.round(placed.left)}px, ${Math.round(placed.top)}px)`
  }

  drawRef.current = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const view = sizeRef.current
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2)
    const w = Math.max(1, view.width)
    const h = Math.max(1, view.height)
    canvas.width = Math.floor(w * dpr)
    canvas.height = Math.floor(h * dpr)
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`
    const ctx = canvas.getContext('2d')
    if (!ctx || typeof ctx.setTransform !== 'function') {
      placePopover()
      return
    }
    placePopover()
    const current = modelRef.current
    const xy = posRef.current
    const cam = camRef.current
    const palette = graphTheme(themeRef.current)
    const focusId = hoverRef.current || selectedRef.current
    const focus = new Set<string>()
    if (focusId) {
      focus.add(focusId)
      for (const link of adjRef.current.get(focusId) || []) {
        if (link.kind === 'version' && !versionsRef.current) continue
        focus.add(link.id)
      }
    }
    const searching = queryRef.current.trim().length > 0
    const matches = matchRef.current
    const idAt = new Map(current.nodes.map((node, index) => [node.id, index]))
    const sceneNodes: SceneNode[] = current.nodes.map((node, index) => {
      const inFocus = focus.has(node.id)
      const matched = matches.has(node.id)
      return {
        id: node.id,
        x: xy[index * 2] || 0,
        y: xy[index * 2 + 1] || 0,
        r: node.radius,
        color: nodeColor(node, colorRef.current, themeRef.current),
        label: node.label,
        degree: node.degree,
        alpha: nodeAlpha({
          replaced: node.replaced,
          inFocus,
          hasFocus: !!focusId,
          searching,
          matched,
        }),
        replaced: node.replaced,
        focused: inFocus,
        primary: node.id === focusId,
        matched: matched && node.id !== focusId,
        document: node.kind === 'document',
      }
    })
    const sceneEdges: SceneEdge[] = []
    for (const edge of current.edges) {
      if (edge.kind === 'version' && !versionsRef.current) continue
      const a = idAt.get(edge.source)
      const b = idAt.get(edge.target)
      if (a == null || b == null) continue
      const from = sceneNodes[a]
      const to = sceneNodes[b]
      const geo = edgeGeometry(from.x, from.y, to.x, to.y, from.r, to.r)
      const hot = !!focusId && (edge.source === focusId || edge.target === focusId)
      let alpha = 0.8
      if (focusId) alpha = hot ? 1 : 0.08
      else if (searching) alpha = matches.has(edge.source) || matches.has(edge.target) ? 0.9 : 0.07
      sceneEdges.push({ ...geo, kind: edge.kind, hot, alpha })
    }
    drawScene(ctx, {
      width: w,
      height: h,
      dpr,
      camera: cam,
      theme: palette,
      nodes: sceneNodes,
      edges: sceneEdges,
      labelsEnabled: labelsRef.current,
    })
    if (onFrameRef.current) {
      onFrameRef.current({
        camera: cam,
        points: current.nodes.map((node, index) => {
          const screen = worldToScreen(cam, xy[index * 2] || 0, xy[index * 2 + 1] || 0)
          return { id: node.id, sx: screen.x, sy: screen.y }
        }),
      })
    }
  }

  useLayoutEffect(() => {
    posRef.current = lockedPositions ? floatsFrom(model.nodes, lockedPositions) : seedLayout(model.nodes.length)
    poseGen.current += 1
    indexGen.current = -1
    if (initialCamera) {
      camRef.current = initialCamera
      userMoved.current = true
      didSettleFit.current = true
    } else {
      userMoved.current = false
      didSettleFit.current = false
    }
    hoverRef.current = null
    selectedRef.current = null
    setHoverId(null)
    setSelectedId(null)
    requestDraw()
  }, [model, lockedPositions, initialCamera])

  useLayoutEffect(() => {
    if (userMoved.current) return
    if (width < 2 || height < 2) return
    camRef.current = fitCamera(pointsOf(model.nodes, posRef.current), width, height, viewPadding(width, height))
    requestDraw()
  }, [width, height, model])

  useEffect(() => {
    if (!fitTick) return
    const view = sizeRef.current
    if (view.width < 2 || view.height < 2) return
    userMoved.current = true
    camRef.current = fitCamera(pointsOf(modelRef.current.nodes, posRef.current), view.width, view.height, viewPadding(view.width, view.height))
    requestDraw()
  }, [fitTick])

  useEffect(() => {
    const set = new Set<string>()
    if (query.trim()) {
      for (const node of model.nodes) {
        if (nodeMatches(node, query, nameOf(node.space))) set.add(node.id)
      }
    }
    matchRef.current = set
    requestDraw()
  }, [query, model, nameOf])

  useLayoutEffect(() => {
    placePopover()
  }, [hoverId, selectedId, theme, colorMode, showVersions, width, height])

  useEffect(() => {
    requestDraw()
  }, [theme, colorMode, showLabels, showVersions, width, height])

  useEffect(() => {
    if (frame) return
    const el = wrapRef.current
    if (!el) return
    const measure = () => {
      const rect = el.getBoundingClientRect()
      const next = { width: rect.width || el.clientWidth, height: rect.height || el.clientHeight }
      setSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [frame])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const sx = event.clientX - rect.left
      const sy = event.clientY - rect.top
      const viewH = sizeRef.current.height || rect.height || 1
      const dy = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * viewH : event.deltaY
      userMoved.current = true
      camRef.current = zoomAt(camRef.current, sx, sy, Math.exp(-dy * 0.0015))
      requestDraw()
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      hoverRef.current = null
      selectedRef.current = null
      setHoverId(null)
      setSelectedId(null)
      requestDraw()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (lockedPositions || !model.nodes.length) {
      driverRef.current = null
      return
    }
    const current = model
    let alive = true
    let mode: 'worker' | 'local' = 'worker'
    let worker: Worker | null = null
    let localState: SimState | null = null
    let localFrame = 0
    let steps = 0
    let stopAt = 460

    const publish = (xy: Float32Array, energy: number, settled: boolean) => {
      if (!alive) return
      const drag = dragNode.current
      if (drag) {
        xy[drag.index * 2] = drag.x
        xy[drag.index * 2 + 1] = drag.y
      }
      posRef.current = xy
      poseGen.current += 1
      const view = sizeRef.current
      if (settled && !userMoved.current && !didSettleFit.current && view.width > 2 && view.height > 2) {
        camRef.current = fitCamera(pointsOf(current.nodes, xy), view.width, view.height, viewPadding(view.width, view.height))
        didSettleFit.current = true
      }
      requestDraw()
    }

    const copyLocal = () => {
      if (!localState) return new Float32Array()
      const xy = new Float32Array(localState.bodies.length * 2)
      localState.bodies.forEach((body, index) => {
        xy[index * 2] = body.x
        xy[index * 2 + 1] = body.y
      })
      return xy
    }

    const loop = () => {
      localFrame = 0
      if (!alive || !localState || mode !== 'local') return
      let energy = 0
      for (let i = 0; i < 2; i += 1) energy = stepSimulation(localState)
      steps += 2
      const pinned = localState.bodies.some((body) => body.pin)
      const settled = !pinned && (energy < 0.05 || steps >= stopAt)
      publish(copyLocal(), energy, settled)
      if (!settled) localFrame = requestAnimationFrame(loop)
    }

    const wakeLocal = () => {
      stopAt = Math.max(stopAt, steps + 180)
      if (!localFrame) localFrame = requestAnimationFrame(loop)
    }

    const startLocal = () => {
      if (!alive) return
      mode = 'local'
      if (worker) {
        worker.onmessage = null
        worker.terminate()
        worker = null
      }
      localState = createSimulation(current.nodes, current.edges, posRef.current)
      const drag = dragNode.current
      if (drag && localState.bodies[drag.index]) {
        localState.bodies[drag.index].pin = true
        localState.bodies[drag.index].x = drag.x
        localState.bodies[drag.index].y = drag.y
      }
      wakeLocal()
    }

    driverRef.current = {
      pin(index, x, y) {
        if (mode === 'worker') worker?.postMessage({ type: 'pin', index, x, y })
        if (localState?.bodies[index]) {
          const body = localState.bodies[index]
          body.pin = true
          body.x = x
          body.y = y
          body.vx = 0
          body.vy = 0
          wakeLocal()
        }
      },
      release(index, vx, vy) {
        if (mode === 'worker') worker?.postMessage({ type: 'release', index, vx, vy })
        if (localState?.bodies[index]) {
          const body = localState.bodies[index]
          body.pin = false
          body.vx = vx
          body.vy = vy
          wakeLocal()
        }
      },
    }

    try {
      worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      startLocal()
      return () => {
        alive = false
        cancelAnimationFrame(localFrame)
        driverRef.current = null
      }
    }

    let heard = false
    const giveUp = window.setTimeout(() => {
      if (!heard) startLocal()
    }, 1500)
    worker.onmessage = (event: MessageEvent<{ xy: Float32Array; energy: number; settled: boolean }>) => {
      heard = true
      window.clearTimeout(giveUp)
      if (!alive || mode !== 'worker' || !event.data?.xy) return
      publish(event.data.xy, event.data.energy, !!event.data.settled)
    }
    worker.onerror = () => {
      if (alive && mode === 'worker') startLocal()
    }
    worker.postMessage({
      type: 'start',
      ids: current.nodes.map((node) => node.id),
      degrees: current.nodes.map((node) => node.degree),
      edges: current.edges.map((edge) => ({ source: edge.source, target: edge.target, kind: edge.kind })),
      xy: Array.from(posRef.current),
    })

    return () => {
      alive = false
      window.clearTimeout(giveUp)
      cancelAnimationFrame(localFrame)
      worker?.postMessage({ type: 'stop' })
      worker?.terminate()
      driverRef.current = null
    }
  }, [model, lockedPositions])

  const ensureIndex = () => {
    if (indexGen.current === poseGen.current && indexRef.current.size) return indexRef.current
    const nodes = modelRef.current.nodes
    const xy = posRef.current
    const items = nodes.map((node, index) => ({
      id: node.id,
      x: xy[index * 2] || 0,
      y: xy[index * 2 + 1] || 0,
      r: node.radius,
    }))
    const index = new PointIndex(items)
    indexRef.current = index
    indexGen.current = poseGen.current
    return index
  }

  const localPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas) return { x: clientX, y: clientY }
    const rect = canvas.getBoundingClientRect()
    return { x: clientX - rect.left, y: clientY - rect.top }
  }

  const pick = (x: number, y: number) => {
    const cam = camRef.current
    const world = screenToWorld(cam, x, y)
    return hitTest(ensureIndex(), world.x, world.y, 8 / (cam.k || 1))
  }

  const pinAt = (index: number, x: number, y: number) => {
    const xy = posRef.current
    if (xy.length >= (index + 1) * 2) {
      xy[index * 2] = x
      xy[index * 2 + 1] = y
    }
    poseGen.current += 1
    driverRef.current?.pin(index, x, y)
    requestDraw()
  }

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const canvas = canvasRef.current
    try {
      canvas?.setPointerCapture(event.pointerId)
    } catch {
      /* ignore */
    }
    if (pointers.current.size >= 2) {
      const pts = [...pointers.current.values()]
      const rect = canvas?.getBoundingClientRect()
      const left = rect?.left || 0
      const top = rect?.top || 0
      pinchRef.current = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
        midX: (pts[0].x + pts[1].x) / 2 - left,
        midY: (pts[0].y + pts[1].y) / 2 - top,
        cam: { ...camRef.current },
      }
      if (dragNode.current) {
        driverRef.current?.release(dragNode.current.index, 0, 0)
        dragNode.current = null
      }
      dragPan.current = null
      return
    }
    const local = localPoint(event.clientX, event.clientY)
    const hit = pick(local.x, local.y)
    if (hit) {
      const index = modelRef.current.nodes.findIndex((node) => node.id === hit.id)
      const world = screenToWorld(camRef.current, local.x, local.y)
      dragNode.current = {
        pointerId: event.pointerId,
        index,
        id: hit.id,
        x: world.x,
        y: world.y,
        vx: 0,
        vy: 0,
        moved: false,
        px: local.x,
        py: local.y,
      }
      pinAt(index, world.x, world.y)
      if (canvas) canvas.style.cursor = 'grabbing'
      return
    }
    dragPan.current = { pointerId: event.pointerId, px: local.x, py: local.y, cam: { ...camRef.current }, moved: false }
    if (canvas) canvas.style.cursor = 'grabbing'
  }

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointers.current.has(event.pointerId)) {
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    }
    const canvas = canvasRef.current
    if (pinchRef.current && pointers.current.size >= 2) {
      const pts = [...pointers.current.values()]
      const rect = canvas?.getBoundingClientRect()
      const left = rect?.left || 0
      const top = rect?.top || 0
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1
      const midX = (pts[0].x + pts[1].x) / 2 - left
      const midY = (pts[0].y + pts[1].y) / 2 - top
      const pinch = pinchRef.current
      const zoomed = zoomAt(pinch.cam, pinch.midX, pinch.midY, dist / pinch.dist)
      camRef.current = panBy(zoomed, midX - pinch.midX, midY - pinch.midY)
      userMoved.current = true
      requestDraw()
      return
    }
    const local = localPoint(event.clientX, event.clientY)
    const drag = dragNode.current
    if (drag && drag.pointerId === event.pointerId) {
      const world = screenToWorld(camRef.current, local.x, local.y)
      drag.vx = world.x - drag.x
      drag.vy = world.y - drag.y
      drag.x = world.x
      drag.y = world.y
      if (Math.hypot(local.x - drag.px, local.y - drag.py) > 4) drag.moved = true
      pinAt(drag.index, world.x, world.y)
      return
    }
    const pan = dragPan.current
    if (pan && pan.pointerId === event.pointerId) {
      if (Math.hypot(local.x - pan.px, local.y - pan.py) > 3) {
        pan.moved = true
        userMoved.current = true
      }
      camRef.current = panBy(pan.cam, local.x - pan.px, local.y - pan.py)
      requestDraw()
      return
    }
    if (event.pointerType === 'touch') return
    const hit = pick(local.x, local.y)
    const id = hit?.id || null
    if (canvas) canvas.style.cursor = id ? 'pointer' : 'grab'
    if (hoverRef.current === id) return
    hoverRef.current = id
    setHoverId(id)
    requestDraw()
  }

  const endPointer = (event: React.PointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(event.pointerId)
    if (pointers.current.size < 2) pinchRef.current = null
    const drag = dragNode.current
    if (drag && drag.pointerId === event.pointerId) {
      dragNode.current = null
      driverRef.current?.release(drag.index, drag.vx, drag.vy)
      if (!drag.moved) {
        const next = selectedRef.current === drag.id ? null : drag.id
        selectedRef.current = next
        setSelectedId(next)
      }
      requestDraw()
    }
    const pan = dragPan.current
    if (pan && pan.pointerId === event.pointerId) {
      dragPan.current = null
      if (!pan.moved && !pinchRef.current) {
        selectedRef.current = null
        setSelectedId(null)
        requestDraw()
      }
    }
    const canvas = canvasRef.current
    if (canvas) canvas.style.cursor = 'grab'
  }

  const onPointerLeave = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragNode.current || dragPan.current || pinchRef.current) return
    if (event.pointerType === 'touch') return
    if (!hoverRef.current) return
    hoverRef.current = null
    setHoverId(null)
    requestDraw()
  }

  const focusId = hoverId || selectedId
  const focusAttr = focusId ? focusMembers(focusId, adj, showVersions) : ''
  const active = focusId ? byId.get(focusId) || null : null
  const activeColor = active ? nodeColor(active, colorMode, theme) : '#888'

  return (
    <div
      ref={wrapRef}
      className={`relative h-full w-full min-h-0 touch-none select-none ${className}`}
      data-focus={focusAttr}
      data-selected={selectedId || ''}
      data-hovered={hoverId || ''}
    >
      <canvas
        ref={canvasRef}
        data-testid="memory-graph-canvas"
        role="img"
        aria-label={ariaLabel}
        className="absolute inset-0 h-full w-full cursor-grab"
        style={{ touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerLeave={onPointerLeave}
        onDoubleClick={() => {
          const view = sizeRef.current
          if (view.width < 2 || view.height < 2) return
          userMoved.current = true
          camRef.current = fitCamera(pointsOf(modelRef.current.nodes, posRef.current), view.width, view.height, viewPadding(view.width, view.height))
          requestDraw()
        }}
      />
      {active ? (
        <div
          ref={popRef}
          role="tooltip"
          data-testid="memory-popover"
          className="graph-panel pointer-events-none absolute left-0 top-0 z-30 w-[268px] max-w-[80vw] rounded-xl border px-3 py-2.5 shadow-[0_16px_40px_rgba(0,0,0,0.28)]"
        >
          <p className="text-[10px] tracking-[0.14em] graph-faint flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: activeColor }} />
            {active.replaced ? 'Replaced memory' : active.kind === 'document' ? 'Document' : 'Memory'}
          </p>
          <p data-testid="memory-text" className="mt-1 text-[13px] leading-snug break-words">
            {active.text}
          </p>
          <dl className="mt-2 space-y-1 text-[12px]">
            <div className="flex gap-2">
              <dt className="graph-faint w-12 shrink-0">Space</dt>
              <dd className="min-w-0 break-words">{nameOf(active.space)}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="graph-faint w-12 shrink-0">Date</dt>
              <dd>{formatMemoryDate(active.date)}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="graph-faint w-12 shrink-0">Tags</dt>
              <dd className="min-w-0 break-words">{active.tags.join(', ') || '—'}</dd>
            </div>
          </dl>
        </div>
      ) : null}
    </div>
  )
}

function focusMembers(
  id: string,
  adj: Map<string, { id: string; kind: 'link' | 'version' }[]>,
  showVersions: boolean
) {
  const out = [id]
  for (const link of adj.get(id) || []) {
    if (link.kind === 'version' && !showVersions) continue
    out.push(link.id)
  }
  return out.join(' ')
}
