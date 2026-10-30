import { afterEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App'
import { fakeApi } from './test/msw'

// App seam for the task drawer (ticket 02): the full <App/> in jsdom, talking to the MSW fake.

const column = (name: 'To do' | 'In progress' | 'Done') => screen.findByRole('region', { name })

const card = (title: string) => screen.findByRole('button', { name: new RegExp(`^${title}`) })

const drawer = (name: 'New task' | 'Edit task') => screen.findByRole('dialog', { name })

const openTask = async (user: ReturnType<typeof userEvent.setup>, title: string) => {
  await user.click(await card(title))
  return drawer('Edit task')
}

describe('creating a task in the drawer', () => {
  it('opens from New task, creates the task with the chosen properties, and shows it in its column', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'New task' }))
    const dialog = await drawer('New task')
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Pay rent')
    await user.click(within(dialog).getByRole('button', { name: 'High' }))
    await user.click(within(dialog).getByRole('button', { name: 'In progress' }))
    await user.type(within(dialog).getByLabelText('Due date'), '2026-11-02')
    await user.click(within(dialog).getByRole('button', { name: 'Create task' }))

    expect(await within(await column('In progress')).findByText('Pay rent')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fakeApi.tasks()).toEqual([
      expect.objectContaining({
        title: 'Pay rent',
        status: 'in_progress',
        priority: 'high',
        dueDate: '2026-11-02',
        version: 0,
      }),
    ])
  })

  it('does not allow Create task while the title is blank', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'New task' }))
    const dialog = await drawer('New task')
    expect(within(dialog).getByRole('button', { name: 'Create task' })).toBeDisabled()
    expect(fakeApi.tasks()).toHaveLength(0)
  })
})

