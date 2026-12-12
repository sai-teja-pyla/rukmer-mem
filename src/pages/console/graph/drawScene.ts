import { shouldDrawLabel, shouldDrawNodeDetail, shouldGlow } from './lod'
import { withAlpha, type GraphTheme } from './palette'
import { trimSegment, type Camera } from './viewport'

export type SceneNode = {
  id: string
  x: number
  y: number
  r: number
  color: string
  label: string
  degree: number
  alpha: number
  replaced: boolean
  focused: boolean
  primary: boolean
  matched: boolean
  document: boolean
}

export type SceneEdge = {
  x1: number
  y1: number
  x2: number
  y2: number
  kind: 'link' | 'version'
  hot: boolean
  alpha: number
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  args: {
    width: number
    height: number
    dpr: number
    camera: Camera
    theme: GraphTheme
    nodes: SceneNode[]
    edges: SceneEdge[]
    labelsEnabled: boolean
    /** Skip the full-screen gradient while a finger is down so pans stay cheap. */
    vignette?: boolean
  }
) {
  const { width, height, dpr, camera, theme, nodes, edges, labelsEnabled } = args
  const k = camera.k || 1
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = theme.background
  ctx.fillRect(0, 0, width, height)

  ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * camera.x, dpr * camera.y)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const detail = shouldDrawNodeDetail(k)
  const buckets: Record<string, SceneEdge[]> = {
    link: [],
    linkHot: [],
    linkDim: [],
    version: [],
    versionHot: [],
    versionDim: [],
  }
  for (const edge of edges) {
    const dim = edge.alpha < 0.45
    if (edge.kind === 'version') buckets[edge.hot && !dim ? 'versionHot' : dim ? 'versionDim' : 'version'].push(edge)
    else buckets[edge.hot && !dim ? 'linkHot' : dim ? 'linkDim' : 'link'].push(edge)
  }

  strokeEdges(ctx, buckets.linkDim, theme.edge, 0.35, 1 / k, null)
  strokeEdges(ctx, buckets.link, theme.edge, 1, 1 / k, null)
  strokeEdges(ctx, buckets.linkHot, theme.edgeHot, 1, 1.6 / k, null)
  strokeEdges(ctx, buckets.versionDim, theme.version, 0.28, 1.1 / k, [6 / k, 5 / k])
  strokeEdges(ctx, buckets.version, theme.version, 0.9, 1.25 / k, [7 / k, 5 / k])
  strokeEdges(ctx, buckets.versionHot, theme.version, 1, 1.7 / k, [7 / k, 4 / k])

  if (detail) {
    ctx.fillStyle = theme.version
    const arrows = buckets.versionHot.length ? buckets.versionHot : buckets.version
    const list = arrows.length > 480 ? buckets.versionHot : arrows
    for (const edge of list) {
      drawArrow(ctx, edge.x1, edge.y1, edge.x2, edge.y2, 9 / k)
    }
  }

  const labelGrid = new Set<string>()
  for (const node of nodes) {
    const sx = node.x * k + camera.x
    const sy = node.y * k + camera.y
    if (sx < -48 || sy < -48 || sx > width + 48 || sy > height + 48) continue
    drawNode(ctx, node, k, theme, detail, nodes.length)
    if (
      !shouldDrawLabel({
        zoom: k,
        degree: node.degree,
        focused: node.focused,
        matched: node.matched,
        labelsEnabled,
      })
    ) {
      continue
    }
    const cell = `${Math.round(sx / 100)}:${Math.round(sy / 18)}`
    if (!node.focused && labelGrid.has(cell)) continue
    labelGrid.add(cell)
    drawLabel(ctx, node, k, theme, width, camera.x)
  }

  if (args.vignette === false) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const glow = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.2, width / 2, height / 2, Math.max(width, height) * 0.72)
  glow.addColorStop(0, 'rgba(0,0,0,0)')
  glow.addColorStop(1, theme.vignette)
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, width, height)
}

function strokeEdges(
  ctx: CanvasRenderingContext2D,
  edges: SceneEdge[],
  color: string,
  alpha: number,
  width: number,
  dash: number[] | null
) {
  if (!edges.length) return
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.setLineDash(dash || [])
  ctx.beginPath()
  for (const edge of edges) {
    ctx.moveTo(edge.x1, edge.y1)
    ctx.lineTo(edge.x2, edge.y2)
  }
  ctx.stroke()
  ctx.restore()
}

function drawArrow(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, size: number) {
  const angle = Math.atan2(y2 - y1, x2 - x1)
  ctx.beginPath()
  ctx.moveTo(x2, y2)
  ctx.lineTo(x2 - size * Math.cos(angle - 0.42), y2 - size * Math.sin(angle - 0.42))
  ctx.lineTo(x2 - size * Math.cos(angle + 0.42), y2 - size * Math.sin(angle + 0.42))
  ctx.closePath()
  ctx.fill()
}

function drawNode(
  ctx: CanvasRenderingContext2D,
  node: SceneNode,
  k: number,
  theme: GraphTheme,
  detail: boolean,
  nodeCount: number
) {
  const { x, y, r, color } = node
  ctx.save()
  ctx.globalAlpha = node.alpha
  const glow = shouldGlow(k, node.degree, node.primary || (node.focused && !node.replaced), nodeCount) && detail && !(node.replaced && !node.primary)
  if (glow) {
    const halo = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * (theme.mode === 'dark' ? 3.4 : 2.6))
    halo.addColorStop(0, withAlpha(color, theme.mode === 'dark' ? 0.55 : 0.28))
    halo.addColorStop(1, withAlpha(color, 0))
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(x, y, r * (theme.mode === 'dark' ? 3.4 : 2.6), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  if (node.document) {
    ctx.strokeStyle = theme.mode === 'dark' ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.9)'
    ctx.lineWidth = 1.4 / k
    ctx.stroke()
  } else if (detail && !node.replaced && r > 3.5) {
    ctx.fillStyle = theme.mode === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.45)'
    ctx.beginPath()
    ctx.arc(x - r * 0.28, y - r * 0.32, Math.max(0.8, r * 0.28), 0, Math.PI * 2)
    ctx.fill()
  }
  if (node.primary || node.matched) {
    ctx.strokeStyle = node.matched && !node.primary ? theme.search : theme.ring
    ctx.lineWidth = (node.primary ? 1.7 : 1.25) / k
    ctx.beginPath()
    ctx.arc(x, y, r + 4 / k, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

function drawLabel(ctx: CanvasRenderingContext2D, node: SceneNode, k: number, theme: GraphTheme, width: number, cameraX: number) {
  const size = 12 / k
  ctx.save()
  ctx.globalAlpha = Math.max(node.alpha, node.focused ? 1 : 0.9)
  ctx.font = `500 ${size}px ui-sans-serif, system-ui, sans-serif`
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 3 / k
  ctx.strokeStyle = theme.halo
  ctx.fillStyle = theme.label
  const textWidth = ctx.measureText(node.label).width
  const sx = node.x * k + cameraX
  const roomRight = width - (sx + node.r * k + 8)
  const roomLeft = sx - node.r * k - 8
  const placeLeft = textWidth * k > roomRight && roomLeft > roomRight
  const x = placeLeft ? node.x - node.r - 5 / k - textWidth : node.x + node.r + 5 / k
  const y = node.y
  ctx.strokeText(node.label, x, y)
  ctx.fillText(node.label, x, y)
  ctx.restore()
}

export function edgeGeometry(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r1: number,
  r2: number
) {
  return trimSegment(x1, y1, x2, y2, r1 + 1.5, r2 + 1.5)
}
