export type Camera = { x: number; y: number; k: number }

export const MIN_ZOOM = 0.12
export const MAX_ZOOM = 3.4

export function clampZoom(k: number) {
  if (!Number.isFinite(k)) return 1
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k))
}

export function worldToScreen(cam: Camera, x: number, y: number) {
  return { x: x * cam.k + cam.x, y: y * cam.k + cam.y }
}

export function screenToWorld(cam: Camera, x: number, y: number) {
  const k = cam.k || 1
  return { x: (x - cam.x) / k, y: (y - cam.y) / k }
}

export function panBy(cam: Camera, dx: number, dy: number): Camera {
  return { x: cam.x + dx, y: cam.y + dy, k: cam.k }
}

/** Zoom toward a screen point so that world point stays under the cursor. */
export function zoomAt(cam: Camera, sx: number, sy: number, factor: number): Camera {
  const world = screenToWorld(cam, sx, sy)
  const k = clampZoom(cam.k * factor)
  return { k, x: sx - world.x * k, y: sy - world.y * k }
}

export type ViewPadding = number | { top?: number; right?: number; bottom?: number; left?: number }

/**
 * Docked chrome reserves a left column for the toolbar.
 * Overlay chrome (phones, and touch tablets) only needs room for a small chip.
 */
export function viewPadding(
  width: number,
  height: number,
  overlay = width < 768
): { top: number; right: number; bottom: number; left: number } {
  if (overlay) {
    return { top: 68, right: 28, bottom: 76, left: 28 }
  }
  return {
    top: 40,
    right: Math.min(140, Math.max(40, width * 0.08)),
    bottom: Math.min(88, Math.max(36, height * 0.1)),
    left: Math.min(280, Math.max(40, width * 0.26)),
  }
}

function padBox(padding: ViewPadding, width: number, height: number) {
  const raw =
    typeof padding === 'number'
      ? { top: padding, right: padding, bottom: padding, left: padding }
      : { top: padding.top ?? 48, right: padding.right ?? 48, bottom: padding.bottom ?? 48, left: padding.left ?? 48 }
  const maxX = Math.max(0, width / 2 - 8)
  const maxY = Math.max(0, height / 2 - 8)
  return {
    top: Math.min(raw.top, maxY),
    right: Math.min(raw.right, maxX),
    bottom: Math.min(raw.bottom, maxY),
    left: Math.min(raw.left, maxX),
  }
}

export function fitCamera(
  points: { x: number; y: number; r?: number }[],
  width: number,
  height: number,
  padding: ViewPadding = 48
): Camera {
  if (!points.length || width <= 2 || height <= 2) {
    return { x: width / 2, y: height / 2, k: 1 }
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const point of points) {
    const r = point.r ?? 0
    minX = Math.min(minX, point.x - r)
    minY = Math.min(minY, point.y - r)
    maxX = Math.max(maxX, point.x + r)
    maxY = Math.max(maxY, point.y + r)
  }
  const bw = Math.max(1, maxX - minX)
  const bh = Math.max(1, maxY - minY)
  const pad = padBox(padding, width, height)
  const innerW = Math.max(1, width - pad.left - pad.right)
  const innerH = Math.max(1, height - pad.top - pad.bottom)
  const k = clampZoom(Math.min(innerW / bw, innerH / bh))
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  return { k, x: pad.left + innerW / 2 - cx * k, y: pad.top + innerH / 2 - cy * k }
}

export function trimSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  trimStart: number,
  trimEnd: number
) {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  const start = Math.min(trimStart, len / 2)
  const end = Math.min(trimEnd, len / 2)
  return {
    x1: x1 + (dx / len) * start,
    y1: y1 + (dy / len) * start,
    x2: x2 - (dx / len) * end,
    y2: y2 - (dy / len) * end,
  }
}