describe('editing a task in the drawer', () => {
  it('opens a card, edits the title, and saves with Save changes', async () => {
    fakeApi.seed([{ title: 'Draft report', status: 'todo', priority: 'low' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Draft report')
    const title = within(dialog).getByRole('textbox', { name: 'Title' })
    expect(title).toHaveValue('Draft report')
    await user.clear(title)
    await user.type(title, 'Final report')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    expect(await card('Final report')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fakeApi.tasks()[0]).toMatchObject({ title: 'Final report', priority: 'low', version: 1 })
  })

  it('saves with Ctrl+Enter, which is Cmd+Enter on a Mac', async () => {
    fakeApi.seed([{ title: 'Quick save', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Quick save')
    const title = within(dialog).getByRole('textbox', { name: 'Title' })
    await user.type(title, ' now')
    await user.keyboard('{Control>}{Enter}{/Control}')

    expect(await card('Quick save now')).toBeInTheDocument()
    expect(fakeApi.tasks()[0]?.title).toBe('Quick save now')
  })

  it('Cancel asks before discarding changes, and Discard closes without saving', async () => {
    fakeApi.seed([{ title: 'Keep me', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Keep me')
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), ' changed')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(within(dialog).getByText('Discard changes?')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Edit task' })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Discard' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await card('Keep me')).toBeInTheDocument()
    expect(fakeApi.tasks()[0]).toMatchObject({ title: 'Keep me', version: 0 })
  })

  it('Keep editing returns to the form, keeps the edits, and moves focus to the title', async () => {
    fakeApi.seed([{ title: 'Stay', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Stay')
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), ' on')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(within(dialog).getByRole('button', { name: 'Keep editing' })).toHaveFocus()

    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(within(dialog).queryByText('Discard changes?')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveValue('Stay on')
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveFocus()
  })

  it('Esc asks before discarding changes, and a second Esc discards', async () => {
    fakeApi.seed([{ title: 'Escape hatch', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Escape hatch')
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), ' changed')
    await user.keyboard('{Escape}')

    expect(within(dialog).getByText('Discard changes?')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Edit task' })).toBeInTheDocument()
    expect(fakeApi.tasks()[0]).toMatchObject({ title: 'Escape hatch', version: 0 })

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fakeApi.tasks()[0]).toMatchObject({ title: 'Escape hatch', version: 0 })
  })

  it('Esc closes at once when nothing has changed', async () => {
    fakeApi.seed([{ title: 'Untouched', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await openTask(user, 'Untouched')
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('a backdrop click asks first when there are changes', async () => {
    fakeApi.seed([{ title: 'Backdrop', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Backdrop')
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), '!')
    await user.click(dialog.previousElementSibling as HTMLElement)

    expect(within(dialog).getByText('Discard changes?')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Edit task' })).toBeInTheDocument()
  })

  it('a new task with a title asks before Esc discards it', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'New task' }))
    const dialog = await drawer('New task')
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Half written')
    await user.keyboard('{Escape}')

    expect(within(dialog).getByText('Discard changes?')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fakeApi.tasks()).toHaveLength(0)
  })

  it('Ctrl+Enter still saves when the discard prompt is showing', async () => {
    fakeApi.seed([{ title: 'Prompted', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Prompted')
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), ' now')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await user.keyboard('{Control>}{Enter}{/Control}')

    expect(await card('Prompted now')).toBeInTheDocument()
    expect(fakeApi.tasks()[0]).toMatchObject({ title: 'Prompted now', version: 1 })
  })

  it('shows the card with its due date, checklist progress, tags and priority', async () => {
    fakeApi.seed([
      {
        title: 'Card meta',
        status: 'todo',
        priority: 'high',
        dueDate: '2026-11-02',
        tags: ['work'],
        subtasks: [
          { id: 'a', title: 'one', done: true },
          { id: 'b', title: 'two', done: false },
        ],
      },
    ])
    render(<App />)

    const cardButton = await card('Card meta')
    // The card shows a relative label (ticket 06); the calendar date stays in the element's datetime.
    expect(cardButton.querySelector('time')).toHaveAttribute('datetime', '2026-11-02')
    expect(within(cardButton).getByText('1/2')).toBeInTheDocument()
    expect(within(cardButton).getByText('work')).toBeInTheDocument()
    expect(within(cardButton).getByRole('img', { name: 'High priority' })).toBeInTheDocument()
  })
})

describe('conflicts (ADR-0005)', () => {
  it('shows an amber notice and reloads the latest version when another tab saved first', async () => {
    fakeApi.seed([{ title: 'Shared', status: 'todo' }])
    const id = fakeApi.tasks()[0]!.id
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Shared')
    const title = within(dialog).getByRole('textbox', { name: 'Title' })
    await user.clear(title)
    await user.type(title, 'My edit')

    fakeApi.changeElsewhere(id, { title: 'Changed elsewhere' })
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    expect(await within(dialog).findByRole('status')).toHaveTextContent(/changed in another tab/i)
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveValue('Changed elsewhere')
    expect(fakeApi.tasks()[0]).toMatchObject({ title: 'Changed elsewhere', version: 1 })

    // The reloaded drawer carries the new version, so the next save goes through.
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(await card('Changed elsewhere')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fakeApi.tasks()[0]?.version).toBe(2)
  })
})

describe('checklist (ADR-0003)', () => {
  it('adds, ticks and removes items, with an x of y count, and saves them', async () => {
    fakeApi.seed([{ title: 'Trip', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Trip')
    const add = within(dialog).getByRole('textbox', { name: 'Add checklist item' })
    await user.type(add, 'Book flights{Enter}')
    await user.type(add, 'Pack bags{Enter}')
    expect(within(dialog).getByText('0 of 2')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('checkbox', { name: 'Book flights' }))
    expect(within(dialog).getByText('1 of 2')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Remove Pack bags' }))
    expect(within(dialog).getByText('1 of 1')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await screen.findByRole('button', { name: /^Trip/ })
    expect(fakeApi.tasks()[0]?.subtasks).toEqual([
      expect.objectContaining({ title: 'Book flights', done: true }),
    ])
  })
})

describe('closing the drawer', () => {
  it('returns focus to the card that opened it', async () => {
    fakeApi.seed([{ title: 'Draft report', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await openTask(user, 'Draft report')
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await card('Draft report')).toHaveFocus()
  })

  it('returns focus to New task after Cancel', async () => {
    const user = userEvent.setup()
    render(<App />)

    const newButton = await screen.findByRole('button', { name: 'New task' })
    await user.click(newButton)
    const dialog = await drawer('New task')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(newButton).toHaveFocus()
  })
})

describe('tags (ADR-0003)', () => {
  it('suggests tags already in use, normalises new ones, and saves them', async () => {
    fakeApi.seed([
      { title: 'Existing', status: 'todo', tags: ['work'] },
      { title: 'Target', status: 'todo' },
    ])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Target')
    const tagInput = within(dialog).getByRole('textbox', { name: 'Add tag' })
    await user.type(tagInput, 'wo')
    await user.click(within(dialog).getByRole('button', { name: 'work' }))
    expect(within(dialog).getByRole('button', { name: 'Remove work' })).toBeInTheDocument()

    await user.type(within(dialog).getByRole('textbox', { name: 'Add tag' }), '  #Errands {Enter}')
    expect(within(dialog).getByRole('button', { name: 'Remove errands' })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await screen.findByRole('button', { name: /^Target/ })
    expect(fakeApi.tasks().find((t) => t.title === 'Target')?.tags).toEqual(['work', 'errands'])
  })
})

describe('tag suggestions across views', () => {
  it('suggests tags from archived and trashed tasks the user has already opened', async () => {
    fakeApi.seed([
      { title: 'Live', status: 'todo', tags: ['work'] },
      { title: 'Filed', status: 'done', tags: ['legacy'], archivedAt: '2026-10-01T09:00:00.000Z' },
      { title: 'Binned', status: 'todo', tags: ['old'], deletedAt: '2026-10-01T09:00:00.000Z' },
    ])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: /^Archive(, \d+)?$/ }))
    await screen.findByRole('list', { name: 'Archived tasks' })
    await user.click(await screen.findByRole('button', { name: /^Trash(, \d+)?$/ }))
    await screen.findByRole('list', { name: 'Trashed tasks' })
    await user.click(await screen.findByRole('button', { name: /^Board(, \d+)?$/ }))

    await user.click(await screen.findByRole('button', { name: 'New task' }))
    const dialog = await drawer('New task')
    const group = within(dialog).getByRole('group', { name: 'Suggested tags' })
    expect(within(group).getByRole('button', { name: 'legacy' })).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: 'old' })).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: 'work' })).toBeInTheDocument()
  })
})

describe('due date (ADR-0003)', () => {
  it('Clear removes the due date', async () => {
    fakeApi.seed([{ title: 'Dated', status: 'todo', dueDate: '2026-11-02' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Dated')
    expect(within(dialog).getByLabelText('Due date')).toHaveValue('2026-11-02')
    await user.click(within(dialog).getByRole('button', { name: 'Clear' }))
    expect(within(dialog).getByLabelText('Due date')).toHaveValue('')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    await screen.findByRole('button', { name: /^Dated/ })
    expect(fakeApi.tasks()[0]?.dueDate).toBeNull()
  })
})

describe('the open task in the URL', () => {
  it('puts the open task in the task param, and a reload reopens that task', async () => {
    fakeApi.seed([{ title: 'Remember me', status: 'todo' }])
    const id = fakeApi.tasks()[0]!.id
    const user = userEvent.setup()
    const first = render(<App />)

    await openTask(user, 'Remember me')
    expect(new URLSearchParams(window.location.search).get('task')).toBe(id)
    first.unmount()

    render(<App />)
    const reopened = await drawer('Edit task')
    expect(within(reopened).getByRole('textbox', { name: 'Title' })).toHaveValue('Remember me')
  })

  it('removes the task param when the drawer closes', async () => {
    fakeApi.seed([{ title: 'Close me', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Close me')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(new URLSearchParams(window.location.search).has('task')).toBe(false)
  })

  it('shows a notice for a task that no longer exists, and closes it', async () => {
    window.history.replaceState(null, '', '/?task=507f1f77bcf86cd799439011')
    const user = userEvent.setup()
    render(<App />)

    const dialog = await drawer('Edit task')
    expect(await within(dialog).findByText(/no longer exists/i)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

/** Answers `(pointer: fine)` with the given value, the way a mouse (true) or a touch screen (false) would. */
function setPointerFine(fine: boolean) {
  window.matchMedia = (query: string) =>
    ({
      matches: query === '(pointer: fine)' ? fine : false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList
}

describe('the title field', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia')
  })

  it('is a single-line textarea that keeps the 200 character limit under the same name', async () => {
    fakeApi.seed([{ title: 'Long one', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Long one')
    const title = within(dialog).getByRole('textbox', { name: 'Title' })
    expect(title.tagName).toBe('TEXTAREA')
    expect(title).toHaveAttribute('rows', '1')
    expect(title).toHaveAttribute('maxlength', '200')
  })

  it('Enter saves the task instead of adding a line', async () => {
    fakeApi.seed([{ title: 'Renamed', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Renamed')
    const title = within(dialog).getByRole('textbox', { name: 'Title' })
    await user.type(title, ' again{Enter}')

    expect(await card('Renamed again')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fakeApi.tasks()[0]?.title).toBe('Renamed again')
  })

  it('turns a pasted line break into a space, so the title stays on one line', async () => {
    fakeApi.seed([{ title: 'One', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'One')
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Title' }), { target: { value: 'One\nTwo' } })

    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveValue('One Two')
  })

  it('is focused when an existing task opens on a fine pointer', async () => {
    setPointerFine(true)
    fakeApi.seed([{ title: 'Mouse user', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Mouse user')
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveFocus()
  })

  it('is not focused when an existing task opens on a touch screen, so the keyboard stays down', async () => {
    setPointerFine(false)
    fakeApi.seed([{ title: 'Touch user', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    const dialog = await openTask(user, 'Touch user')
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveValue('Touch user')
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).not.toHaveFocus()
  })

  it('is still focused for a new task on a touch screen', async () => {
    setPointerFine(false)
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'New task' }))
    const dialog = await drawer('New task')
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveFocus()
  })
})
