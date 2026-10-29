import { describe, expect, it } from 'vitest'
import { rankAtTop, rankBetween, rankSequence } from './rank'

describe('rankAtTop', () => {
  it('produces a rank for an empty column', () => {
    expect(typeof rankAtTop(null)).toBe('string')
    expect(rankAtTop(null).length).toBeGreaterThan(0)
  })

  it('sorts strictly before the current top by plain string comparison', () => {
    const top = rankAtTop(null)
    const newer = rankAtTop(top)
    expect(newer < top).toBe(true)
  })

  it('keeps the most recently added task first when prepending repeatedly', () => {
    let top: string | null = null
    const inInsertionOrder: string[] = []
    for (let i = 0; i < 25; i++) {
      top = rankAtTop(top)
      inInsertionOrder.push(top)
    }
    // Each new top is smaller than all earlier ones, so a plain sort gives newest-first.
    const sorted = [...inInsertionOrder].sort()
    expect(sorted).toEqual([...inInsertionOrder].reverse())
  })
})

describe('rankBetween', () => {
  it('returns a rank strictly between two neighbours', () => {
    const high = rankAtTop(null)
    const low = rankAtTop(high)
    const middle = rankBetween(low, high)
    expect(middle > low && middle < high).toBe(true)
  })

  it.each([
    ['an empty column (both ends open)', null, null],
    ['the top of a column (no prev)', null, 'a1'],
    ['the bottom of a column (no next)', 'a1', null],
  ])('handles %s', (_label, prev, next) => {
    const rank = rankBetween(prev, next)
    expect(typeof rank).toBe('string')
    if (prev !== null) expect(rank > prev).toBe(true)
    if (next !== null) expect(rank < next).toBe(true)
  })

  it('stays strictly between neighbours when inserting repeatedly', () => {
    let prev = 'a0'
    const next = 'a1'
    for (let i = 0; i < 20; i++) {
      const rank = rankBetween(prev, next)
      expect(rank > prev && rank < next).toBe(true)
      prev = rank
    }
  })

  it('never throws for a tie: the result sorts just after the shared rank', () => {
    const tied = 'a1'
    expect(rankBetween(tied, tied) > tied).toBe(true)
  })
})

describe('rankSequence', () => {
  it('returns no ranks for an empty sequence', () => {
    expect(rankSequence(0)).toEqual([])
  })

  it.each([1, 2, 5, 60])('returns %i distinct ranks in ascending order', (count) => {
    const ranks = rankSequence(count)
    expect(ranks).toHaveLength(count)
    expect(new Set(ranks).size).toBe(count)
    expect([...ranks].sort()).toEqual(ranks)
  })
})
