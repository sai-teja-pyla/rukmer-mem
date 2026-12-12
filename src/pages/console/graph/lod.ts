/** Zoom thresholds for the memory graph. Below FAR, labels and arrowheads drop out. */
export const LOD_FAR = 0.45
export const LOD_MID = 0.9
export const LOD_LABEL_HOVER_MIN = 0.22

export type DetailLevel = 'far' | 'mid' | 'near'

export function detailLevel(zoom: number): DetailLevel {
  if (!(zoom > 0) || zoom < LOD_FAR) return 'far'
  if (zoom < LOD_MID) return 'mid'
  return 'near'
}

export function shouldDrawLabel(opts: {
  zoom: number
  degree: number
  focused: boolean
  matched: boolean
  labelsEnabled: boolean
}) {
  if (!opts.labelsEnabled) return false
  if (!(opts.zoom >= LOD_LABEL_HOVER_MIN)) return false
  if (opts.focused || opts.matched) return true
  if (opts.zoom < LOD_FAR) return false
  if (opts.zoom < LOD_MID) return opts.degree >= 4
  return true
}

/** Glow, gloss, and version arrowheads. Skipped when the camera is far out. */
export function shouldDrawNodeDetail(zoom: number) {
  return zoom >= LOD_FAR
}

export function shouldGlow(zoom: number, degree: number, hot: boolean, nodeCount: number) {
  if (hot) return true
  if (zoom < LOD_FAR) return false
  if (nodeCount > 700 && zoom < LOD_MID && degree < 3) return false
  return zoom >= LOD_MID || degree >= 5 || nodeCount <= 250
}

export function nodeAlpha(opts: {
  replaced: boolean
  inFocus: boolean
  hasFocus: boolean
  searching: boolean
  matched: boolean
}) {
  if (opts.hasFocus) return opts.inFocus ? 1 : 0.1
  if (opts.searching) return opts.matched ? 1 : 0.16
  return opts.replaced ? 0.28 : 1
}
