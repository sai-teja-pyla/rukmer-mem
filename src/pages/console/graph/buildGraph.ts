import { humanizePredicate, isGenericSubject, readableMemory } from './labels'
import { spaceKindOf } from './palette'
import {
  EMPTY_MEMORY_GRAPH,
  type ApiEdge,
  type ApiFact,
  type ApiGraph,
  type ApiNode,
  type MemoryEdge,
  type MemoryGraphModel,
  type MemoryNode,
  type MemoryScope,
} from './types'

export type BuildOpts = {
  space?: string
  memoryScope?: MemoryScope
}

type RawFact = {
  id: string
  subject: string
  predicate: string
  object: string
  originalText: string
  isLatest: boolean
  derived: boolean
  containerTag: string
  recordedAt: string
  updatedAt: string
  validFrom: string
  horizon: string
}

const LINK_CAP = 7
const LINK_WORDS = new Set(
  'memory about notes note with from this that item user your have been were they them their into over under after before where which there these those'.split(' ')
)

export function allowsTag(tag: string, opts: BuildOpts = {}) {
  const value = String(tag || '').trim()
  if (!value) return false
  const kind = spaceKindOf(value)
  const scope = opts.memoryScope || 'all'
  if (scope === 'private' && (kind === 'team' || kind === 'organization')) return false
  if (scope === 'team' && kind !== 'team' && kind !== 'organization') return false
  const space = opts.space && opts.space !== 'all' ? opts.space : ''
  if (space && value !== space) return false
  return true
}

export function radiusFor(degree: number) {
  return Math.min(16, 4.2 + Math.sqrt(Math.max(0, degree)) * 2.05)
}

function fnv(text: string) {
  let hash = 2166136261
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return (hash >>> 0).toString(36)
}

function stamp(fact: RawFact) {
  const value = Date.parse(fact.recordedAt || fact.updatedAt || fact.validFrom || '')
  return Number.isNaN(value) ? 0 : value
}

function tokens(text: string) {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 4)
}

function chainKey(fact: RawFact) {
  return `${fact.containerTag}\0${fact.subject.trim().toLowerCase()}\0${fact.predicate.trim().toLowerCase()}`
}

