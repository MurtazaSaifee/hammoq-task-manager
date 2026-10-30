import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App'
import { fakeApi } from './test/msw'

// App seam for search, filter chips, due labels and the URL (ticket 06). The full <App/> in jsdom,
// talking to the MSW fake. `today` is passed in so every due label is deterministic.
// 2026-10-29 is a Thursday; this week ends on Sunday 2026-11-01.

const TODAY = '2026-10-29'

const column = (name: 'To do' | 'In progress' | 'Done') => screen.findByRole('region', { name })

const search = () => screen.findByRole('searchbox', { name: 'Search tasks' })

const group = (name: 'Priority' | 'Due' | 'Tags') => screen.findByRole('group', { name })

const currentParams = () => new URLSearchParams(window.location.search)

const seedBoard = () =>
  fakeApi.seed([
    { title: 'Buy milk', status: 'todo', priority: 'high', tags: ['home'], dueDate: '2026-10-19' },
    { title: 'Pay rent', status: 'todo', priority: 'low', tags: ['money'], dueDate: '2026-10-29' },
    { title: 'Call Ana', status: 'in_progress', description: 'Ask about the milk order', priority: 'medium' },
    { title: 'Ship report', status: 'done', priority: 'high', dueDate: '2026-11-01', tags: ['work'] },
  ])

describe('search', () => {
  it('narrows the board as you type, matching titles and notes', async () => {
    seedBoard()
    const user = userEvent.setup()
    render(<App today={TODAY} />)

    await user.type(await search(), 'milk')

    expect(await screen.findByText('Buy milk')).toBeInTheDocument()
    expect(screen.getByText('Call Ana')).toBeInTheDocument() // matches in the notes
    expect(screen.queryByText('Pay rent')).not.toBeInTheDocument()
    expect(screen.queryByText('Ship report')).not.toBeInTheDocument()
  })

  it('shows how many tasks are hidden, and clears them with one click', async () => {
    seedBoard()
    const user = userEvent.setup()
    render(<App today={TODAY} />)

    await user.type(await search(), 'milk')
    expect(await screen.findByText('2 hidden')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByText('Pay rent')).toBeInTheDocument()
    expect(screen.queryByText(/hidden/)).not.toBeInTheDocument()
  })

  it('says no tasks match in a column whose tasks are all filtered out', async () => {
    seedBoard()
    const user = userEvent.setup()
    render(<App today={TODAY} />)

    await user.type(await search(), 'milk')

    expect(await within(await column('Done')).findByText('No tasks match these filters.')).toBeInTheDocument()
  })

  it('focuses search with / when nothing is being typed in', async () => {
    seedBoard()
    const user = userEvent.setup()
    render(<App today={TODAY} />)

    await screen.findByText('Buy milk')
    await user.keyboard('/')

    expect(await search()).toHaveFocus()
  })

  it('does not steal / from a text field the user is typing in', async () => {
    const user = userEvent.setup()
    render(<App today={TODAY} />)

    const todo = await column('To do')
    await user.click(within(todo).getByRole('button', { name: 'Add task to To do' }))
    const input = within(todo).getByRole('textbox', { name: 'Task title' })
    await user.type(input, 'and/or')

    expect(input).toHaveValue('and/or')
    expect(await search()).not.toHaveFocus()
    expect(currentParams().has('q')).toBe(false)
  })

})

