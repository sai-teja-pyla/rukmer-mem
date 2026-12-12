import React from 'react'
import type { GraphThemeName } from './palette'
import type { MemoryGraphModel } from './types'
import { legendSwatches } from './palette'

export function GraphToolbar({
  colorMode,
  showLabels,
  showVersions,
  query,
  matchCount,
  onColorMode,
  onLabels,
  onVersions,
  onQuery,
  onFit,
}: {
  colorMode: 'space' | 'tag'
  showLabels: boolean
  showVersions: boolean
  query: string
  matchCount: number | null
  onColorMode: (mode: 'space' | 'tag') => void
  onLabels: (value: boolean) => void
  onVersions: (value: boolean) => void
  onQuery: (value: string) => void
  onFit: () => void
}) {
  return (
    <div className="graph-panel w-full rounded-2xl border p-2.5 space-y-2">
      <div className="flex items-center gap-1 rounded-lg p-0.5" style={{ background: 'var(--graph-hover)' }} role="group" aria-label="Color by">
        {(['space', 'tag'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={colorMode === mode}
            onClick={() => onColorMode(mode)}
            className={`graph-toggle flex-1 h-11 sm:h-9 rounded-md text-[13px] capitalize touch-manipulation ${colorMode === mode ? '' : 'graph-muted'}`}
          >
            {mode === 'space' ? 'Space' : 'Tag'}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2.5 min-h-11 sm:min-h-9 text-[13px] touch-manipulation">
        <input className="h-4 w-4" type="checkbox" checked={showLabels} onChange={(event) => onLabels(event.target.checked)} />
        Show labels
      </label>
      <label className="flex items-center gap-2.5 min-h-11 sm:min-h-9 text-[13px] touch-manipulation">
        <input className="h-4 w-4" type="checkbox" checked={showVersions} onChange={(event) => onVersions(event.target.checked)} />
        Version chains
      </label>
      <div className="flex items-center gap-1.5">
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Highlight a memory"
          aria-label="Search memories"
          className="graph-search h-11 min-w-0 flex-1 rounded-lg border px-2.5 text-base sm:h-9 sm:text-[13px]"
          style={{ borderColor: 'var(--graph-border)' }}
        />
        {query ? (
          <button type="button" className="h-11 sm:h-9 px-2.5 text-[13px] graph-muted touch-manipulation" onClick={() => onQuery('')} aria-label="Clear search">
            Clear
          </button>
        ) : null}
        <button type="button" className="h-11 sm:h-9 px-3 rounded-lg border text-[13px] font-medium touch-manipulation" style={{ borderColor: 'var(--graph-border)' }} onClick={onFit}>
          Fit
        </button>
      </div>
      {matchCount != null ? (
        <p className="text-[11.5px] graph-muted">{matchCount === 0 ? 'No match' : `${matchCount} highlighted`}</p>
      ) : null}
    </div>
  )
}

export function GraphLegend({
  model,
  colorMode,
  theme,
  resolveSpace,
  expanded = false,
}: {
  model: MemoryGraphModel
  colorMode: 'space' | 'tag'
  theme: GraphThemeName
  resolveSpace: (tag: string) => string
  /** Render the body open, for the mobile toggle. Desktop uses a collapsed details element. */
  expanded?: boolean
}) {
  const swatches = legendSwatches(model.nodes, colorMode, theme, resolveSpace)
  const body = (
    <div className="mt-2 space-y-2 text-[12.5px] max-h-[min(42vh,280px)] overflow-auto">
      <p className="graph-muted">{colorMode === 'space' ? 'Color is the space.' : 'Color is the container tag.'}</p>
      <div className="space-y-1">
        {swatches.map((swatch) => (
          <p key={swatch.id} className="flex items-center gap-2 min-w-0">
            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: swatch.color, boxShadow: `0 0 8px ${swatch.color}` }} />
            <span className="truncate">{swatch.label}</span>
          </p>
        ))}
      </div>
      <p className="flex items-center gap-2 graph-muted">
        <span className="inline-block w-7 border-t" style={{ borderColor: 'var(--graph-muted)' }} />
        Related memories
      </p>
      <p className="flex items-center gap-2">
        <span className="inline-block w-7 border-t border-dashed" style={{ borderColor: 'var(--graph-version, #fb7185)' }} />
        Version chain, old to new
      </p>
      <p className="graph-muted">Larger nodes have more connections. Faded nodes were replaced.</p>
    </div>
  )
  if (expanded) {
    return (
      <div className="graph-panel w-[min(240px,calc(100vw-1.5rem))] rounded-2xl border px-3 py-2.5 shadow-[0_16px_40px_rgba(0,0,0,0.28)]">
        <p className="text-[13px] font-medium">Legend</p>
        {body}
      </div>
    )
  }
  return (
    <details className="graph-panel w-[min(240px,calc(100vw-1.5rem))] rounded-2xl border px-3 py-1.5">
      <summary className="cursor-pointer min-h-11 flex items-center text-[13px] font-medium touch-manipulation">Legend</summary>
      {body}
    </details>
  )
}
