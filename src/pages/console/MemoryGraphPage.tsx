import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { ChevronDown, Eye } from 'lucide-react'
import { engine } from '../../services/engineClient'
import { countMemories } from '../../services/memoryCount'
import { homeTag as makeHomeTag } from '../../services/tenancy'
import { useMemoryResource } from '../../hooks/useMemoryResource'
import { GraphCountLabel, GraphStatus, graphDataText, graphView } from './memoryStates'
import { spaceLabel as labelSpace, type SpaceRef } from '../../services/spaceLabel'
import { ScopeFilter, type MemoryScope } from '../../components/console/ScopeFilter'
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
  const resource = useMemoryResource(
    async () => {
      const [data, tags] = await Promise.all([engine.graph(undefined, memoryScope), engine.tags(memoryScope)])
      return {
        graph: { nodes: data.nodes || [], edges: data.edges || [], tags: data.tags || [] } as ApiGraph,
        tags: (tags.tags || []) as { tag: string; memories: number }[],
      }
    },
    { enabled: !!homeTag, reloadKey: memoryScope }
  )
  const graph = resource.placeholder ? EMPTY_API : resource.data?.graph || EMPTY_API
  const tagRows = resource.placeholder ? [] : resource.data?.tags || []
  const [teams, setTeams] = useState<SpaceRef[]>([])
  const [space, setSpace] = useState('all')
  const [menuOpen, setMenuOpen] = useState(false)
  const [colorMode, setColorMode] = useState<'space' | 'tag'>('space')
  const [showLabels, setShowLabels] = useState(true)
  const [showVersions, setShowVersions] = useState(true)
  const [query, setQuery] = useState('')
  const [fitTick, setFitTick] = useState(0)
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
      if (event.key === 'Escape') setQuery('')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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
  const loadPhase = graphView(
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
    setQuery('')
  }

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
        ariaLabel={loadPhase === 'ready' ? graphDataText(model.nodes) : 'Memory graph'}
      />

      <div ref={menuRef} className="absolute top-3 left-3 z-20 flex flex-col items-start gap-2 w-[min(300px,calc(100%-1.5rem))]">
        <ScopeFilter className="graph-panel rounded-xl px-1 py-0.5" value={memoryScope} onChange={(scope) => ctx?.setMemoryScope?.(scope)} />
        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          className="graph-chip flex items-center gap-2.5 w-full rounded-xl px-2.5 py-2 text-left"
        >
          <span className="h-7 w-7 rounded-full border flex items-center justify-center graph-muted shrink-0" style={{ borderColor: 'var(--graph-border)' }}>
            <Eye size={14} />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[13.5px] font-medium truncate">{spaceName}</span>
            <GraphCountLabel phase={loadPhase} count={memoryCount} />
          </span>
          <ChevronDown size={16} className={`graph-muted shrink-0 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
        </button>
        {menuOpen ? (
          <div className="graph-panel w-full rounded-xl border py-1 max-h-64 overflow-auto">
            <button type="button" onClick={() => chooseSpace('all')} className="graph-hover w-full text-left px-3 py-1.5 text-[13px]">
              All Spaces
            </button>
            {spaces.map((tag) => (
              <button key={tag} type="button" title={tag} onClick={() => chooseSpace(tag)} className="graph-hover w-full text-left px-3 py-1.5 text-[13px] truncate">
                {labelSpace(tag, { homeTag, teams }).label}
              </button>
            ))}
          </div>
        ) : null}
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
      </div>

      {loadPhase === 'ready' ? (
        <div className="absolute left-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20">
          <GraphLegend model={model} colorMode={colorMode} theme={theme} resolveSpace={resolveSpace} />
        </div>
      ) : (
        <div className="absolute inset-0 z-[15] flex items-center justify-center pointer-events-none">
          <GraphStatus phase={loadPhase} onRetry={resource.retry} />
        </div>
      )}
    </div>
  )
}
