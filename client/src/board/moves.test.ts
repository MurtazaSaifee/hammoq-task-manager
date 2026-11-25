import { describe, expect, it } from 'vitest'
import type { Status, Task } from '@task-manager/shared'
import { columnOfInLayout, layoutOf, moveInLayout, planDrop, planMove, type Layout } from './moves'

// Ranks are plain ascending keys here; the board sorts by status, then rank, then id.
const card = (id: string, status: Status, rank: string): Task => ({
  id,
  title: id,
  description: '',
  priority: 'medium',
  dueDate: null,
  tags: [],
  subtasks: [],
  recurrence: null,
  status,
  rank,
  version: 0,
  archivedAt: null,
  deletedAt: null,
  createdAt: '2026-10-29T09:00:00.000Z',
  updatedAt: '2026-10-29T09:00:00.000Z',
})

// The full board: T1, T2, T3 in To do; P1 in progress; D1 done.
const board: Task[] = [
  card('T1', 'todo', 'a0'),
  card('T2', 'todo', 'a1'),
  card('T3', 'todo', 'a2'),
  card('P1', 'in_progress', 'a0'),
  card('D1', 'done', 'a0'),
]

const layout = (overrides: Partial<Layout> = {}): Layout => ({
  todo: ['T1', 'T2', 'T3'],
  in_progress: ['P1'],
  done: ['D1'],
  ...overrides,
})

describe('layoutOf', () => {
  it('lists each column in board order, whatever order the tasks arrive in', () => {
    const shuffled = [card('T2', 'todo', 'a1'), card('P1', 'in_progress', 'a0'), card('T1', 'todo', 'a0')]
    expect(layoutOf(shuffled)).toEqual({ todo: ['T1', 'T2'], in_progress: ['P1'], done: [] })
  })
})

describe('planMove: same column', () => {
  it.each<[string, string, { prevId: string | null; nextId: string | null } | null]>([
    // Dragging down lands after the card it was dropped on.
    ['T1', 'T3', { prevId: 'T3', nextId: null }],
    ['T1', 'T2', { prevId: 'T2', nextId: 'T3' }],
    // Dragging up lands before the card it was dropped on.
    ['T3', 'T1', { prevId: null, nextId: 'T1' }],
    ['T3', 'T2', { prevId: 'T1', nextId: 'T2' }],
    // Dropped on its own card, or on the column where it already sits at the bottom: nothing changes.
    ['T2', 'T2', null],
    ['T3', 'todo', null],
  ])('moving %s over %s', (activeId, overId, expected) => {
    const plan = planMove(board, activeId, 'todo', overId)
    if (expected === null) {
      expect(plan).toBeNull()
      return
    }
    expect(plan?.move).toMatchObject({ status: 'todo', ...expected })
  })

  it('dropped on the column itself, a card moves to the bottom', () => {
    expect(planMove(board, 'T1', 'todo', 'todo')?.move).toMatchObject({ prevId: 'T3', nextId: null })
  })
})

describe('planMove: across columns', () => {
  it('lands before the card it was dropped on', () => {
    const plan = planMove(board, 'T1', 'in_progress', 'P1')
    expect(plan?.move).toEqual({ version: 0, status: 'in_progress', prevId: null, nextId: 'P1' })
  })

  it('lands at the bottom when dropped on the column', () => {
    const plan = planMove(board, 'T1', 'done', 'done')
    expect(plan?.move).toEqual({ version: 0, status: 'done', prevId: 'D1', nextId: null })
  })

  it('gives a provisional rank strictly between its neighbours', () => {
    const plan = planMove(board, 'T1', 'done', 'done')
    // Bottom of Done: after its only card, D1 (a0).
    expect(plan?.provisionalRank).toBeDefined()
    expect(plan!.provisionalRank > 'a0').toBe(true)
  })
})

describe('columnOfInLayout', () => {
  it('is the status for a column id, and the holding column for a card id', () => {
    expect(columnOfInLayout(layout(), 'done')).toBe('done')
    expect(columnOfInLayout(layout(), 'T2')).toBe('todo')
    expect(columnOfInLayout(layout(), 'missing')).toBeNull()
  })
})

