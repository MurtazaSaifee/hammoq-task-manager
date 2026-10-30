import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App'
import { fakeApi } from './test/msw'

// App seam for Archive and Trash (ticket 05): the full <App/> in jsdom, talking to the MSW fake.

type UserEvent = ReturnType<typeof userEvent.setup>

const column = (name: 'To do' | 'In progress' | 'Done') => screen.findByRole('region', { name })

const titlesIn = (region: HTMLElement) =>
  within(region)
    .queryAllByRole('listitem')
    .map((item) => item.querySelector('[data-task-title]')?.textContent ?? item.textContent?.trim())

const nav = () => screen.findByRole('navigation', { name: 'Views' })

const archivedList = () => screen.findByRole('list', { name: 'Archived tasks' })
const trashedList = () => screen.findByRole('list', { name: 'Trashed tasks' })

/** Clicks a view in the sidebar or tab bar. Each view's button is named after it, with its count. */
async function goTo(user: UserEvent, view: 'Board' | 'Archive' | 'Trash') {
  await user.click(within(await nav()).getByRole('button', { name: new RegExp(`^${view}\\b`) }))
}

/** The Undo action in the toast that the last change showed. */
async function undo(user: UserEvent) {
  await user.click(await screen.findByRole('button', { name: 'Undo' }))
}

const ARCHIVED_AT = '2026-10-01T09:00:00.000Z'
const DELETED_AT = '2026-10-01T09:00:00.000Z'

