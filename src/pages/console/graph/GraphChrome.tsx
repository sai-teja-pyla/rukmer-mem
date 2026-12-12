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
            className={`graph-toggle flex-1 h-7 rounded-md text-[12px] capitalize ${colorMode === mode ? '' : 'graph-muted'}`}
          >
            {mode === 'space' ? 'Space' : 'Tag'}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-[12.5px]">
        <input type="checkbox" checked={showLabels} onChange={(event) => onLabels(event.target.checked)} />
        Show labels
      </label>
      <label className="flex items-center gap-2 text-[12.5px]">
        <input type="checkbox" checked={showVersions} onChange={(event) => onVersions(event.target.checked)} />
        Version chains
      </label>
      <div className="flex items-center gap-1.5">
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Highlight a memory"
          aria-label="Search memories"
          className="graph-search h-8 min-w-0 flex-1 rounded-lg border px-2 text-[12.5px]"
          style={{ borderColor: 'var(--graph-border)' }}
        />
        {query ? (
          <button type="button" className="h-8 px-2 text-[12px] graph-muted" onClick={() => onQuery('')} aria-label="Clear search">
            Clear
          </button>
        ) : null}
        <button type="button" className="h-8 px-2.5 rounded-lg border text-[12.5px] font-medium" style={{ borderColor: 'var(--graph-border)' }} onClick={onFit}>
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
}: {
  model: MemoryGraphModel
  colorMode: 'space' | 'tag'
  theme: GraphThemeName
  resolveSpace: (tag: string) => string
}) {
  const swatches = legendSwatches(model.nodes, colorMode, theme, resolveSpace)
  return (
    <details className="graph-panel w-[min(240px,calc(100vw-1.5rem))] rounded-2xl border px-3 py-2" open>
      <summary className="cursor-pointer text-[12px] font-medium">Legend</summary>
      <div className="mt-2 space-y-2 text-[12px]">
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
    </details>
  )
}