describe('moveInLayout', () => {
  it.each<[string, string, boolean, Layout]>([
    // Over a card in another column: before it, unless the pointer is past its midpoint (placeAfter).
    ['T1', 'P1', false, layout({ todo: ['T2', 'T3'], in_progress: ['T1', 'P1'] })],
    ['T1', 'P1', true, layout({ todo: ['T2', 'T3'], in_progress: ['P1', 'T1'] })],
    // Over the last card of another column: after it lands at the very end.
    ['T2', 'D1', false, layout({ todo: ['T1', 'T3'], done: ['T2', 'D1'] })],
    ['T2', 'D1', true, layout({ todo: ['T1', 'T3'], done: ['D1', 'T2'] })],
    // Over a card in the middle of another column.
    ['P1', 'T2', false, layout({ todo: ['T1', 'P1', 'T2', 'T3'], in_progress: [] })],
    ['P1', 'T2', true, layout({ todo: ['T1', 'T2', 'P1', 'T3'], in_progress: [] })],
    // Over a column id: always the end, whatever placeAfter says.
    ['T1', 'in_progress', false, layout({ todo: ['T2', 'T3'], in_progress: ['P1', 'T1'] })],
    ['T1', 'in_progress', true, layout({ todo: ['T2', 'T3'], in_progress: ['P1', 'T1'] })],
    ['T1', 'done', false, layout({ todo: ['T2', 'T3'], done: ['D1', 'T1'] })],
    ['T1', 'done', true, layout({ todo: ['T2', 'T3'], done: ['D1', 'T1'] })],
    // Within the same column: moves only when the new slot differs from the current slot.
    ['T1', 'T2', true, layout({ todo: ['T2', 'T1', 'T3'] })],
    ['T1', 'T3', false, layout({ todo: ['T2', 'T1', 'T3'] })],
    ['T1', 'T3', true, layout({ todo: ['T2', 'T3', 'T1'] })],
    ['T3', 'T1', false, layout({ todo: ['T3', 'T1', 'T2'] })],
    ['T3', 'T1', true, layout({ todo: ['T1', 'T3', 'T2'] })],
    ['T1', 'todo', false, layout({ todo: ['T2', 'T3', 'T1'] })],
  ])('moving %s over %s (placeAfter %s)', (activeId, overId, placeAfter, expected) => {
    expect(moveInLayout(layout(), activeId, overId, placeAfter)).toEqual(expected)
  })

  it('returns the same layout reference when the card is already in that slot', () => {
    const current = layout()
    expect(moveInLayout(current, 'T1', 'T2', false)).toBe(current)
    expect(moveInLayout(current, 'T3', 'T2', true)).toBe(current)
    expect(moveInLayout(current, 'T3', 'todo', false)).toBe(current)
    expect(moveInLayout(current, 'T1', 'T1', false)).toBe(current)
  })
})

describe('planDrop', () => {
  it('lands a card moved across columns before the card below it in the preview', () => {
    // The preview shows T1 above P2 in In progress, so the drop lands between P1 and P2.
    const tasks = [...board, card('P2', 'in_progress', 'a1')]
    const preview = moveInLayout(layout({ in_progress: ['P1', 'P2'] }), 'T1', 'P2', false)
    expect(planDrop(tasks, preview, 'T1', 'P2')?.move).toMatchObject({
      status: 'in_progress',
      prevId: 'P1',
      nextId: 'P2',
    })
  })

  it('respects repositioning inside the target column after crossing into it', () => {
    const tasks = [...board, card('P2', 'in_progress', 'a1')]
    // First cross into In progress below P1, then move up above P1.
    const entered = moveInLayout(layout({ in_progress: ['P1', 'P2'] }), 'T1', 'P1', true)
    const movedUp = moveInLayout(entered, 'T1', 'P1', false)
    expect(planDrop(tasks, movedUp, 'T1', 'P1')?.move).toMatchObject({
      status: 'in_progress',
      prevId: null,
      nextId: 'P1',
    })
  })

  it('lands at the bottom when the preview puts the card last in its new column', () => {
    const preview = moveInLayout(layout(), 'T1', 'done', false)
    expect(planDrop(board, preview, 'T1', 'done')?.move).toMatchObject({ status: 'done', prevId: 'D1', nextId: null })
  })

  it('takes neighbours from the full column, so a hidden card still counts as the one above', () => {
    // H is in To do but hidden by a filter, so the preview only shows T1 and T2 there.
    const tasks = [
      card('T1', 'todo', 'a0'),
      card('H', 'todo', 'a1'),
      card('T2', 'todo', 'a2'),
      card('P1', 'in_progress', 'a0'),
    ]
    const visible = layout({ todo: ['T1', 'T2'], in_progress: ['P1'], done: [] })
    const preview = moveInLayout(visible, 'P1', 'T2', false)
    expect(planDrop(tasks, preview, 'P1', 'T2')?.move).toMatchObject({ status: 'todo', prevId: 'H', nextId: 'T2' })
  })

  it('uses the preview order when the card stays in its column', () => {
    const preview = moveInLayout(layout(), 'T1', 'T3', true)
    expect(planDrop(board, preview, 'T1', 'T3')?.move).toMatchObject({ status: 'todo', prevId: 'T3', nextId: null })
  })

  it('does nothing when the card is dropped where it already is', () => {
    expect(planDrop(board, layout(), 'T2', 'T2')).toBeNull()
    expect(planDrop(board, layout(), 'T3', 'todo')).toBeNull()
  })

  it('does nothing when dropped outside every column', () => {
    const preview = moveInLayout(layout(), 'T1', 'P1', false)
    expect(planDrop(board, preview, 'T1', null)).toBeNull()
  })
})
