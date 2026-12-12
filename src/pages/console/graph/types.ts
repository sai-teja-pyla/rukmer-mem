export type SpaceKind = 'personal' | 'organization' | 'team' | 'other'

export type MemoryScope = 'all' | 'private' | 'team'

export type ApiFact = {
  id?: string
  subject?: string
  predicate?: string
  object?: string
  evidence?: string
  originalText?: string
  isLatest?: boolean
  derived?: boolean
  containerTag?: string
  horizon?: string
  validFrom?: string
  validTo?: string | null
  recordedAt?: string
  updatedAt?: string
}

export type ApiNode = {
  id: string
  label?: string
  kind?: string
  type?: string
  source?: string
  containerTag?: string
  createdAt?: string
  text?: string
  originalText?: string
  facts?: ApiFact[]
}

export type ApiEdge = {
  id?: string
  source?: string
  target?: string
  label?: string
  isLatest?: boolean
  derived?: boolean
  subject?: string
  object?: string
  evidence?: string
  containerTag?: string
  originalText?: string
  recordedAt?: string
  updatedAt?: string
  validFrom?: string
  horizon?: string
}

export type ApiGraph = {
  nodes?: ApiNode[]
  edges?: ApiEdge[]
  tags?: string[]
}

export type MemoryNode = {
  id: string
  label: string
  text: string
  kind: 'memory' | 'document'
  space: string
  spaceKind: SpaceKind
  tagKey: string
  tags: string[]
  date: string
  replaced: boolean
  degree: number
  radius: number
}

export type MemoryEdge = {
  id: string
  source: string
  target: string
  kind: 'link' | 'version'
}

export type MemoryGraphModel = {
  nodes: MemoryNode[]
  edges: MemoryEdge[]
  spaces: string[]
}

export const EMPTY_MEMORY_GRAPH: MemoryGraphModel = { nodes: [], edges: [], spaces: [] }
