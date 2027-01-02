import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { ChevronDown, Eye, SlidersHorizontal, X } from 'lucide-react'
import { engine } from '../../services/engineClient'
import { countMemories } from '../../services/memoryCount'
import { homeTag as makeHomeTag } from '../../services/tenancy'
import { useMemoryResource } from '../../hooks/useMemoryResource'
import { GraphCountLabel, GraphStatus, graphCountText, graphDataText, graphView } from './memoryStates'
import { spaceLabel as labelSpace, type SpaceRef } from '../../services/spaceLabel'
import type { MemoryScope } from '../../components/console/ScopeFilter'
import type { UserProfile } from '../../types'
import { buildMemoryGraph } from './graph/buildGraph'
import { GraphCanvas } from './graph/GraphCanvas'
import { GraphLegend, GraphToolbar } from './graph/GraphChrome'
import { nodeMatches } from './graph/labels'
import type { ApiGraph } from './graph/types'
import type { GraphThemeName } from './graph/palette'

const EMPTY_API: ApiGraph = { nodes: [], edges: [], tags: [] }

function useGraphTheme(ref: React.RefObject<HTMLElement | null>): GraphThemeName {
  const [theme, setTheme] = useState<GraphThemeName>(() =>
    typeof document !== 'undefined' && document.querySelector('.theme-light') ? 'light' : 'dark'
  )
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const watched: Element[] = []
    let parent: Element | null = node
    while (parent) {
      watched.push(parent)
      parent = parent.parentElement
    }
    const read = () => setTheme(watched.some((el) => el.classList.contains('theme-light')) ? 'light' : 'dark')
    read()
    const observer = new MutationObserver(read)
    for (const el of watched) observer.observe(el, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [ref])
  return theme
}

const OVERLAY_QUERY = '(max-width: 767px), (hover: none) and (pointer: coarse) and (max-width: 1180px)'

function useOverlayChrome() {
  const [overlay, setOverlay] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(OVERLAY_QUERY).matches : false
  )
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(OVERLAY_QUERY)
    const apply = () => setOverlay(media.matches)
    apply()
    media.addEventListener?.('change', apply)
    return () => media.removeEventListener?.('change', apply)
  }, [])
  return overlay
}

function scopeShort(scope: MemoryScope) {
  if (scope === 'team') return 'Org'
  if (scope === 'all') return 'All scopes'
  return 'Personal'
}