export function buildMemoryGraph(api: ApiGraph | null | undefined, opts: BuildOpts = {}): MemoryGraphModel {
  const sourceNodes = api?.nodes || []
  const sourceEdges = api?.edges || []
  const nodeById = new Map<string, ApiNode>(sourceNodes.map((node) => [node.id, node]))
  const facts = new Map<string, RawFact>()

  const upsert = (partial: RawFact) => {
    if (!allowsTag(partial.containerTag, opts)) return
    const prev = facts.get(partial.id)
    if (!prev) {
      facts.set(partial.id, partial)
      return
    }
    if (!prev.originalText && partial.originalText) prev.originalText = partial.originalText
    if (!prev.recordedAt && partial.recordedAt) prev.recordedAt = partial.recordedAt
    if (!prev.updatedAt && partial.updatedAt) prev.updatedAt = partial.updatedAt
    if (!prev.validFrom && partial.validFrom) prev.validFrom = partial.validFrom
    if (partial.isLatest === false) prev.isLatest = false
    if (partial.derived) prev.derived = true
  }

  const fromPieces = (
    id: string,
    subject: string,
    predicate: string,
    object: string,
    containerTag: string,
    extra: Partial<RawFact>
  ) => {
    const tag = String(containerTag || '').trim()
    const sub = String(subject || '').trim()
    const obj = String(object || '').trim()
    const pred = String(predicate || '').trim()
    if (!tag || !sub || !obj) return
    const factId = id || `fx_${fnv(`${tag}|${sub}|${pred}|${obj}|${extra.isLatest === false ? '0' : '1'}`)}`
    upsert({
      id: factId,
      subject: sub,
      predicate: pred || 'related',
      object: obj,
      originalText: String(extra.originalText || ''),
      isLatest: extra.isLatest !== false,
      derived: !!extra.derived,
      containerTag: tag,
      recordedAt: String(extra.recordedAt || ''),
      updatedAt: String(extra.updatedAt || ''),
      validFrom: String(extra.validFrom || ''),
      horizon: String(extra.horizon || ''),
    })
  }

  const addFact = (fact: ApiFact, fallbackTag = '') => {
    fromPieces(
      String(fact.id || ''),
      String(fact.subject || ''),
      String(fact.predicate || ''),
      String(fact.object || ''),
      String(fact.containerTag || fallbackTag),
      fact
    )
  }

  for (const edge of sourceEdges) {
    if (String(edge.label || '') === 'mentions') continue
    const source = nodeById.get(String(edge.source || ''))
    const target = nodeById.get(String(edge.target || ''))
    fromPieces(
      String(edge.id || ''),
      String(edge.subject || source?.label || ''),
      String(edge.label || ''),
      String(edge.object || target?.label || ''),
      String(edge.containerTag || source?.containerTag || target?.containerTag || ''),
      edge as ApiEdge
    )
  }

  for (const node of sourceNodes) {
    for (const fact of node.facts || []) addFact(fact, node.containerTag || '')
  }

  const factList = [...facts.values()].sort((a, b) => a.id.localeCompare(b.id))
  const factTexts = new Set(factList.map((fact) => readableMemory(fact).full.toLowerCase()))

  const nodes: MemoryNode[] = factList.map((fact) => {
    const copy = readableMemory(fact)
    const tags = [humanizePredicate(fact.predicate)]
    if (fact.derived) tags.push('derived')
    if (fact.horizon === 'short') tags.push('expiring')
    return {
      id: fact.id,
      label: copy.short,
      text: copy.full,
      kind: 'memory',
      space: fact.containerTag,
      spaceKind: spaceKindOf(fact.containerTag),
      tagKey: fact.containerTag,
      tags,
      date: fact.recordedAt || fact.updatedAt || fact.validFrom || '',
      replaced: fact.isLatest === false,
      degree: 0,
      radius: radiusFor(0),
    }
  })

  const seenIds = new Set(nodes.map((node) => node.id))

  for (const node of sourceNodes) {
    const tag = String(node.containerTag || '').trim()
    if (!allowsTag(tag, opts)) continue
    const note = node.kind !== 'document' && node.type === 'note'
    if (note) {
      const copy = readableMemory({
        originalText: node.originalText,
        text: node.text,
        label: node.label,
      })
      if (factTexts.has(copy.full.toLowerCase())) continue
      if (seenIds.has(node.id)) continue
      seenIds.add(node.id)
      nodes.push({
        id: node.id,
        label: copy.short,
        text: copy.full,
        kind: 'memory',
        space: tag,
        spaceKind: spaceKindOf(tag),
        tagKey: tag,
        tags: ['note', node.source].filter((item): item is string => !!item),
        date: node.createdAt || '',
        replaced: false,
        degree: 0,
        radius: radiusFor(0),
      })
      continue
    }
    if (node.kind !== 'document') continue
    if (seenIds.has(node.id)) continue
    seenIds.add(node.id)
    const copy = readableMemory({
      originalText: node.originalText,
      text: node.text,
      label: node.label || 'Document',
    })
    nodes.push({
      id: node.id,
      label: copy.short,
      text: copy.full,
      kind: 'document',
      space: tag,
      spaceKind: spaceKindOf(tag),
      tagKey: tag,
      tags: ['document', node.source].filter((item): item is string => !!item),
      date: node.createdAt || '',
      replaced: false,
      degree: 0,
      radius: radiusFor(0),
    })
  }

  if (!nodes.length) return EMPTY_MEMORY_GRAPH

  const edges = linkNodes(factList, nodes)
  const degree = new Map<string, number>()
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) || 0) + 1)
    degree.set(edge.target, (degree.get(edge.target) || 0) + 1)
  }
  for (const node of nodes) {
    node.degree = degree.get(node.id) || 0
    node.radius = radiusFor(node.degree)
  }

  const spaces = [...new Set(nodes.map((node) => node.space))].sort()
  return { nodes, edges, spaces }
}

