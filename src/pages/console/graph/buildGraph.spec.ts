import { describe, expect, it } from 'vitest'
import { allowsTag, buildMemoryGraph } from './buildGraph'
import type { ApiGraph } from './types'

const teaThenCoffee: ApiGraph = {
  nodes: [
    {
      id: 'ent_user',
      label: 'User',
      kind: 'memory',
      containerTag: 'u_me',
      facts: [
        {
          id: 'old',
          subject: 'User',
          predicate: 'prefers',
          object: 'tea',
          originalText: 'User: drank tea',
          isLatest: false,
          containerTag: 'u_me',
          recordedAt: '2024-01-01T00:00:00.000Z',
        },
        {
          id: 'mid',
          subject: 'User',
          predicate: 'prefers',
          object: 'oolong',
          isLatest: false,
          containerTag: 'u_me',
          recordedAt: '2024-06-01T00:00:00.000Z',
        },
        {
          id: 'new',
          subject: 'User',
          predicate: 'prefers',
          object: 'coffee',
          originalText: 'User: drinks coffee now',
          isLatest: true,
          containerTag: 'u_me',
          recordedAt: '2025-06-01T00:00:00.000Z',
        },
        {
          id: 'city',
          subject: 'User',
          predicate: 'lives_in',
          object: 'Lisbon',
          isLatest: true,
          containerTag: 'u_me',
          recordedAt: '2025-01-01T00:00:00.000Z',
        },
      ],
    },
  ],
  edges: [],
}

