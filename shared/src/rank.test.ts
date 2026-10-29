import { describe, expect, it } from 'vitest'
import { rankAtTop } from './rank'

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
