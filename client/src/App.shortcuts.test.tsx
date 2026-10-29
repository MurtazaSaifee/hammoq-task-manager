import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from './App'
import { fakeApi } from './test/msw'

// App seam for the keyboard shortcuts (ticket 09): the full <App/> in jsdom, talking to the MSW fake.
// Shortcuts are global, so each test presses keys on whatever has focus, as a real user would.

const column = (name: 'To do' | 'In progress' | 'Done') => screen.findByRole('region', { name })

const search = () => screen.findByRole('searchbox', { name: 'Search tasks' })

const drawer = (name: 'New task' | 'Edit task') => screen.findByRole('dialog', { name })

const quickAddInput = async () => within(await column('To do')).getByRole('textbox', { name: 'Task title' })

const openQuickAdd = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(within(await column('To do')).getByRole('button', { name: 'Add task to To do' }))
  return quickAddInput()
}

const card = (title: string) => screen.findByRole('button', { name: new RegExp(`^${title}`) })

describe('C creates a task', () => {
  it('opens New task from anywhere on the board', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await screen.findByText('Buy milk')
    await user.keyboard('C')

    expect(await drawer('New task')).toBeInTheDocument()
  })

  it('also opens New task for a lowercase c', async () => {
    const user = userEvent.setup()
    render(<App />)

    await screen.findByRole('button', { name: 'New task' })
    await user.keyboard('c')

    expect(await drawer('New task')).toBeInTheDocument()
  })

  it('does not open New task while typing a title in a column', async () => {
    const user = userEvent.setup()
    render(<App />)

    const input = await openQuickAdd(user)
    await user.type(input, 'ccc')

    expect(input).toHaveValue('ccc')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does not open New task while typing in the drawer notes', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await card('Buy milk'))
    const dialog = await drawer('Edit task')
    const notes = within(dialog).getByRole('textbox', { name: 'Notes' })
    await user.click(notes)
    await user.keyboard('c')

    expect(notes).toHaveValue('c')
    expect(await drawer('Edit task')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'New task' })).not.toBeInTheDocument()
  })

  it('ignores C with Ctrl or Cmd held, so copy still works', async () => {
    const user = userEvent.setup()
    render(<App />)

    await screen.findByRole('button', { name: 'New task' })
    await user.keyboard('{Control>}c{/Control}')
    await user.keyboard('{Meta>}c{/Meta}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does nothing while the drawer is open', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await card('Buy milk'))
    await drawer('Edit task')
    await user.keyboard('C')

    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByRole('dialog', { name: 'Edit task' })).toBeInTheDocument()
  })
})

describe('/ and Cmd/Ctrl+K focus search', () => {
  it('focuses search with Cmd+K', async () => {
    const user = userEvent.setup()
    render(<App />)

    await screen.findByRole('button', { name: 'New task' })
    await user.keyboard('{Meta>}k{/Meta}')

    expect(await search()).toHaveFocus()
  })

  it('focuses search with Ctrl+K on non-Mac keyboards', async () => {
    const user = userEvent.setup()
    render(<App />)

    await screen.findByRole('button', { name: 'New task' })
    await user.keyboard('{Control>}k{/Control}')

    expect(await search()).toHaveFocus()
  })

  it('focuses search with Cmd+K even while typing in a column, since it is a chord, not text', async () => {
    const user = userEvent.setup()
    render(<App />)

    await openQuickAdd(user)
    await user.keyboard('{Meta>}k{/Meta}')

    expect(await search()).toHaveFocus()
  })

  it('does not type / into search while typing in a column', async () => {
    const user = userEvent.setup()
    render(<App />)

    const input = await openQuickAdd(user)
    await user.keyboard('/')

    expect(input).toHaveFocus()
    expect(input).toHaveValue('/')
    expect(await search()).not.toHaveFocus()
  })

  it('does not focus search behind an open drawer', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'New task' }))
    await drawer('New task')
    await user.keyboard('/')

    expect(await search()).not.toHaveFocus()
  })
})

describe('Esc closes the drawer', () => {
  it('closes from the title field the drawer opens on', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'New task' }))
    await drawer('New task')
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes when focus is on a control inside the drawer', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await card('Buy milk'))
    const dialog = await drawer('Edit task')
    within(dialog).getByRole('button', { name: 'Cancel' }).focus()
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes when focus has left the drawer', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await card('Buy milk'))
    await drawer('Edit task')
    await user.click(document.body)
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('C from another view', () => {
  it('switches to the board and opens New task from Archive', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: /^Archive/ }))
    await user.keyboard('C')

    expect(await drawer('New task')).toBeInTheDocument()
    expect(new URLSearchParams(window.location.search).get('view')).toBe('board')
  })
})

describe('the phone New action', () => {
  it('opens New task from the bottom bar', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'New' }))

    expect(await drawer('New task')).toBeInTheDocument()
  })
})

describe('Cmd/Ctrl+Enter saves the drawer', () => {
  it('saves a new task with Cmd+Enter', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'New task' }))
    const dialog = await drawer('New task')
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Renew passport')
    await user.keyboard('{Meta>}{Enter}{/Meta}')

    expect(await within(await column('To do')).findByText('Renew passport')).toBeInTheDocument()
    expect(fakeApi.tasks()).toEqual([expect.objectContaining({ title: 'Renew passport' })])
  })
})
