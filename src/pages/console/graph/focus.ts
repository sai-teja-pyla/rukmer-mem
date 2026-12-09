import type { MemoryEdge } from './types'

export function focusIds(id: string | null, edges: MemoryEdge[], showVersions: boolean) {
  if (!id) return []
  const out = [id]
  for (const edge of edges) {
    if (edge.kind === 'version' && !showVersions) continue
    if (edge.source === id) out.push(edge.target)
    else if (edge.target === id) out.push(edge.source)
  }
  return out
}

export function adjacency(edges: MemoryEdge[]) {
  const map = new Map<string, { id: string; kind: MemoryEdge['kind'] }[]>()
  const push = (from: string, id: string, kind: MemoryEdge['kind']) => {
    const list = map.get(from)
    if (list) list.push({ id, kind })
    else map.set(from, [{ id, kind }])
  }
  for (const edge of edges) {
    push(edge.source, edge.target, edge.kind)
    push(edge.target, edge.source, edge.kind)
  }
  return map
}
