import { describe, expect, it } from 'vitest'
import { normalizeTag } from './tag'

describe('normalizeTag', () => {
  it.each([
    ['Work', 'work'],
    ['  Home  ', 'home'],
    ['#Errands', 'errands'],
    ['##double', 'double'],
    ['  #Deep Work ', 'deep work'],
    ['Deep   Work', 'deep work'],
    ['already-lower', 'already-lower'],
    ['Café', 'café'],
  ])('normalises %j to %j', (raw, expected) => {
    expect(normalizeTag(raw)).toBe(expected)
  })

  it.each(['', '   ', '#', ' # '])('returns an empty string for %j, which the draft schema rejects', (raw) => {
    expect(normalizeTag(raw)).toBe('')
  })

  it('does not truncate, so the draft schema can reject a tag that is too long', () => {
    const long = 'x'.repeat(31)
    expect(normalizeTag(long)).toBe(long)
  })
})