describe('filter chips', () => {
  it('filters by priority, and the chip and URL stay in sync', async () => {
    seedBoard()
    const user = userEvent.setup()
    render(<App today={TODAY} />)
    await screen.findByText('Buy milk')

    const priority = await group('Priority')
    await user.click(within(priority).getByRole('button', { name: 'High' }))

    expect(within(priority).getByRole('button', { name: 'High' })).toHaveAttribute('aria-pressed', 'true')
    expect(currentParams().getAll('priority')).toEqual(['high'])
    expect(screen.getByText('Buy milk')).toBeInTheDocument()
    expect(screen.getByText('Ship report')).toBeInTheDocument()
    expect(screen.queryByText('Pay rent')).not.toBeInTheDocument()
    expect(screen.queryByText('Call Ana')).not.toBeInTheDocument()
  })

  it('filters by a due bucket, and writes it to the URL', async () => {
    seedBoard()
    const user = userEvent.setup()
    render(<App today={TODAY} />)
    await screen.findByText('Buy milk')

    await user.click(within(await group('Due')).getByRole('button', { name: 'Overdue' }))

    expect(currentParams().get('due')).toBe('overdue')
    expect(screen.getByText('Buy milk')).toBeInTheDocument()
    expect(screen.queryByText('Pay rent')).not.toBeInTheDocument()
  })

  it('includes Sunday in "This week" and leaves out the Monday after', async () => {
    fakeApi.seed([
      { title: 'Sunday task', status: 'todo', dueDate: '2026-11-01' },
      { title: 'Monday task', status: 'todo', dueDate: '2026-11-02' },
    ])
    const user = userEvent.setup()
    render(<App today={TODAY} />)
    await screen.findByText('Sunday task')

    await user.click(within(await group('Due')).getByRole('button', { name: 'This week' }))

    expect(screen.getByText('Sunday task')).toBeInTheDocument()
    expect(screen.queryByText('Monday task')).not.toBeInTheDocument()
  })

  it('filters by tag from the tags on the board, and writes it to the URL', async () => {
    seedBoard()
    const user = userEvent.setup()
    render(<App today={TODAY} />)
    await screen.findByText('Buy milk')

    await user.click(within(await group('Tags')).getByRole('button', { name: 'home' }))

    expect(currentParams().getAll('tags')).toEqual(['home'])
    expect(screen.getByText('Buy milk')).toBeInTheDocument()
    expect(screen.queryByText('Ship report')).not.toBeInTheDocument()
  })

  it('combines search with chips, so both must match', async () => {
    seedBoard()
    const user = userEvent.setup()
    render(<App today={TODAY} />)
    await screen.findByText('Buy milk')

    await user.click(within(await group('Priority')).getByRole('button', { name: 'High' }))
    await user.type(await search(), 'report')

    expect(screen.getByText('Ship report')).toBeInTheDocument()
    expect(screen.queryByText('Buy milk')).not.toBeInTheDocument()
    expect(currentParams().get('q')).toBe('report')
  })
})

describe('filters in the URL', () => {
  it('restores filters from the address after a reload', async () => {
    seedBoard()
    window.history.replaceState(null, '', '/?q=milk&priority=high&due=overdue')
    render(<App today={TODAY} />)

    expect(await search()).toHaveValue('milk')
    expect(within(await group('Priority')).getByRole('button', { name: 'High' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(await group('Due')).getByRole('button', { name: 'Overdue' })).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByText('Buy milk')).toBeInTheDocument()
    expect(screen.queryByText('Call Ana')).not.toBeInTheDocument()
    expect(screen.queryByText('Pay rent')).not.toBeInTheDocument()
  })

  it('keeps the open drawer in the address while filters change', async () => {
    seedBoard()
    window.history.replaceState(null, '', '/?task=some-task')
    const user = userEvent.setup()
    render(<App today={TODAY} />)

    await user.type(await search(), 'milk')

    expect(currentParams().get('task')).toBe('some-task')
    expect(currentParams().get('q')).toBe('milk')
  })

  it('Clear filters resets search, chips and the URL together', async () => {
    seedBoard()
    window.history.replaceState(null, '', '/?q=milk&priority=high&tags=home&due=overdue')
    const user = userEvent.setup()
    render(<App today={TODAY} />)

    await user.click(await screen.findByRole('button', { name: 'Clear filters' }))

    expect(await search()).toHaveValue('')
    expect(within(await group('Priority')).getByRole('button', { name: 'High' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(await group('Due')).getByRole('button', { name: 'Overdue' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(await group('Tags')).getByRole('button', { name: 'home' })).toHaveAttribute('aria-pressed', 'false')
    expect(currentParams().toString()).toBe('')
    expect(screen.getByText('Call Ana')).toBeInTheDocument()
    expect(screen.getByText('Pay rent')).toBeInTheDocument()
    expect(screen.queryByText(/hidden/)).not.toBeInTheDocument()
  })
})

describe('due labels on cards', () => {
  it.each<[string, string, string]>([
    ['2026-10-19', '10 days overdue', 'overdue'],
    ['2026-10-28', 'Yesterday', 'overdue'],
    ['2026-10-29', 'Today', 'today'],
    ['2026-10-30', 'Tomorrow', 'soon'],
    ['2026-11-01', 'Sun', 'soon'],
    ['2026-11-12', 'Nov 12', 'later'],
  ])('a card due %s reads %j with the %s tone', async (dueDate, text, tone) => {
    fakeApi.seed([{ title: 'Dated card', status: 'todo', dueDate }])
    render(<App today={TODAY} />)

    const label = await within(await column('To do')).findByText(text)
    expect(label).toHaveAttribute('data-tone', tone)
    expect(label.closest('[datetime]')).toHaveAttribute('datetime', dueDate)
  })
})
