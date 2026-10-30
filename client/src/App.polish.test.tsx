import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App'
import faviconSvg from '../public/favicon.svg?raw'
import indexHtml from '../index.html?raw'
import { fakeApi } from './test/msw'

// App seam for the design QA fixes: sidebar layout, the mobile filter toggle, tag chip labels,
// the metadata and search on Archive and Trash rows, and the page metadata in index.html.
// `today` is fixed so due labels are deterministic.

const TODAY = '2026-10-29'
const ARCHIVED_AT = '2026-10-01T09:00:00.000Z'
const DELETED_AT = '2026-10-01T09:00:00.000Z'

const nav = () => screen.findByRole('navigation', { name: 'Views' })
const search = () => screen.findByRole('searchbox', { name: 'Search tasks' })
const group = (name: 'Priority' | 'Due' | 'Tags') => screen.findByRole('group', { name })
const currentParams = () => new URLSearchParams(window.location.search)
const filtersButton = () => screen.findByRole('button', { name: /^Filters/ })

describe('sidebar', () => {
  it('keeps Board first and Archive and Trash after it, with an app mark that names the app', async () => {
    render(<App today={TODAY} />)

    const buttons = within(await nav()).getAllByRole('button')
    expect(buttons.map((button) => button.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      expect.stringMatching(/^Board/),
      expect.stringMatching(/^Archive/),
      expect.stringMatching(/^Trash/),
      'New',
    ])

    const mark = within(await nav()).getByText('Task Manager')
    expect(mark.parentElement?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('mobile filters', () => {
  it('starts with the filter chips collapsed behind a Filters button', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo', tags: ['home'] }])
    render(<App today={TODAY} />)

    const button = await filtersButton()
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveAttribute('aria-controls')
  })

  it('opens and closes the chips from the Filters button', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    const user = userEvent.setup()
    render(<App today={TODAY} />)

    const button = await filtersButton()
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(await group('Priority')).toBeInTheDocument()

    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('shows how many filters are active on the Filters button', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo', tags: ['home'] }])
    window.history.replaceState(null, '', '/?priority=high&tags=home&due=overdue')
    render(<App today={TODAY} />)

    expect(await screen.findByRole('button', { name: 'Filters, 3 active' })).toHaveTextContent('3')
  })

  it('shows no count when no filter is active', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    render(<App today={TODAY} />)

    expect(await filtersButton()).toHaveAccessibleName('Filters')
  })
})

describe('tag chips', () => {
  it('never wraps a tag label, truncates it to 16 characters with an ellipsis, and keeps the full tag in title', async () => {
    fakeApi.seed([{ title: 'Long one', status: 'todo', tags: ['long-tag-name-here-extra'] }])
    window.history.replaceState(null, '', '/')
    render(<App today={TODAY} />)

    const chip = within(await group('Tags')).getByRole('button', { name: 'long-tag-name-here-extra' })
    expect(chip).toHaveAttribute('title', 'long-tag-name-here-extra')
    expect(chip).toHaveClass('whitespace-nowrap')
    expect(chip).toHaveTextContent('long-tag-name-h…')
    expect(chip).toHaveAttribute('aria-pressed', 'false')
    expect(currentParams().toString()).toBe('')
  })

  it('leaves a tag of 16 characters or fewer untruncated', async () => {
    fakeApi.seed([{ title: 'Short one', status: 'todo', tags: ['sixteen-chars-ok'] }])
    render(<App today={TODAY} />)

    const chip = within(await group('Tags')).getByRole('button', { name: 'sixteen-chars-ok' })
    expect(chip).toHaveTextContent(/^sixteen-chars-ok$/)
  })
})

describe('archive and trash rows', () => {
  it.each<['archive' | 'trash', string]>([
    ['archive', 'Archived tasks'],
    ['trash', 'Trashed tasks'],
  ])('show priority, due date, checklist progress and tags in the %s view', async (view, listName) => {
    fakeApi.seed([
      {
        title: 'Filed report',
        status: 'done',
        priority: 'high',
        dueDate: TODAY,
        tags: ['work'],
        subtasks: [
          { id: 'a', title: 'Draft', done: true },
          { id: 'b', title: 'Send', done: false },
        ],
        ...(view === 'archive' ? { archivedAt: ARCHIVED_AT } : { deletedAt: DELETED_AT }),
      },
    ])
    window.history.replaceState(null, '', `/?view=${view}`)
    render(<App today={TODAY} />)

    const row = within(await screen.findByRole('list', { name: listName })).getByRole('listitem')
    expect(within(row).getByRole('img', { name: 'High priority' })).toBeInTheDocument()
    const due = within(row).getByText('Today')
    expect(due.closest('time')).toHaveAttribute('datetime', TODAY)
    expect(due).not.toHaveClass('text-pc-danger')
    expect(within(row).getByText('1/2')).toBeInTheDocument()
    expect(within(row).getByText('work')).toBeInTheDocument()
  })

  it('still shows the title and status on a bare row', async () => {
    fakeApi.seed([{ title: 'Plain', status: 'todo', archivedAt: ARCHIVED_AT }])
    window.history.replaceState(null, '', '/?view=archive')
    render(<App today={TODAY} />)

    const row = within(await screen.findByRole('list', { name: 'Archived tasks' })).getByRole('listitem')
    expect(within(row).getByText('Plain')).toHaveAttribute('data-task-title')
    expect(within(row).getByText('To do')).toBeInTheDocument()
    expect(within(row).queryByText(/\d+\/\d+/)).not.toBeInTheDocument()
  })
})

describe('search in archive and trash', () => {
  it('filters archived tasks by title and notes, case-insensitively, and writes q to the address', async () => {
    fakeApi.seed([
      { title: 'Quarterly report', status: 'done', archivedAt: ARCHIVED_AT },
      { title: 'Groceries', status: 'done', description: 'Buy MILK', archivedAt: ARCHIVED_AT },
      { title: 'Unrelated', status: 'done', archivedAt: ARCHIVED_AT },
    ])
    window.history.replaceState(null, '', '/?view=archive')
    const user = userEvent.setup()
    render(<App today={TODAY} />)

    await user.type(await search(), 'milk')

    const list = await screen.findByRole('list', { name: 'Archived tasks' })
    expect(within(list).getByText('Groceries')).toBeInTheDocument()
    expect(within(list).queryByText('Quarterly report')).not.toBeInTheDocument()
    expect(within(list).queryByText('Unrelated')).not.toBeInTheDocument()
    expect(currentParams().get('q')).toBe('milk')
  })

  it('reads q from the address in the trash view, and says when nothing matches', async () => {
    fakeApi.seed([{ title: 'Old draft', status: 'todo', deletedAt: DELETED_AT }])
    window.history.replaceState(null, '', '/?view=trash&q=nothing-here')
    render(<App today={TODAY} />)

    expect(await search()).toHaveValue('nothing-here')
    expect(await screen.findByText('No tasks match your search.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Trashed tasks' })).not.toBeInTheDocument()
  })

  it('focuses the search box with / in the archive view', async () => {
    fakeApi.seed([{ title: 'Filed', status: 'done', archivedAt: ARCHIVED_AT }])
    window.history.replaceState(null, '', '/?view=archive')
    const user = userEvent.setup()
    render(<App today={TODAY} />)

    await screen.findByRole('list', { name: 'Archived tasks' })
    await user.keyboard('/')

    expect(await search()).toHaveFocus()
  })
})

describe('page metadata', () => {
  it('links an SVG favicon that matches the app mark colour', () => {
    expect(indexHtml).toMatch(/<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg"/)
    expect(faviconSvg.trimStart().startsWith('<svg')).toBe(true)
    expect(faviconSvg).toContain('#3355e0')
    expect(faviconSvg).not.toMatch(/<script|<image|href=/)
  })

  it('has a description and theme colours for light and dark', () => {
    expect(indexHtml).toMatch(/<meta name="description" content="[^"]+"/)
    expect(indexHtml).toMatch(/<meta name="theme-color" media="\(prefers-color-scheme: light\)" content="#[0-9a-fA-F]{6}"/)
    expect(indexHtml).toMatch(/<meta name="theme-color" media="\(prefers-color-scheme: dark\)" content="#[0-9a-fA-F]{6}"/)
  })

  it('keeps the strict Content-Security-Policy meta tag', () => {
    expect(indexHtml).toMatch(/http-equiv="Content-Security-Policy"[\s\S]*?default-src 'self'/)
  })
})
