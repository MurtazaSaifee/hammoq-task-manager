import { describe, expect, it } from 'vitest'
import type { Priority, Status, Task } from './task'
import { EMPTY_FILTERS, hasActiveFilters, matchesFilters, type TaskFilters } from './filters'

// 2026-10-29 is a Thursday. The Sunday that ends its ISO week (Monday start) is 2026-11-01.
const TODAY = '2026-10-29'

type Searchable = Pick<Task, 'title' | 'description' | 'priority' | 'tags' | 'dueDate' | 'status'>

const task = (overrides: Partial<Searchable> = {}): Searchable => ({
  title: 'Plan the week',
  description: '',
  priority: 'medium',
  tags: [],
  dueDate: null,
  status: 'todo',
  ...overrides,
})

const filters = (overrides: Partial<TaskFilters> = {}): TaskFilters => ({ ...EMPTY_FILTERS, ...overrides })

describe('matchesFilters: search', () => {
  it.each([
    ['Buy milk', '', 'milk', true],
    ['Buy milk', '', 'MILK', true],
    ['Buy milk', '', '  milk  ', true],
    ['Buy bread', 'Whole MILK from the shop', 'milk', true],
    ['Buy bread', 'soda', 'milk', false],
    ['Buy bread', '', '', true],
    ['Buy bread', '', '   ', true],
  ])('title %j, notes %j, query %j matches: %s', (title, description, query, expected) => {
    expect(matchesFilters(task({ title, description }), filters({ query }), TODAY)).toBe(expected)
  })
})

describe('matchesFilters: priority', () => {
  it.each<[Priority, Priority[], boolean]>([
    ['high', ['high'], true],
    ['low', ['high'], false],
    ['medium', ['low', 'medium'], true],
    ['high', ['low', 'medium'], false],
    ['low', [], true],
  ])('a %s task with priorities %j matches: %s', (priority, priorities, expected) => {
    expect(matchesFilters(task({ priority }), filters({ priorities }), TODAY)).toBe(expected)
  })
})

describe('matchesFilters: tags', () => {
  it.each<[string[], string[], boolean]>([
    [['work', 'home'], ['work'], true],
    [['home'], ['work'], false],
    [['home'], ['work', 'home'], true],
    [[], ['work'], false],
    [[], [], true],
  ])('a task tagged %j with tag filter %j matches: %s', (tags, selected, expected) => {
    expect(matchesFilters(task({ tags }), filters({ tags: selected }), TODAY)).toBe(expected)
  })
})

describe('matchesFilters: overdue ignores finished tasks', () => {
  it.each<[Status, string | null, boolean]>([
    // A done task is finished, so it is never overdue, however late it was due.
    ['done', '2026-10-28', false],
    ['done', '2026-01-01', false],
    ['in_progress', '2026-10-28', true],
    ['todo', '2026-10-28', true],
    ['done', null, false],
  ])('a %s task due %s matches the overdue filter: %s', (status, dueDate, expected) => {
    expect(matchesFilters(task({ status, dueDate }), filters({ due: 'overdue' }), TODAY)).toBe(expected)
  })

  it('still matches done tasks under Today and This week', () => {
    expect(matchesFilters(task({ status: 'done', dueDate: TODAY }), filters({ due: 'today' }), TODAY)).toBe(true)
    expect(matchesFilters(task({ status: 'done', dueDate: '2026-11-01' }), filters({ due: 'this_week' }), TODAY)).toBe(true)
  })
})

describe('matchesFilters: due buckets', () => {
  it.each<[string | null, 'overdue' | 'today' | 'this_week' | 'no_date', boolean]>([
    ['2026-10-28', 'overdue', true],
    ['2026-10-29', 'overdue', false],
    ['2026-10-30', 'overdue', false],
    ['2026-10-29', 'today', true],
    ['2026-10-28', 'today', false],
    ['2026-10-30', 'today', false],
    // "This week" runs from today to Sunday inclusive. Sunday 2026-11-01 is the edge.
    ['2026-10-29', 'this_week', true],
    ['2026-10-30', 'this_week', true],
    ['2026-11-01', 'this_week', true],
    ['2026-11-02', 'this_week', false],
    ['2026-10-28', 'this_week', false],
    [null, 'no_date', true],
    ['2026-10-29', 'no_date', false],
    [null, 'today', false],
    [null, 'overdue', false],
    [null, 'this_week', false],
  ])('a task due %s against the %s filter matches: %s', (dueDate, due, expected) => {
    expect(matchesFilters(task({ dueDate }), filters({ due }), TODAY)).toBe(expected)
  })

  it.each<[string, string, boolean]>([
    // Today is Sunday: this week is just today.
    ['2026-11-01', '2026-11-01', true],
    ['2026-11-02', '2026-11-01', false],
    // Today is Monday: this week still ends on the Sunday after.
    ['2026-11-01', '2026-10-26', true],
    ['2026-11-02', '2026-10-26', false],
  ])('a task due %s is in this week when today is %s: %s', (dueDate, today, expected) => {
    expect(matchesFilters(task({ dueDate }), filters({ due: 'this_week' }), today)).toBe(expected)
  })
})

describe('matchesFilters: combinations', () => {
  const groceries = task({
    title: 'Buy milk',
    description: 'semi-skimmed',
    priority: 'high',
    tags: ['home'],
    dueDate: '2026-10-30',
  })

  it.each<[string, TaskFilters, boolean]>([
    ['search and priority both match', filters({ query: 'milk', priorities: ['high'] }), true],
    ['search matches but priority does not', filters({ query: 'milk', priorities: ['low'] }), false],
    ['priority and tag both match', filters({ priorities: ['high', 'low'], tags: ['home'] }), true],
    ['tag does not match', filters({ tags: ['work'] }), false],
    ['due bucket matches with a tag', filters({ due: 'this_week', tags: ['home'] }), true],
    ['due bucket does not match', filters({ due: 'overdue', tags: ['home'] }), false],
    ['every group matches', filters({ query: 'skim', priorities: ['high'], tags: ['home'], due: 'this_week' }), true],
    ['one group out of four misses', filters({ query: 'skim', priorities: ['high'], tags: ['home'], due: 'no_date' }), false],
  ])('%s: %s', (_name, activeFilters, expected) => {
    expect(matchesFilters(groceries, activeFilters, TODAY)).toBe(expected)
  })

  it('matches every task when no filter is set', () => {
    expect(matchesFilters(groceries, EMPTY_FILTERS, TODAY)).toBe(true)
    expect(matchesFilters(task({ dueDate: null }), EMPTY_FILTERS, TODAY)).toBe(true)
  })
})

describe('hasActiveFilters', () => {
  it.each<[string, TaskFilters, boolean]>([
    ['no filters', EMPTY_FILTERS, false],
    ['a blank search', filters({ query: '   ' }), false],
    ['a search', filters({ query: 'milk' }), true],
    ['a priority', filters({ priorities: ['low'] }), true],
    ['a tag', filters({ tags: ['home'] }), true],
    ['a due bucket', filters({ due: 'today' }), true],
  ])('%s is active: %s', (_name, value, expected) => {
    expect(hasActiveFilters(value)).toBe(expected)
  })
})
