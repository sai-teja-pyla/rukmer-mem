import { describe, expect, it } from 'vitest'
import {
  LOD_FAR,
  LOD_LABEL_HOVER_MIN,
  LOD_MID,
  detailLevel,
  nodeAlpha,
  shouldDrawLabel,
  shouldDrawNodeDetail,
  shouldGlow,
} from './lod'

describe('level of detail', () => {
  it('steps from far to near at the zoom thresholds', () => {
    expect(detailLevel(0)).toBe('far')
    expect(detailLevel(LOD_FAR - 0.01)).toBe('far')
    expect(detailLevel(LOD_FAR)).toBe('mid')
    expect(detailLevel(LOD_MID - 0.01)).toBe('mid')
    expect(detailLevel(LOD_MID)).toBe('near')
    expect(detailLevel(2)).toBe('near')
  })

  it('shows labels only as the camera moves in, unless a node is focused or matched', () => {
    expect(
      shouldDrawLabel({ zoom: 2, degree: 0, focused: true, matched: false, labelsEnabled: false })
    ).toBe(false)
    expect(
      shouldDrawLabel({ zoom: LOD_LABEL_HOVER_MIN - 0.01, degree: 9, focused: true, matched: false, labelsEnabled: true })
    ).toBe(false)
    expect(
      shouldDrawLabel({ zoom: 0.3, degree: 0, focused: true, matched: false, labelsEnabled: true })
    ).toBe(true)
    expect(
      shouldDrawLabel({ zoom: 0.3, degree: 12, focused: false, matched: false, labelsEnabled: true })
    ).toBe(false)
    expect(
      shouldDrawLabel({ zoom: 0.6, degree: 3, focused: false, matched: false, labelsEnabled: true })
    ).toBe(false)
    expect(
      shouldDrawLabel({ zoom: 0.6, degree: 4, focused: false, matched: false, labelsEnabled: true })
    ).toBe(true)
    expect(
      shouldDrawLabel({ zoom: 1.2, degree: 0, focused: false, matched: false, labelsEnabled: true })
    ).toBe(true)
    expect(
      shouldDrawLabel({ zoom: 0.5, degree: 0, focused: false, matched: true, labelsEnabled: true })
    ).toBe(true)
  })

  it('skips glow and arrowhead detail when zoomed out', () => {
    expect(shouldDrawNodeDetail(LOD_FAR - 0.01)).toBe(false)
    expect(shouldDrawNodeDetail(LOD_FAR)).toBe(true)
    expect(shouldGlow(0.2, 1, false, 2000)).toBe(false)
    expect(shouldGlow(0.2, 1, true, 2000)).toBe(true)
    expect(shouldGlow(0.6, 1, false, 2000)).toBe(false)
    expect(shouldGlow(1.1, 1, false, 2000)).toBe(true)
    expect(shouldGlow(0.6, 1, false, 20)).toBe(true)
  })

  it('dims everything outside the hover focus and fades replaced memories', () => {
    expect(nodeAlpha({ replaced: true, inFocus: false, hasFocus: false, searching: false, matched: false })).toBe(0.28)
    expect(nodeAlpha({ replaced: false, inFocus: true, hasFocus: true, searching: false, matched: false })).toBe(1)
    expect(nodeAlpha({ replaced: false, inFocus: false, hasFocus: true, searching: false, matched: false })).toBe(0.1)
    expect(nodeAlpha({ replaced: false, inFocus: false, hasFocus: false, searching: true, matched: false })).toBe(0.16)
    expect(nodeAlpha({ replaced: false, inFocus: false, hasFocus: false, searching: true, matched: true })).toBe(1)
  })
})