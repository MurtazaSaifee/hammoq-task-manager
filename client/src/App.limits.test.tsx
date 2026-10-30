import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { App } from './App'
import { fakeApi, mswServer } from './test/msw'

// App seam for the active-task cap (ticket 07): the full <App/> in jsdom. The 422 is served by a
// one-off MSW handler that returns the exact message the server sends (server/src/errors.ts, taskLimitReached).

const LIMIT_MESSAGE =
  'You already have 500 active tasks, which is the most the board can hold. Archive some tasks to make room.'

const column = (name: 'To do' | 'In progress' | 'Done') => screen.findByRole('region', { name })

const refuseCreateAtLimit = () =>
  mswServer.use(
    http.post('/api/tasks', () =>
      HttpResponse.json(
        { error: { code: 'TASK_LIMIT_REACHED', message: LIMIT_MESSAGE } },
        { status: 422 },
      ),
    ),
  )

describe('active-task limit', () => {
  it('shows the limit message under quick add and keeps the typed title for a retry', async () => {
    const user = userEvent.setup()
    refuseCreateAtLimit()
    render(<App />)

    const todo = await column('To do')
    await user.click(within(todo).getByRole('button', { name: 'Add task to To do' }))
    await user.type(within(todo).getByRole('textbox', { name: 'Task title' }), 'One too many{Enter}')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(LIMIT_MESSAGE)
    expect(alert).toHaveTextContent(/archive some tasks/i)
    expect(within(todo).getByRole('textbox', { name: 'Task title' })).toHaveValue('One too many')
    expect(fakeApi.tasks()).toEqual([])
  })

  it('shows the limit message in the New task drawer and leaves the drawer open', async () => {
    const user = userEvent.setup()
    refuseCreateAtLimit()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'New task' }))
    const dialog = await screen.findByRole('dialog', { name: 'New task' })
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Also too many')
    await user.click(within(dialog).getByRole('button', { name: 'Create task' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(LIMIT_MESSAGE)
    expect(screen.getByRole('dialog', { name: 'New task' })).toBeInTheDocument()
    expect(fakeApi.tasks()).toEqual([])
  })
})
