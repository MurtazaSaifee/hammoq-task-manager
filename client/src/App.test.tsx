import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { App } from './App'
import { fakeApi, mswServer } from './test/msw'

// App seam: the full <App/> in jsdom, talking to the MSW fake of the API contract.

const column = (name: 'To do' | 'In progress' | 'Done') => screen.findByRole('region', { name })

const titlesIn = (region: HTMLElement) =>
  within(region)
    .queryAllByRole('listitem')
    .map((item) => item.textContent)

describe('empty board', () => {
  it('shows three columns with counts of zero and a helpful empty state', async () => {
    render(<App />)

    const todo = await column('To do')
    const inProgress = await column('In progress')
    const done = await column('Done')

    expect(within(todo).getByText('0')).toBeInTheDocument()
    expect(within(inProgress).getByText('0')).toBeInTheDocument()
    expect(within(done).getByText('0')).toBeInTheDocument()

    expect(within(todo).getByText(/nothing to do/i)).toBeInTheDocument()
    expect(screen.getByText(/add your first task/i)).toBeInTheDocument()
  })

  it('shows each column header with its status glyph', async () => {
    render(<App />)
    const todo = await column('To do')
    expect(within(todo).getByRole('heading', { name: 'To do' })).toBeInTheDocument()
    // The glyph is decorative in the header (the heading carries the name), so it is hidden
    // from assistive tech but present in the DOM.
    expect(todo.querySelector('svg')).not.toBeNull()
  })
})

describe('quick add', () => {
  it('adds a task from the To do column on Enter and shows it at the top of that column', async () => {
    const user = userEvent.setup()
    render(<App />)

    const todo = await column('To do')
    await user.click(within(todo).getByRole('button', { name: 'Add task to To do' }))
    await user.type(within(todo).getByRole('textbox', { name: 'Task title' }), 'Buy milk{Enter}')

    expect(await within(todo).findByText('Buy milk')).toBeInTheDocument()
    expect(titlesIn(todo)).toEqual(['Buy milk'])
    expect(within(todo).getByText('1')).toBeInTheDocument()
    expect(within(todo).getByRole('textbox', { name: 'Task title' })).toHaveValue('')
  })

  it('keeps the task in its column and leaves the other columns alone', async () => {
    const user = userEvent.setup()
    render(<App />)

    const todo = await column('To do')
    await user.click(within(todo).getByRole('button', { name: 'Add task to To do' }))
    await user.type(within(todo).getByRole('textbox', { name: 'Task title' }), 'Only here{Enter}')
    await within(todo).findByText('Only here')

    expect(titlesIn(await column('In progress'))).toEqual([])
    expect(titlesIn(await column('Done'))).toEqual([])
  })

  it('puts a newer task above the older one in the same column', async () => {
    const user = userEvent.setup()
    render(<App />)

    const todo = await column('To do')
    await user.click(within(todo).getByRole('button', { name: 'Add task to To do' }))
    const input = within(todo).getByRole('textbox', { name: 'Task title' })
    await user.type(input, 'older{Enter}')
    await within(todo).findByText('older')
    await user.type(input, 'newer{Enter}')
    await within(todo).findByText('newer')

    expect(titlesIn(todo)).toEqual(['newer', 'older'])
  })

  it('does not send a blank title', async () => {
    const user = userEvent.setup()
    render(<App />)

    const todo = await column('To do')
    await user.click(within(todo).getByRole('button', { name: 'Add task to To do' }))
    await user.type(within(todo).getByRole('textbox', { name: 'Task title' }), '   {Enter}')

    expect(fakeApi.tasks()).toHaveLength(0)
    expect(within(todo).getByText(/nothing to do/i)).toBeInTheDocument()
  })

  it('still shows the task after a reload', async () => {
    const user = userEvent.setup()
    const first = render(<App />)

    const todo = await column('To do')
    await user.click(within(todo).getByRole('button', { name: 'Add task to To do' }))
    await user.type(within(todo).getByRole('textbox', { name: 'Task title' }), 'Survives{Enter}')
    await within(todo).findByText('Survives')
    first.unmount()

    render(<App />)
    expect(await within(await column('To do')).findByText('Survives')).toBeInTheDocument()
  })

  it('shows an error and no card when the server fails to save', async () => {
    const user = userEvent.setup()
    mswServer.use(
      http.post('/api/tasks', () =>
        HttpResponse.json(
          { error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } },
          { status: 500 },
        ),
      ),
    )
    render(<App />)

    const todo = await column('To do')
    await user.click(within(todo).getByRole('button', { name: 'Add task to To do' }))
    await user.type(within(todo).getByRole('textbox', { name: 'Task title' }), 'Will fail{Enter}')

    expect(await within(todo).findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.',
    )
    expect(titlesIn(todo)).toEqual([])
  })
})

describe('existing tasks', () => {
  it('shows a task in the column that matches its status', async () => {
    fakeApi.seed([{ title: 'Ship it', status: 'in_progress' }])
    render(<App />)

    const inProgress = await column('In progress')
    expect(await within(inProgress).findByText('Ship it')).toBeInTheDocument()
    expect(within(inProgress).getByText('1')).toBeInTheDocument()
    expect(titlesIn(await column('To do'))).toEqual([])
    expect(within(await column('To do')).queryByText(/nothing to do/i)).toBeInTheDocument()
  })
})