function linkNodes(facts: RawFact[], nodes: MemoryNode[]) {
  const edges: MemoryEdge[] = []
  const seen = new Set<string>()
  const versionPairs = new Set<string>()
  const degree = new Map<string, number>()
  const ids = new Set(nodes.map((node) => node.id))

  const pair = (a: string, b: string) => (a < b ? `${a}\0${b}` : `${b}\0${a}`)

  const add = (a: string, b: string, kind: MemoryEdge['kind']) => {
    if (!a || !b || a === b || !ids.has(a) || !ids.has(b)) return
    if (kind === 'link' && versionPairs.has(pair(a, b))) return
    const key = `${pair(a, b)}\0${kind}`
    if (seen.has(key)) return
    if (kind === 'link' && ((degree.get(a) || 0) >= LINK_CAP || (degree.get(b) || 0) >= LINK_CAP)) return
    seen.add(key)
    if (kind === 'version') versionPairs.add(pair(a, b))
    edges.push({ id: `${kind}_${a}_${b}`, source: a, target: b, kind })
    if (kind === 'link') {
      degree.set(a, (degree.get(a) || 0) + 1)
      degree.set(b, (degree.get(b) || 0) + 1)
    }
  }

  const groups = new Map<string, RawFact[]>()
  for (const fact of facts) {
    const key = chainKey(fact)
    const list = groups.get(key)
    if (list) list.push(fact)
    else groups.set(key, [fact])
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    group.sort((a, b) => stamp(a) - stamp(b) || Number(a.isLatest) - Number(b.isLatest) || a.id.localeCompare(b.id))
    for (let i = 0; i < group.length - 1; i += 1) {
      if (group[i].isLatest === false) add(group[i].id, group[i + 1].id, 'version')
    }
  }

  const buckets = new Map<string, string[]>()
  const pushBucket = (key: string, id: string) => {
    const list = buckets.get(key)
    if (list) list.push(id)
    else buckets.set(key, [id])
  }
  for (const fact of facts) {
    const sub = fact.subject.trim().toLowerCase()
    const obj = fact.object.trim().toLowerCase()
    if (sub && !isGenericSubject(sub)) pushBucket(`e:${fact.containerTag}:${sub}`, fact.id)
    if (obj && !isGenericSubject(obj)) pushBucket(`e:${fact.containerTag}:${obj}`, fact.id)
  }
  for (const idsInBucket of buckets.values()) {
    const uniq = [...new Set(idsInBucket)].sort()
    if (uniq.length < 2) continue
    if (uniq.length > 10) {
      for (let i = 0; i < uniq.length - 1; i += 1) add(uniq[i], uniq[i + 1], 'link')
    } else {
      for (let i = 1; i < uniq.length; i += 1) add(uniq[0], uniq[i], 'link')
    }
  }

  const wordBuckets = new Map<string, string[]>()
  for (const fact of facts) {
    const words = new Set<string>(tokens(fact.object))
    if (!isGenericSubject(fact.subject)) {
      for (const word of tokens(fact.subject)) words.add(word)
    }
    for (const word of words) {
      if (word.length < 5 || LINK_WORDS.has(word)) continue
      const key = `${fact.containerTag}:${word}`
      const list = wordBuckets.get(key)
      if (list) list.push(fact.id)
      else wordBuckets.set(key, [fact.id])
    }
  }
  for (const idsInBucket of wordBuckets.values()) {
    const uniq = [...new Set(idsInBucket)].sort()
    if (uniq.length < 2) continue
    if (uniq.length > 8) {
      for (let i = 0; i < uniq.length - 1; i += 1) add(uniq[i], uniq[i + 1], 'link')
    } else {
      for (let i = 1; i < uniq.length; i += 1) add(uniq[0], uniq[i], 'link')
    }
  }

  const byToken = new Map<string, string[]>()
  for (const fact of facts) {
    const words = new Set<string>(tokens(fact.object))
    if (!isGenericSubject(fact.subject)) {
      for (const word of tokens(fact.subject)) words.add(word)
    }
    for (const word of words) {
      const key = `${fact.containerTag}:${word}`
      const list = byToken.get(key)
      if (list) list.push(fact.id)
      else byToken.set(key, [fact.id])
    }
  }

  const factIds = new Set(facts.map((fact) => fact.id))
  for (const node of nodes) {
    if (factIds.has(node.id)) continue
    const words = tokens(`${node.text} ${node.label}`).slice(0, 48)
    const used = new Set<string>()
    let added = 0
    for (const word of words) {
      const hits = byToken.get(`${node.space}:${word}`) || []
      for (const id of hits) {
        if (used.has(id)) continue
        used.add(id)
        add(node.id, id, 'link')
        added += 1
        if (added >= 5) break
      }
      if (added >= 5) break
    }
  }

  const genericBySpace = new Map<string, RawFact[]>()
  for (const fact of facts) {
    if (!isGenericSubject(fact.subject)) continue
    const list = genericBySpace.get(fact.containerTag)
    if (list) list.push(fact)
    else genericBySpace.set(fact.containerTag, [fact])
  }
  for (const list of genericBySpace.values()) {
    list.sort((a, b) => stamp(a) - stamp(b) || a.id.localeCompare(b.id))
    for (let i = 0; i < list.length - 1; i += 1) add(list[i].id, list[i + 1].id, 'link')
  }

  return edges
}
