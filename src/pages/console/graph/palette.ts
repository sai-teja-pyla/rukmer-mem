import type { SpaceKind } from './types'

export type GraphThemeName = 'dark' | 'light'

export type GraphTheme = {
  mode: GraphThemeName
  background: string
  vignette: string
  edge: string
  edgeHot: string
  version: string
  label: string
  halo: string
  search: string
  ring: string
}

const SPACE_COLOR: Record<SpaceKind, Record<GraphThemeName, string>> = {
  personal: { dark: '#e7b008', light: '#a16207' },
  organization: { dark: '#2ec4b6', light: '#0f766e' },
  team: { dark: '#c084fc', light: '#7e22ce' },
  other: { dark: '#94a3b8', light: '#475569' },
}

const SPACE_ORDER: SpaceKind[] = ['personal', 'organization', 'team', 'other']

const SPACE_NAME: Record<SpaceKind, string> = {
  personal: 'Personal',
  organization: 'Organization',
  team: 'Team',
  other: 'Other',
}

export function spaceKindOf(tag: string): SpaceKind {
  const value = String(tag || '')
  if (value.startsWith('tm_')) return 'team'
  if (value.startsWith('org_')) return 'organization'
  if (value.startsWith('u_')) return 'personal'
  return 'other'
}

export function defaultSpaceName(tag: string) {
  const kind = spaceKindOf(tag)
  if (kind === 'other') return tag || 'Space'
  return SPACE_NAME[kind]
}

export function graphTheme(mode: GraphThemeName): GraphTheme {
  if (mode === 'light') {
    return {
      mode,
      background: '#f4f5f7',
      vignette: 'rgba(24, 24, 27, 0.045)',
      edge: 'rgba(24, 24, 27, 0.22)',
      edgeHot: 'rgba(24, 24, 27, 0.72)',
      version: '#be123c',
      label: '#18181b',
      halo: 'rgba(244, 245, 247, 0.94)',
      search: '#b45309',
      ring: '#18181b',
    }
  }
  return {
    mode: 'dark',
    background: '#08090d',
    vignette: 'rgba(0, 0, 0, 0.5)',
    edge: 'rgba(226, 232, 240, 0.18)',
    edgeHot: 'rgba(255, 250, 245, 0.82)',
    version: '#fb7185',
    label: '#f4f1ea',
    halo: 'rgba(8, 9, 13, 0.9)',
    search: '#fde68a',
    ring: '#f8fafc',
  }
}

export function tagColor(tag: string, mode: GraphThemeName) {
  let hash = 2166136261
  const text = tag || 'untagged'
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  const hue = Math.abs(hash) % 360
  const sat = mode === 'dark' ? 70 : 58
  const light = mode === 'dark' ? 64 : 34
  return `hsl(${hue} ${sat}% ${light}%)`
}

export function nodeColor(
  node: { spaceKind: SpaceKind; tagKey: string },
  mode: 'space' | 'tag',
  theme: GraphThemeName
) {
  if (mode === 'tag') return tagColor(node.tagKey || 'untagged', theme)
  return SPACE_COLOR[node.spaceKind][theme]
}

export function withAlpha(color: string, alpha: number) {
  if (color.startsWith('hsl')) return color.replace(/^hsl\(/, 'hsl(').replace(/\)$/, ` / ${alpha})`)
  const hex = color.replace('#', '')
  const n = Number.parseInt(hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex, 16)
  if (!Number.isFinite(n)) return color
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function legendSwatches(
  nodes: { space: string; spaceKind: SpaceKind; tagKey: string }[],
  mode: 'space' | 'tag',
  theme: GraphThemeName,
  nameOf: (tag: string) => string = defaultSpaceName
) {
  if (mode === 'space') {
    const present = new Set(nodes.map((node) => node.spaceKind))
    return SPACE_ORDER.filter((kind) => present.has(kind)).map((kind) => ({
      id: kind,
      color: SPACE_COLOR[kind][theme],
      label: SPACE_NAME[kind],
    }))
  }
  const counts = new Map<string, number>()
  for (const node of nodes) {
    const key = node.tagKey || node.space || 'untagged'
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const top = ranked.slice(0, 8)
  const swatches = top.map(([tag]) => {
    const label = nameOf(tag)
    return { id: tag, color: tagColor(tag, theme), label: label || tag }
  })
  const seen = new Map<string, number>()
  for (const swatch of swatches) seen.set(swatch.label, (seen.get(swatch.label) || 0) + 1)
  for (const swatch of swatches) {
    if ((seen.get(swatch.label) || 0) > 1 && swatch.label !== swatch.id) {
      swatch.label = `${swatch.label} (${swatch.id.slice(0, 10)})`
    }
  }
  if (ranked.length > top.length) {
    swatches.push({ id: 'more', color: SPACE_COLOR.other[theme], label: `+${ranked.length - top.length} tags` })
  }
  return swatches
}
