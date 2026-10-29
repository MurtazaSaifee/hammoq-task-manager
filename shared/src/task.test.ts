import { describe, expect, it } from 'vitest'
import { taskDraftSchema, taskPatchSchema, taskSchema, taskToDraft, type Task } from './task'

const accepts = (input: unknown) => taskDraftSchema.safeParse(input).success
const rejects = (input: unknown) => !accepts(input)

describe('taskDraftSchema defaults', () => {
  it('fills every optional property with its default when only a title is given', () => {
    expect(taskDraftSchema.parse({ title: 'Buy milk' })).toEqual({
      title: 'Buy milk',
      description: '',
      status: 'todo',
      priority: 'medium',
      dueDate: null,
      tags: [],
      subtasks: [],
      recurrence: null,
    })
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
    expect(rejects({ title })).toBe(true)
  })

  it('accepts a title of exactly 200 characters and rejects 201', () => {
    expect(accepts({ title: 'a'.repeat(200) })).toBe(true)
    expect(rejects({ title: 'a'.repeat(201) })).toBe(true)
  })

  it('rejects an unknown status', () => {
    expect(rejects({ title: 'x', status: 'archived' })).toBe(true)
  })
})

describe('draft field rules (ADR-0003)', () => {
  it('accepts notes of 2000 characters and rejects 2001', () => {
    expect(accepts({ title: 'x', description: 'n'.repeat(2000) })).toBe(true)
    expect(rejects({ title: 'x', description: 'n'.repeat(2001) })).toBe(true)
  })

  it.each(['low', 'medium', 'high'])('accepts priority %s', (priority) => {
    expect(accepts({ title: 'x', priority })).toBe(true)
  })

  it.each(['urgent', 'HIGH', ''])('rejects priority %j', (priority) => {
    expect(rejects({ title: 'x', priority })).toBe(true)
  })

  it.each([
    '2026-11-02',
    '2028-02-29', // leap year
    '2026-01-01',
    '2026-12-31',
  ])('accepts the date-only due date %s', (dueDate) => {
    expect(accepts({ title: 'x', dueDate })).toBe(true)
  })

  it.each([
    '2026-02-29', // not a leap year
    '2026-13-01',
    '2026-00-10',
    '2026-11-31',
    '2026-11-2',
    '26-11-02',
    '2026-11-02T00:00:00Z',
    '02/11/2026',
    '',
  ])('rejects the due date %j', (dueDate) => {
    expect(rejects({ title: 'x', dueDate })).toBe(true)
  })

  it('accepts a null due date', () => {
    expect(accepts({ title: 'x', dueDate: null })).toBe(true)
  })

  it('normalises tags to lower case, trimmed, without a leading hash, and drops duplicates', () => {
    expect(taskDraftSchema.parse({ title: 'x', tags: ['Work', ' work ', '#Home', 'home'] }).tags).toEqual([
      'work',
      'home',
    ])
  })

  it('accepts ten tags and rejects eleven', () => {
    const ten = Array.from({ length: 10 }, (_, i) => `tag${i}`)
    expect(accepts({ title: 'x', tags: ten })).toBe(true)
    expect(rejects({ title: 'x', tags: [...ten, 'extra'] })).toBe(true)
  })

  it('accepts a tag of 30 characters and rejects 31', () => {
    expect(accepts({ title: 'x', tags: ['t'.repeat(30)] })).toBe(true)
    expect(rejects({ title: 'x', tags: ['t'.repeat(31)] })).toBe(true)
  })

  it.each(['', '   ', '#'])('rejects the empty tag %j', (tag) => {
    expect(rejects({ title: 'x', tags: [tag] })).toBe(true)
  })

  it('accepts a checklist of 50 items and rejects 51', () => {
    const item = (i: number) => ({ id: `s${i}`, title: `step ${i}`, done: false })
    const fifty = Array.from({ length: 50 }, (_, i) => item(i))
    expect(accepts({ title: 'x', subtasks: fifty })).toBe(true)
    expect(rejects({ title: 'x', subtasks: [...fifty, item(50)] })).toBe(true)
  })

  it('rejects a checklist item with a blank title or an unknown key', () => {
    expect(rejects({ title: 'x', subtasks: [{ id: 'a', title: '  ', done: false }] })).toBe(true)
    expect(rejects({ title: 'x', subtasks: [{ id: 'a', title: 'ok', done: false, extra: 1 }] })).toBe(true)
    expect(rejects({ title: 'x', subtasks: [{ id: 'a', title: 'ok' }] })).toBe(true)
  })
})

