import { describe, expect, it } from 'vitest'
import { compareBoardOrder, taskDraftSchema, taskMoveSchema } from './task'

describe('taskDraftSchema', () => {
  it('defaults the status to To do when none is given', () => {
    const result = taskDraftSchema.parse({ title: 'Buy milk' })
    expect(result).toEqual({ title: 'Buy milk', status: 'todo' })
  })

  it.each([
    ['todo', 'todo'],
    ['in_progress', 'in_progress'],
    ['done', 'done'],
  ] as const)('accepts status %s', (status, expected) => {
    expect(taskDraftSchema.parse({ title: 'Write report', status }).status).toBe(expected)
  })

  it.each([
    ['  Buy milk  ', 'Buy milk'],
    ['Buy milk', 'Buy milk'],
  ])('trims the title %j to %j', (raw, expected) => {
    expect(taskDraftSchema.parse({ title: raw }).title).toBe(expected)
  })

  it.each(['', '   ', '\n\t'])('rejects a blank title %j', (title) => {
    expect(taskDraftSchema.safeParse({ title }).success).toBe(false)
  })

  it('accepts a title of exactly 200 characters', () => {
    expect(taskDraftSchema.safeParse({ title: 'a'.repeat(200) }).success).toBe(true)
  })

  it('rejects a title of 201 characters', () => {
    const result = taskDraftSchema.safeParse({ title: 'a'.repeat(201) })
    expect(result.success).toBe(false)
  })

  it('rejects an unknown status', () => {
    expect(taskDraftSchema.safeParse({ title: 'x', status: 'archived' }).success).toBe(false)
  })

  it.each(['ownerId', 'rank', 'version', 'id', 'createdAt'])(
    'rejects the server-owned field %s',
    (field) => {
      expect(taskDraftSchema.safeParse({ title: 'x', [field]: 'nope' }).success).toBe(false)
    },
  )
})

describe('taskMoveSchema', () => {
  const valid = { version: 0, status: 'in_progress', prevId: 'p1', nextId: null }

  it('accepts a move with both neighbours', () => {
    expect(taskMoveSchema.parse({ ...valid, nextId: 'n1' })).toEqual({
      version: 0,
      status: 'in_progress',
      prevId: 'p1',
      nextId: 'n1',
    })
  })

  it.each([
    ['top of a column', { prevId: null, nextId: 'n1' }],
    ['bottom of a column', { prevId: 'p1', nextId: null }],
    ['an empty column', { prevId: null, nextId: null }],
  ])('accepts a move to the %s', (_label, neighbours) => {
    expect(taskMoveSchema.safeParse({ ...valid, ...neighbours }).success).toBe(true)
  })

  it.each([
    ['a missing version', { version: undefined }],
    ['a negative version', { version: -1 }],
    ['a fractional version', { version: 1.5 }],
    ['an unknown status', { status: 'archived' }],
    ['a missing prevId', { prevId: undefined }],
    ['an empty neighbour id', { prevId: '' }],
    ['a rank supplied by the client', { rank: 'a0' }],
    ['an ownerId supplied by the client', { ownerId: 'someone-else' }],
  ])('rejects %s', (_label, override) => {
    expect(taskMoveSchema.safeParse({ ...valid, ...override }).success).toBe(false)
  })
})

describe('compareBoardOrder', () => {
  const at = (status: 'todo' | 'in_progress' | 'done', rank: string, id = 'x') => ({ status, rank, id })

  it.each([
    ['a To do task before an In progress task, whatever the ranks', at('todo', 'z'), at('in_progress', 'a'), -1],
    ['an In progress task before a Done task', at('in_progress', 'z'), at('done', 'a'), -1],
    ['a lower rank before a higher rank in one column', at('todo', 'a1'), at('todo', 'a2'), -1],
    ['a higher rank after a lower rank in one column', at('todo', 'a2'), at('todo', 'a1'), 1],
    ['equal ranks fall back to the id', at('todo', 'a1', 'a'), at('todo', 'a1', 'b'), -1],
    ['a task equals itself', at('done', 'a1', 'a'), at('done', 'a1', 'a'), 0],
  ])('orders %s', (_label, a, b, expected) => {
    expect(Math.sign(compareBoardOrder(a, b))).toBe(expected)
  })
})
