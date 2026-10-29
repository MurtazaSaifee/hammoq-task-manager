import { describe, expect, it } from 'vitest'
import { taskDraftSchema } from './task'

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
