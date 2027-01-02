import React, { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ContainerTagsPage from './ContainerTagsPage'
import MemoryGraphPage from './MemoryGraphPage'
import type { MemoryScope } from '../../components/console/ScopeFilter'

const graphCalls: string[] = []
const tagCalls: string[] = []

vi.mock('../../services/engineClient', () => ({
  engine: {
    graph: (_tag?: string, scope?: string) => {
      graphCalls.push(scope || 'all')
      const space = scope === 'team' ? 'org_acme' : 'u_abc'
      return Promise.resolve({
        nodes: [
          {
            id: 'ent',
            label: 'Nori',
            kind: 'memory',
            containerTag: space,
            facts: [
              {
                id: 'tea',
                subject: 'Nori',
                predicate: 'prefers',
                object: 'jasmine tea',
                originalText: 'Nori prefers jasmine tea',
                isLatest: true,
                containerTag: space,
                recordedAt: '2024-01-01T00:00:00.000Z',
              },
            ],
          },
        ],
        edges: [],
        tags: [space],
      })
    },
    tags: (scope?: string) => {
      tagCalls.push(scope || 'all')
      const tag = scope === 'team' ? 'org_acme' : 'u_abc'
      return Promise.resolve({ tags: [{ tag, documents: 1, memories: 2 }] })
    },
    teams: () => Promise.resolve({ teams: [{ id: 'acme', name: 'Acme', tag: 'org_acme' }] }),
  },
}))

function installMedia() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false && query.includes('max-width'),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
}

function sharedClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 45_000,
        gcTime: 8 * 60_000,
        refetchOnWindowFocus: false,
        retry: 0,
      },
    },
  })
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

describe('memory resource cache', () => {
  let root: Root | null = null
  let host: HTMLDivElement | null = null

  beforeEach(() => {
    graphCalls.length = 0
    tagCalls.length = 0
    installMedia()
  })

  afterEach(() => {
    act(() => root?.unmount())
    host?.remove()
    root = null
    host = null
  })

  async function mount(page: 'tags' | 'graph', scope: MemoryScope, client: QueryClient, onScope?: (scope: MemoryScope) => void) {
    act(() => root?.unmount())
    host?.remove()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    function Shell() {
      const [memoryScope, setMemoryScope] = useState(scope)
      return (
        <Outlet
          context={{
            user: { uid: 'abc' },
            homeTag: 'u_abc',
            memoryScope,
            setMemoryScope: (next: MemoryScope) => {
              setMemoryScope(next)
              onScope?.(next)
            },
          }}
        />
      )
    }
    await act(async () => {
      root?.render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[page === 'tags' ? '/container-tags' : '/memory-graph']}>
            <Routes>
              <Route element={<Shell />}>
                <Route path="/container-tags" element={<ContainerTagsPage />} />
                <Route path="/memory-graph" element={<MemoryGraphPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      )
    })
    await flush()
  }

  it.each(['team', 'private', 'all'] as const)('loads the graph after container tags in %s scope', async (scope) => {
    const client = sharedClient()
    await mount('tags', scope, client)
    expect(host?.querySelector('[data-phase="ready"]')).toBeTruthy()
    expect(host?.textContent).toMatch(/Personal|Acme|Organization/)
    await mount('graph', scope, client)
    expect(graphCalls).toContain(scope)
    expect(host?.querySelector('[data-testid="memory-graph-canvas"]')).toBeTruthy()
    expect(host?.querySelector('canvas')?.getAttribute('aria-label') || '').toMatch(/jasmine tea|prefers jasmine/i)
    expect(host?.textContent).not.toContain("Couldn't load your memories")
    expect(host?.textContent).toMatch(/total memories/)
  })

  it('still renders the tags table after opening the graph first', async () => {
    const client = sharedClient()
    await mount('graph', 'team', client)
    expect(graphCalls.length).toBeGreaterThan(0)
    await mount('tags', 'team', client)
    expect(host?.textContent).toContain('Container Tags')
    expect(host?.querySelector('[data-phase="ready"]')).toBeTruthy()
    expect(host?.textContent).toMatch(/Acme|org_acme|Organization/)
    expect(tagCalls).toContain('team')
  })

  it('refetches when the memory scope changes', async () => {
    const client = sharedClient()
    let setScope: ((scope: MemoryScope) => void) | null = null
    act(() => root?.unmount())
    host?.remove()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    function Shell() {
      const [memoryScope, setMemoryScope] = useState<MemoryScope>('team')
      setScope = setMemoryScope
      return <Outlet context={{ user: { uid: 'abc' }, homeTag: 'u_abc', memoryScope, setMemoryScope }} />
    }
    await act(async () => {
      root?.render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={['/memory-graph']}>
            <Routes>
              <Route element={<Shell />}>
                <Route path="/memory-graph" element={<MemoryGraphPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      )
    })
    await flush()
    expect(graphCalls).toContain('team')
    const before = graphCalls.length
    await act(async () => {
      setScope?.('private')
    })
    await flush()
    expect(graphCalls.length).toBeGreaterThan(before)
    expect(graphCalls).toContain('private')
  })

  it('does not treat tags-only cache data as a ready empty graph', async () => {
    const client = sharedClient()
    client.setQueryData(['memory-resource', 'graph', 'team'], { tags: [{ tag: 'org_acme', memories: 4 }] })
    await mount('graph', 'team', client)
    expect(graphCalls.length).toBeGreaterThan(0)
    expect(host?.querySelector('canvas')?.getAttribute('aria-label') || '').toMatch(/jasmine tea|prefers jasmine/i)
  })
})