describe('recurrence (schema only; behaviour is ticket 04)', () => {
  it('accepts a recurrence when the task has a due date', () => {
    expect(
      accepts({ title: 'x', dueDate: '2026-11-02', recurrence: { frequency: 'weekly', interval: 2 } }),
    ).toBe(true)
  })

  it('rejects a recurrence without a due date, because the next date would be undefined', () => {
    expect(rejects({ title: 'x', recurrence: { frequency: 'daily', interval: 1 } })).toBe(true)
    expect(
      rejects({ title: 'x', dueDate: null, recurrence: { frequency: 'daily', interval: 1 } }),
    ).toBe(true)
  })

  it.each(['yearly', 'hourly', ''])('rejects frequency %j', (frequency) => {
    expect(rejects({ title: 'x', dueDate: '2026-11-02', recurrence: { frequency, interval: 1 } })).toBe(true)
  })

  it.each([0, -1, 1.5, 366])('rejects interval %s', (interval) => {
    expect(
      rejects({ title: 'x', dueDate: '2026-11-02', recurrence: { frequency: 'daily', interval } }),
    ).toBe(true)
  })

  it('defaults to null', () => {
    expect(taskDraftSchema.parse({ title: 'x' }).recurrence).toBeNull()
  })
})

describe('draft is strict: server-owned fields are rejected', () => {
  it.each(['ownerId', 'rank', 'version', 'id', 'createdAt', 'updatedAt', 'archivedAt', 'deletedAt'])(
    'rejects %s',
    (field) => {
      expect(rejects({ title: 'x', [field]: 'nope' })).toBe(true)
    },
  )
})

describe('taskPatchSchema', () => {
  it('requires the version the client read', () => {
    expect(taskPatchSchema.safeParse({ title: 'x' }).success).toBe(false)
  })

  it('accepts a partial draft together with the version', () => {
    expect(taskPatchSchema.parse({ version: 3, priority: 'high' })).toEqual({ version: 3, priority: 'high' })
  })

  it.each([-1, 1.5, '3'])('rejects the version %j', (version) => {
    expect(taskPatchSchema.safeParse({ version, title: 'x' }).success).toBe(false)
  })

  it.each(['ownerId', 'rank', 'id', 'createdAt'])('rejects the server-owned field %s', (field) => {
    expect(taskPatchSchema.safeParse({ version: 0, [field]: 'nope' }).success).toBe(false)
  })

  it('applies the same field rules as a draft', () => {
    expect(taskPatchSchema.safeParse({ version: 0, title: '   ' }).success).toBe(false)
    expect(taskPatchSchema.safeParse({ version: 0, dueDate: '2026-02-30' }).success).toBe(false)
    expect(taskPatchSchema.safeParse({ version: 0, tags: ['a'.repeat(31)] }).success).toBe(false)
  })

  it('accepts a null due date, which clears it', () => {
    expect(taskPatchSchema.parse({ version: 0, dueDate: null })).toEqual({ version: 0, dueDate: null })
  })
})

describe('taskToDraft', () => {
  it('keeps only the draft fields of a task', () => {
    const task: Task = {
      id: 'abc',
      title: 'Ship it',
      description: 'notes',
      status: 'in_progress',
      priority: 'high',
      dueDate: '2026-11-02',
      tags: ['work'],
      subtasks: [{ id: 's1', title: 'Test', done: true }],
      recurrence: null,
      rank: 'a0',
      version: 4,
      archivedAt: null,
      deletedAt: null,
      createdAt: '2026-10-29T10:00:00.000Z',
      updatedAt: '2026-10-29T10:00:00.000Z',
    }
    expect(taskToDraft(task)).toEqual({
      title: 'Ship it',
      description: 'notes',
      status: 'in_progress',
      priority: 'high',
      dueDate: '2026-11-02',
      tags: ['work'],
      subtasks: [{ id: 's1', title: 'Test', done: true }],
      recurrence: null,
    })
  })
})

describe('taskSchema (API response)', () => {
  it('parses a full task and keeps null archive and trash markers', () => {
    const parsed = taskSchema.parse({
      id: 'abc',
      title: 'Ship it',
      description: '',
      status: 'todo',
      priority: 'medium',
      dueDate: null,
      tags: [],
      subtasks: [],
      recurrence: null,
      rank: 'a0',
      version: 0,
      archivedAt: null,
      deletedAt: null,
      createdAt: '2026-10-29T10:00:00.000Z',
      updatedAt: '2026-10-29T10:00:00.000Z',
    })
    expect(parsed.archivedAt).toBeNull()
    expect(parsed.deletedAt).toBeNull()
  })
})