describe('buildMemoryGraph', () => {
  it('uses readable memory text instead of a User prefix', () => {
    const model = buildMemoryGraph(teaThenCoffee, { space: 'all', memoryScope: 'all' })
    const labels = model.nodes.map((node) => node.label)
    expect(labels.some((label) => /^user\b/i.test(label) || label.startsWith('User:'))).toBe(false)
    expect(model.nodes.find((node) => node.id === 'old')?.text).toBe('drank tea')
    expect(model.nodes.find((node) => node.id === 'new')?.text).toBe('drinks coffee now')
    expect(model.nodes.find((node) => node.id === 'city')?.label).toBe('lives in Lisbon')
    expect(model.nodes.find((node) => node.id === 'ent_user')).toBeUndefined()
  })

  it('links a replaced fact to the fact that replaced it', () => {
    const model = buildMemoryGraph(teaThenCoffee, { space: 'all', memoryScope: 'all' })
    const versions = model.edges.filter((edge) => edge.kind === 'version')
    expect(versions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'old', target: 'mid' }),
        expect.objectContaining({ source: 'mid', target: 'new' }),
      ])
    )
    expect(model.nodes.find((node) => node.id === 'old')?.replaced).toBe(true)
    expect(model.nodes.find((node) => node.id === 'mid')?.replaced).toBe(true)
    expect(model.nodes.find((node) => node.id === 'new')?.replaced).toBe(false)
    expect(versions.some((edge) => edge.source === 'city' || edge.target === 'city')).toBe(false)
  })

  it('does not chain the same words across spaces or relations', () => {
    const model = buildMemoryGraph(
      {
        nodes: [],
        edges: [
          {
            id: 'a',
            label: 'prefers',
            subject: 'User',
            object: 'tea',
            isLatest: false,
            containerTag: 'u_me',
            recordedAt: '2024-01-01T00:00:00.000Z',
          },
          {
            id: 'b',
            label: 'prefers',
            subject: 'User',
            object: 'coffee',
            isLatest: true,
            containerTag: 'org_acme',
            recordedAt: '2025-01-01T00:00:00.000Z',
          },
          {
            id: 'c',
            label: 'owns',
            subject: 'User',
            object: 'tea',
            isLatest: true,
            containerTag: 'u_me',
            recordedAt: '2025-02-01T00:00:00.000Z',
          },
        ],
      },
      { space: 'all', memoryScope: 'all' }
    )
    expect(model.edges.filter((edge) => edge.kind === 'version')).toHaveLength(0)
  })

  it('keeps personal memories out of organization and team views', () => {
    const api: ApiGraph = {
      nodes: [
        {
          id: 'p',
          label: 'Note',
          kind: 'document',
          containerTag: 'u_me',
          text: 'private sunday plan',
          createdAt: '2025-03-02T00:00:00.000Z',
        },
        {
          id: 'o',
          label: 'Launch',
          kind: 'memory',
          containerTag: 'org_acme',
          facts: [
            {
              id: 'of',
              subject: 'Team',
              predicate: 'plans',
              object: 'launch',
              containerTag: 'org_acme',
              isLatest: true,
              recordedAt: '2025-04-01T00:00:00.000Z',
            },
          ],
        },
        {
          id: 't',
          label: 'Standup',
          kind: 'memory',
          containerTag: 'tm_red',
          facts: [
            {
              id: 'tf',
              subject: 'Ada',
              predicate: 'owns',
              object: 'standup',
              containerTag: 'tm_red',
              isLatest: true,
            },
          ],
        },
      ],
      edges: [
        {
          id: 'pf',
          label: 'prefers',
          subject: 'User',
          object: 'quiet',
          containerTag: 'u_me',
          isLatest: true,
        },
      ],
    }

    const org = buildMemoryGraph(api, { space: 'org_acme', memoryScope: 'all' })
    expect(org.nodes.map((node) => node.id)).toEqual(['of'])
    expect(org.nodes.some((node) => node.space.startsWith('u_'))).toBe(false)

    const team = buildMemoryGraph(api, { space: 'tm_red', memoryScope: 'all' })
    expect(team.nodes.every((node) => node.space === 'tm_red')).toBe(true)
    expect(team.nodes.some((node) => node.space.startsWith('u_'))).toBe(false)

    const scopeTeam = buildMemoryGraph(api, { space: 'all', memoryScope: 'team' })
    expect(scopeTeam.nodes.every((node) => node.space.startsWith('tm_') || node.space.startsWith('org_'))).toBe(true)

    const personal = buildMemoryGraph(api, { space: 'all', memoryScope: 'private' })
    expect(personal.nodes.every((node) => node.space.startsWith('u_'))).toBe(true)
    expect(personal.nodes.map((node) => node.id).sort()).toEqual(['p', 'pf'])
  })

  it('keeps a note and ignores mention edges as memories', () => {
    const model = buildMemoryGraph(
      {
        nodes: [
          {
            id: 'note1',
            type: 'note',
            kind: 'memory',
            label: 'User: pack the blue notebook',
            originalText: 'User: pack the blue notebook',
            containerTag: 'u_me',
            createdAt: '2025-05-01T00:00:00.000Z',
          },
        ],
        edges: [
          {
            id: 'docent_x',
            label: 'mentions',
            source: 'note1',
            target: 'ent',
            subject: 'note',
            object: 'notebook',
            containerTag: 'u_me',
            isLatest: true,
          },
        ],
      },
      { space: 'all', memoryScope: 'private' }
    )
    expect(model.nodes.map((node) => node.id)).toEqual(['note1'])
    expect(model.nodes[0].label).toBe('pack the blue notebook')
    expect(model.edges).toHaveLength(0)
  })

  it('shares a link when two memories name the same thing', () => {
    const model = buildMemoryGraph(
      {
        nodes: [],
        edges: [
          {
            id: 'l1',
            label: 'lives_in',
            subject: 'Nori',
            object: 'Lisbon',
            containerTag: 'u_me',
            isLatest: true,
          },
          {
            id: 'l2',
            label: 'from',
            subject: 'Mina',
            object: 'Lisbon',
            containerTag: 'u_me',
            isLatest: true,
          },
        ],
      },
      { space: 'all', memoryScope: 'all' }
    )
    expect(model.edges.some((edge) => edge.kind === 'link')).toBe(true)
    expect(model.nodes.every((node) => node.degree > 0)).toBe(true)
  })
})

describe('allowsTag', () => {
  it('rejects an empty tag and personal tags inside a team scope', () => {
    expect(allowsTag('', { memoryScope: 'all' })).toBe(false)
    expect(allowsTag('u_me', { memoryScope: 'team' })).toBe(false)
    expect(allowsTag('org_acme', { memoryScope: 'team' })).toBe(true)
    expect(allowsTag('tm_red', { memoryScope: 'team' })).toBe(true)
    expect(allowsTag('tm_red', { memoryScope: 'private' })).toBe(false)
  })
})
