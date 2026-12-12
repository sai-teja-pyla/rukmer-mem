import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MemoryGraphPage from './MemoryGraphPage'

vi.mock('../../services/engineClient', () => ({
  engine: {
    graph: () =>
      Promise.resolve({
        nodes: [
          {
            id: 'ent',
            label: 'User',
            kind: 'memory',
            containerTag: 'u_abc',
            facts: [
              {
                id: 'tea',
                subject: 'User',
                predicate: 'prefers',
                object: 'tea',
                originalText: 'User likes tea',
                isLatest: true,
                containerTag: 'u_abc',
                recordedAt: '2024-01-01T00:00:00.000Z',
              },
            ],
          },
        ],
        edges: [],
        tags: ['u_abc'],
      }),
    tags: () => Promise.resolve({ tags: [{ tag: 'u_abc', memories: 1 }] }),
    teams: () => Promise.resolve({ teams: [] }),
  },
}))

function installMedia(overlay: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: overlay && query.includes('max-width'),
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

function Shell() {
  return <Outlet context={{ user: { uid: 'abc' }, homeTag: 'u_abc', memoryScope: 'private', setMemoryScope: () => undefined }} />
}

describe('Memory graph chrome', () => {
  let root: Root | null = null
  let host: HTMLDivElement | null = null

  afterEach(() => {
    act(() => root?.unmount())
    host?.remove()
    root = null
    host = null
  })

  async function render() {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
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
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }

  it('keeps the phone graph clear of the scope control, toolbar, and legend', async () => {
    installMedia(true)
    await render()
    expect(host?.querySelector('[aria-label="Memory scope"]')).toBeNull()
    expect(host?.querySelector('[aria-label="Graph filters"]')).toBeTruthy()
    expect(host?.textContent).not.toContain('Show labels')
    expect(host?.textContent).not.toContain('Color is the space.')

    await act(async () => {
      host?.querySelector<HTMLButtonElement>('[aria-label="Graph filters"]')?.click()
    })
    expect(host?.querySelector('[aria-label="Graph controls"]')).toBeTruthy()
    expect(host?.textContent).toContain('Show labels')
    expect(host?.textContent).toContain('Personal')
  })

  it('keeps a collapsed legend on a wide layout and does not repeat the scope control', async () => {
    installMedia(false)
    await render()
    expect(host?.querySelector('[aria-label="Graph filters"]')).toBeNull()
    expect(host?.querySelector('[aria-label="Memory scope"]')).toBeNull()
    const legend = host?.querySelector('details')
    expect(legend).toBeTruthy()
    expect(legend?.hasAttribute('open')).toBe(false)
    expect(legend?.textContent).toContain('Legend')
  })
})