describe('archive and undo', () => {
  it('archives a card, shows an Undo toast, and Undo puts it back in its column', async () => {
    fakeApi.seed([{ title: 'Write report', status: 'done' }])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Archive Write report' }))
    // The board is empty now, so the board-level hint replaces the column's empty text.
    expect(await screen.findByText(/your board is empty/i)).toBeInTheDocument()
    expect(await screen.findByText(/archived "write report"/i)).toBeInTheDocument()

    await undo(user)
    expect(await within(await column('Done')).findByText('Write report')).toBeInTheDocument()
    expect(fakeApi.tasks()[0]).toMatchObject({ archivedAt: null })
  })

  it('archives from the drawer and closes it, and Undo brings the card back', async () => {
    fakeApi.seed([{ title: 'Drawer item', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: /^Drawer item/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit task' })
    await user.click(within(dialog).getByRole('button', { name: 'Archive' }))

    expect(await screen.findByText(/your board is empty/i)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await undo(user)
    expect(await screen.findByRole('button', { name: /^Drawer item/ })).toBeInTheDocument()
  })

  it('Archive all clears Done into the Archive view, and Undo restores the column in its original order', async () => {
    fakeApi.seed([
      { title: 'Filed first', status: 'done' },
      { title: 'Filed second', status: 'done' },
      { title: 'Still going', status: 'in_progress' },
    ])
    const user = userEvent.setup()
    render(<App />)

    const done = await column('Done')
    expect(titlesIn(done)).toEqual(['Filed second', 'Filed first'])
    await user.click(within(done).getByRole('button', { name: 'Archive all' }))
    expect(await within(done).findByText(/nothing finished yet/i)).toBeInTheDocument()
    expect(titlesIn(await column('In progress'))).toEqual(['Still going'])

    await goTo(user, 'Archive')
    expect(titlesIn(await archivedList())).toEqual(['Filed second', 'Filed first'])

    await undo(user)
    await goTo(user, 'Board')
    expect(await within(await column('Done')).findByText('Filed second')).toBeInTheDocument()
    expect(titlesIn(await column('Done'))).toEqual(['Filed second', 'Filed first'])
  })
})

describe('unarchive', () => {
  it('unarchive returns the task to the top of its column', async () => {
    fakeApi.seed([
      { title: 'Shelved', status: 'in_progress' },
      { title: 'Current', status: 'in_progress' },
    ])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Archive Shelved' }))
    await goTo(user, 'Archive')
    await user.click(await screen.findByRole('button', { name: 'Unarchive Shelved' }))
    expect(await screen.findByText(/nothing archived yet/i)).toBeInTheDocument()

    await goTo(user, 'Board')
    expect(await within(await column('In progress')).findByText('Shelved')).toBeInTheDocument()
    expect(titlesIn(await column('In progress'))).toEqual(['Shelved', 'Current'])
  })
})

describe('delete and restore', () => {
  it('deletes a card to the Trash, and Undo brings it back to its column', async () => {
    fakeApi.seed([{ title: 'Scrap idea', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Delete Scrap idea' }))
    expect(await screen.findByText(/your board is empty/i)).toBeInTheDocument()
    expect(await screen.findByText(/deleted "scrap idea"/i)).toBeInTheDocument()

    await undo(user)
    expect(await within(await column('To do')).findByText('Scrap idea')).toBeInTheDocument()
    expect(fakeApi.tasks()[0]).toMatchObject({ deletedAt: null })
  })

  it('deletes a task, then restores it from the Trash to its column', async () => {
    fakeApi.seed([{ title: 'Keep this', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Delete Keep this' }))
    await goTo(user, 'Trash')
    expect(titlesIn(await trashedList())).toEqual(['Keep this'])

    await user.click(within(await trashedList()).getByRole('button', { name: 'Restore Keep this' }))
    expect(await screen.findByText(/trash is empty/i)).toBeInTheDocument()

    await goTo(user, 'Board')
    expect(await within(await column('To do')).findByText('Keep this')).toBeInTheDocument()
  })

  it('Delete forever asks first, removes the task only when confirmed', async () => {
    fakeApi.seed([{ title: 'Gone for good', status: 'todo', deletedAt: DELETED_AT }])
    const user = userEvent.setup()
    render(<App />)

    await goTo(user, 'Trash')
    await user.click(await screen.findByRole('button', { name: 'Delete forever Gone for good' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete forever?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(fakeApi.tasks()).toHaveLength(1)

    await user.click(await screen.findByRole('button', { name: 'Delete forever Gone for good' }))
    await user.click(within(await screen.findByRole('alertdialog', { name: 'Delete forever?' })).getByRole('button', { name: 'Delete forever' }))
    expect(await screen.findByText(/trash is empty/i)).toBeInTheDocument()
    expect(fakeApi.tasks()).toHaveLength(0)
  })
})

describe('views', () => {
  it('shows a count on each view button', async () => {
    fakeApi.seed([
      { title: 'Active', status: 'todo' },
      { title: 'Filed', status: 'done', archivedAt: ARCHIVED_AT },
      { title: 'Binned', status: 'todo', deletedAt: DELETED_AT },
    ])
    render(<App />)

    expect(await within(await nav()).findByRole('button', { name: 'Board, 1' })).toBeInTheDocument()
    expect(within(await nav()).getByRole('button', { name: 'Archive, 1' })).toBeInTheDocument()
    expect(within(await nav()).getByRole('button', { name: 'Trash, 1' })).toBeInTheDocument()
  })

  it('shows an empty state in the Archive and Trash views', async () => {
    const user = userEvent.setup()
    render(<App />)

    await goTo(user, 'Archive')
    expect(await screen.findByRole('heading', { level: 1, name: 'Archive' })).toBeInTheDocument()
    expect(await screen.findByText(/nothing archived yet/i)).toBeInTheDocument()

    await goTo(user, 'Trash')
    expect(await screen.findByRole('heading', { level: 1, name: 'Trash' })).toBeInTheDocument()
    expect(await screen.findByText(/trash is empty/i)).toBeInTheDocument()
  })

  it('opens the view named in the URL, and hides New task outside the board', async () => {
    window.history.replaceState(null, '', '/?view=trash')
    render(<App />)

    expect(await screen.findByRole('heading', { level: 1, name: 'Trash' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New task' })).not.toBeInTheDocument()
    expect(new URLSearchParams(window.location.search).get('view')).toBe('trash')
  })
})