export default function MemoryGraphPage() {
  const ctx = useOutletContext<{
    user: UserProfile
    homeTag: string
    memoryScope?: MemoryScope
    setMemoryScope?: (scope: MemoryScope) => void
  }>()
  const homeTag = ctx?.homeTag || (ctx?.user?.uid ? makeHomeTag(ctx.user.uid) : '')
  const memoryScope = ctx?.memoryScope || 'all'
  const rootRef = useRef<HTMLDivElement>(null)
  const theme = useGraphTheme(rootRef)
  const overlay = useOverlayChrome()
  const resource = useMemoryResource(
    async () => {
      const started = Date.now()
      try {
        const [data, tags] = await Promise.all([engine.graph(undefined, memoryScope), engine.tags(memoryScope)])
        return {
          graph: { nodes: data.nodes || [], edges: data.edges || [], tags: data.tags || [] } as ApiGraph,
          tags: (tags.tags || []) as { tag: string; memories: number }[],
        }
      } catch (err) {
        console.warn('[memory-graph] load failed', {
          scope: memoryScope,
          durationMs: Date.now() - started,
          error: err instanceof Error ? err.message : String(err),
        })
        throw err
      }
    },
    { enabled: !!homeTag, key: 'graph', reloadKey: memoryScope }
  )
  const graphLoaded = Array.isArray(resource.data?.graph?.nodes)
  const missingGraph = resource.phase === 'ready' && !resource.placeholder && resource.data != null && !graphLoaded
  const [missingRetry, setMissingRetry] = useState(0)
  useEffect(() => {
    setMissingRetry(0)
  }, [memoryScope])
  useEffect(() => {
    if (!missingGraph || missingRetry > 0) return
    setMissingRetry(1)
    resource.reload()
  }, [missingGraph, missingRetry, resource])
  const graph = resource.placeholder || !graphLoaded ? EMPTY_API : resource.data?.graph || EMPTY_API
  const tagRows = resource.placeholder || !graphLoaded ? [] : resource.data?.tags || []
  const [teams, setTeams] = useState<SpaceRef[]>([])
  const [space, setSpace] = useState('all')
  const [menuOpen, setMenuOpen] = useState(false)
  const [colorMode, setColorMode] = useState<'space' | 'tag'>('space')
  const [showLabels, setShowLabels] = useState(true)
  const [showVersions, setShowVersions] = useState(true)
  const [query, setQuery] = useState('')
  const [fitTick, setFitTick] = useState(0)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [legendOpen, setLegendOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setSpace('all')
  }, [memoryScope])

  useEffect(() => {
    engine.teams().then((out) => setTeams(out.teams || [])).catch(() => setTeams([]))
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onDoc = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [menuOpen])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (sheetOpen || menuOpen) {
        setSheetOpen(false)
        setMenuOpen(false)
        return
      }
      setQuery('')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheetOpen, menuOpen])

  const resolveSpace = useCallback(
    (tag: string) => labelSpace(tag, { homeTag, teams }).label,
    [homeTag, teams]
  )

  const model = useMemo(
    () => buildMemoryGraph(graph, { space, memoryScope }),
    [graph, space, memoryScope]
  )

  const spaces = useMemo(() => {
    const tags = new Set<string>()
    for (const tag of graph.tags || []) if (tag) tags.add(tag)
    for (const node of graph.nodes || []) if (node.containerTag) tags.add(node.containerTag)
    return [...tags]
  }, [graph])

  const memoryCount = countMemories(tagRows, space)
  const spaceName = labelSpace(space, { homeTag, teams }).label
  const loadPhase = missingGraph
    ? missingRetry > 0 && resource.phase !== 'loading'
      ? 'error'
      : 'loading'
    : graphView(
        resource.placeholder || resource.phase === 'loading' ? 'loading' : resource.phase,
        memoryCount,
        model.nodes.length > 0
      )
  const matchCount = useMemo(() => {
    const q = query.trim()
    if (!q) return null
    return model.nodes.filter((node) => nodeMatches(node, q, resolveSpace(node.space))).length
  }, [model, query, resolveSpace])

  const chooseSpace = (id: string) => {
    setSpace(id)
    setMenuOpen(false)
    setSheetOpen(false)
    setQuery('')
  }

  const toolbar = (
    <GraphToolbar
      colorMode={colorMode}
      showLabels={showLabels}
      showVersions={showVersions}
      query={query}
      matchCount={matchCount}
      onColorMode={setColorMode}
      onLabels={setShowLabels}
      onVersions={setShowVersions}
      onQuery={setQuery}
      onFit={() => setFitTick((tick) => tick + 1)}
    />
  )

  const spaceButtons = (
    <>
      <button type="button" onClick={() => chooseSpace('all')} className="graph-hover w-full text-left min-h-11 px-3 text-[13.5px] touch-manipulation">
        All Spaces
      </button>
      {spaces.map((tag) => (
        <button key={tag} type="button" title={tag} onClick={() => chooseSpace(tag)} className="graph-hover w-full text-left min-h-11 px-3 text-[13.5px] truncate touch-manipulation">
          {labelSpace(tag, { homeTag, teams }).label}
        </button>
      ))}
    </>
  )

  return (
    <div ref={rootRef} className="memory-graph h-full min-h-0 relative overflow-hidden">
      <GraphCanvas
        className="absolute inset-0"
        model={model}
        theme={theme}
        colorMode={colorMode}
        showLabels={showLabels}
        showVersions={showVersions}
        query={query}
        fitTick={fitTick}
        resolveSpace={resolveSpace}
        overlay={overlay}
        ariaLabel={loadPhase === 'ready' ? graphDataText(model.nodes) : 'Memory graph'}
      />

      {overlay ? (
        <div className="absolute top-3 left-3 z-20 max-w-[min(320px,calc(100%-1.5rem))]">
          <button
            type="button"
            aria-expanded={sheetOpen}
            aria-label="Graph filters"
            onClick={() => setSheetOpen(true)}
            className="graph-chip flex items-center gap-2.5 max-w-full min-h-11 rounded-full pl-1.5 pr-3 text-left touch-manipulation"
          >
            <span className="h-8 w-8 rounded-full border flex items-center justify-center graph-muted shrink-0" style={{ borderColor: 'var(--graph-border)' }}>
              <SlidersHorizontal size={14} />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-medium truncate">{spaceName}</span>
              <span className="block text-[11.5px] graph-muted truncate">
                {scopeShort(memoryScope)} · {graphCountText(loadPhase, memoryCount)}
              </span>
            </span>
          </button>
        </div>
      ) : (
        <div ref={menuRef} className="absolute top-3 left-3 z-20 flex flex-col items-start gap-2 w-[min(280px,calc(100%-1.5rem))]">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            className="graph-chip flex items-center gap-2.5 w-full min-h-11 rounded-xl px-2.5 py-1.5 text-left touch-manipulation"
          >
            <span className="h-8 w-8 rounded-full border flex items-center justify-center graph-muted shrink-0" style={{ borderColor: 'var(--graph-border)' }}>
              <Eye size={14} />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[13.5px] font-medium truncate">{spaceName}</span>
              <GraphCountLabel phase={loadPhase} count={memoryCount} />
            </span>
            <ChevronDown size={16} className={`graph-muted shrink-0 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
          </button>
          {menuOpen ? <div className="graph-panel w-full rounded-xl border py-1 max-h-64 overflow-auto overscroll-contain">{spaceButtons}</div> : null}
          {toolbar}
        </div>
      )}

      {loadPhase === 'ready' ? (
        <div className="absolute left-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20">
          {overlay ? (
            <div className="flex flex-col items-start gap-2">
              {legendOpen ? <GraphLegend expanded model={model} colorMode={colorMode} theme={theme} resolveSpace={resolveSpace} /> : null}
              <button
                type="button"
                aria-pressed={legendOpen}
                onClick={() => setLegendOpen((open) => !open)}
                className="graph-panel min-h-11 rounded-full border px-3.5 text-[13px] font-medium touch-manipulation"
              >
                Legend
              </button>
            </div>
          ) : (
            <GraphLegend model={model} colorMode={colorMode} theme={theme} resolveSpace={resolveSpace} />
          )}
        </div>
      ) : (
        <div className="absolute inset-0 z-[15] flex items-center justify-center pointer-events-none">
          <GraphStatus phase={loadPhase} onRetry={resource.retry} />
        </div>
      )}

      {overlay && sheetOpen ? (
        <div className="absolute inset-0 z-30 flex flex-col justify-end">
          <button type="button" aria-label="Close graph controls" className="absolute inset-0 bg-black/45" onClick={() => setSheetOpen(false)} />
          <div
            role="dialog"
            aria-label="Graph controls"
            className="graph-sheet graph-panel relative max-h-[min(68vh,520px)] overflow-y-auto overscroll-contain rounded-t-2xl border px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          >
            <div className="mx-auto mb-2 h-1 w-9 rounded-full" style={{ background: 'var(--graph-border)' }} />
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[13px] font-medium">
                {scopeShort(memoryScope)} · {spaceName}
              </p>
              <button type="button" aria-label="Close" className="h-11 w-11 inline-flex items-center justify-center rounded-full touch-manipulation" onClick={() => setSheetOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="graph-panel rounded-xl border py-1 mb-2 max-h-40 overflow-auto overscroll-contain">{spaceButtons}</div>
            {toolbar}
          </div>
        </div>
      ) : null}
    </div>
  )
}
