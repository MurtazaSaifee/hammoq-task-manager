import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { compareBoardOrder } from '@task-manager/shared'
import { App } from './App'
import { fakeApi, mswServer } from './test/msw'

// App seam: the full <App/> in jsdom, talking to the MSW fake of the API contract.

const column = (name: 'To do' | 'In progress' | 'Done') => screen.findByRole('region', { name })

const titlesIn = (region: HTMLElement) =>
  within(region)
    .queryAllByRole('listitem')
    .map((item) => item.textContent?.trim())

describe('add-task buttons', () => {
  // A fine pointer that can hover hides the + until the column is hovered, unless the column is empty: an
  // empty column has nothing else to point at, so its + stays visible (ADR-0007). Styling is the only signal here.
  const addButton = (region: HTMLElement, label: string) => within(region).getByRole('button', { name: label })

  it('keeps the + of an empty column visible, and reveals the + of a column with cards on hover', async () => {
    fakeApi.seed([{ title: 'Busy', status: 'todo' }])
    render(<App />)

    const todo = await column('To do')
    const inProgress = await column('In progress')

    expect(addButton(inProgress, 'Add task to In progress')).not.toHaveClass('can-hover:opacity-0')
    expect(addButton(todo, 'Add task to To do')).toHaveClass('can-hover:opacity-0')
  })
})

describe('card status glyph', () => {
  it('shows the Done glyph on a done card and none on a to-do card, without changing the card name', async () => {
    fakeApi.seed([
      { title: 'Shipped', status: 'done' },
      { title: 'Pending', status: 'todo' },
    ])
    render(<App />)

    const done = await screen.findByRole('button', { name: /^Shipped/ })
    const todo = await screen.findByRole('button', { name: /^Pending/ })

    expect(done.querySelector('svg[aria-label="Done"]')).not.toBeNull()
    expect(todo.querySelector('svg[aria-label="Done"]')).toBeNull()
    expect(done).toHaveAccessibleName('Shipped Medium priority')
  })
})

describe('empty board', () => {
  it('shows three columns with counts of zero and a helpful empty state', async () => {
    render(<App />)

    const todo = await column('To do')
    const inProgress = await column('In progress')
    const done = await column('Done')

    expect(within(todo).getByText('0')).toBeInTheDocument()
    expect(within(inProgress).getByText('0')).toBeInTheDocument()
    expect(within(done).getByText('0')).toBeInTheDocument()

    // The board-level hint says it once. The columns stay quiet while the whole board is empty.
    expect(within(todo).queryByText(/nothing to do/i)).not.toBeInTheDocument()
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
    expect(screen.getByText(/your board is empty/i)).toBeInTheDocument()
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

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(titlesIn(todo)).toEqual([])
  })

  it('gives the typed title back when the save fails, so it can be retried', async () => {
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
    await user.type(within(todo).getByRole('textbox', { name: 'Task title' }), 'Retry me{Enter}')

    await screen.findByRole('alert')
    expect(within(todo).getByRole('textbox', { name: 'Task title' })).toHaveValue('Retry me')
    expect(titlesIn(todo)).toEqual([])
  })
})

describe('quick add feedback while saving', () => {
  it('clears the field and shows the card at the top of its column before the server answers', async () => {
    fakeApi.seed([{ title: 'Older', status: 'todo' }])
    const user = userEvent.setup()
    const release = fakeApi.holdCreates()
    render(<App />)

    const todo = await column('To do')
    await user.click(within(todo).getByRole('button', { name: 'Add task to To do' }))
    const input = within(todo).getByRole('textbox', { name: 'Task title' })
    await user.type(input, 'Fresh{Enter}')

    expect(input).toHaveValue('')
    expect(await within(todo).findByText('Fresh')).toBeInTheDocument()
    expect(titlesIn(todo)).toEqual(['Fresh', 'Older'])
    expect(fakeApi.tasks().map((t) => t.title)).toEqual(['Older'])

    release()
    await waitFor(() => expect(fakeApi.tasks().map((t) => t.title).sort()).toEqual(['Fresh', 'Older']))
    expect(titlesIn(todo)).toEqual(['Fresh', 'Older'])
  })

  it('does not send the same title twice while the first save is in flight', async () => {
    const user = userEvent.setup()
    const release = fakeApi.holdCreates()
    render(<App />)

    const todo = await column('To do')
    await user.click(within(todo).getByRole('button', { name: 'Add task to To do' }))
    const input = within(todo).getByRole('textbox', { name: 'Task title' })
    await user.type(input, 'Once{Enter}')
    await within(todo).findByText('Once')
    await user.type(input, 'Once{Enter}')
    release()

    await waitFor(() => expect(fakeApi.tasks()).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fakeApi.tasks()).toHaveLength(1)
    expect(titlesIn(todo)).toEqual(['Once'])
  })
})

describe('a card that is still being saved', () => {
  /** Adds a task to To do while the create is held, and returns the card's handle (its title button). */
  async function addWhileHeld(user: ReturnType<typeof userEvent.setup>, title: string) {
    const todo = await column('To do')
    await user.click(within(todo).getByRole('button', { name: 'Add task to To do' }))
    await user.type(within(todo).getByRole('textbox', { name: 'Task title' }), `${title}{Enter}`)
    return within(todo).findByRole('button', { name: new RegExp(`^${title}\\b`) })
  }

  it('has no Archive or Delete buttons and is marked busy until the server answers', async () => {
    const user = userEvent.setup()
    const release = fakeApi.holdCreates()
    render(<App />)

    const card = (await addWhileHeld(user, 'Fresh')).closest('li')!
    expect(card).toHaveAttribute('aria-busy', 'true')
    expect(within(card).queryByRole('button', { name: 'Archive Fresh' })).not.toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: 'Delete Fresh' })).not.toBeInTheDocument()

    release()
    await waitFor(() => expect(fakeApi.tasks()).toHaveLength(1))
    const saved = (await screen.findByRole('button', { name: 'Archive Fresh' })).closest('li')!
    expect(saved).not.toHaveAttribute('aria-busy')
    expect(within(saved).getByRole('button', { name: 'Delete Fresh' })).toBeInTheDocument()
  })

  it('cannot be picked up with the keyboard, though a saved card can', async () => {
    fakeApi.seed([{ title: 'Plan', status: 'todo' }])
    const user = userEvent.setup()
    const release = fakeApi.holdCreates()
    render(<App />)

    const saving = (await addWhileHeld(user, 'Fresh')).closest('li')!
    saving.querySelector('button')!.focus()
    await user.keyboard('[Space]')
    // A card being dragged dims (opacity-40). The card being saved must never start a drag.
    expect(saving).not.toHaveClass('opacity-40')

    // Control: a saved card does dim when picked up, so the check above can fail.
    const plan = (await screen.findByRole('button', { name: /^Plan\b/ })).closest('li')!
    await pickUp(user, 'Plan')
    await waitFor(() => expect(plan).toHaveClass('opacity-40'))
    await user.keyboard('{Escape}')
    release()
  })

  it('still opens, and the drawer says it is being saved', async () => {
    const user = userEvent.setup()
    const release = fakeApi.holdCreates()
    render(<App />)

    await user.click(await addWhileHeld(user, 'Fresh'))
    expect(await screen.findByText(/still being saved/i)).toBeInTheDocument()
    release()
  })

  describe('while dragging', () => {
    beforeAll(() => {
      const scope = globalThis as { ResizeObserver?: unknown }
      if (!scope.ResizeObserver) {
        scope.ResizeObserver = class {
          observe() {}
          unobserve() {}
          disconnect() {}
        }
      }
    })

    beforeEach(() => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return layoutRect(this)
      })
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('moves a saved card above the card that is being saved, with no conflict', async () => {
      // Seeding inserts at the top, so the board reads Plan, Ship.
      fakeApi.seed([
        { title: 'Ship', status: 'todo' },
        { title: 'Plan', status: 'todo' },
      ])
      const user = userEvent.setup()
      const release = fakeApi.holdCreates()
      render(<App />)

      const todo = await column('To do')
      await within(todo).findByText('Plan')
      await addWhileHeld(user, 'Fresh')
      await pickUp(user, 'Ship')
      await user.keyboard('[ArrowUp][Space]')

      // The move's neighbours are real tasks only: the server has never heard of the card being saved.
      await waitFor(() => expect(fakeApi.tasks().find((t) => t.title === 'Ship')).toMatchObject({ version: 1 }))
      expect(screen.queryByText(/couldn.t move the task/i)).not.toBeInTheDocument()
      release()
      await waitFor(() => expect(fakeApi.tasks()).toHaveLength(3))
    })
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

/**
 * jsdom has no layout, so every rect is zero and dnd-kit cannot tell which card is next to which.
 * This gives each column a x-band (300px apart) and stacks its cards 60px apart, in DOM order.
 */
function layoutRect(el: Element): DOMRect {
  const rect = (x: number, y: number, width: number, height: number) =>
    ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect
  const section = el.closest('section')
  if (!section) {
    // The drag overlay sits outside the columns, and dnd-kit measures it as the active card.
    // It stands in for the focused card, which stays where it was in the DOM.
    const focusedCard = document.activeElement?.closest('li')
    return focusedCard ? layoutRect(focusedCard) : rect(0, 0, 0, 0)
  }
  const x = Array.from(document.querySelectorAll('section')).indexOf(section) * 300
  const card = el.closest('li')
  if (card && section.contains(card)) {
    const index = Array.from(section.querySelectorAll('li')).indexOf(card)
    return rect(x + 10, index * 60 + 40, 280, 50)
  }
  // A column is as tall as its cards, so a card is closer to its own column than to a tall empty one.
  const cards = section.querySelectorAll('li').length
  return rect(x, 0, 280, Math.max(120, cards * 60 + 60))
}

/**
 * Picks a card up with the keyboard sensor: focus its handle and press Space. The card's name
 * starts with its title and then the priority label, so match the title as a prefix.
 */
async function pickUp(user: ReturnType<typeof userEvent.setup>, title: string) {
  const handle = await screen.findByRole('button', { name: new RegExp(`^${title}\\b`) })
  handle.focus()
  await user.keyboard('[Space]')
}

describe('moving tasks with the keyboard', () => {
  beforeAll(() => {
    // dnd-kit observes element sizes when it can. jsdom has no ResizeObserver, so stub it.
    const scope = globalThis as { ResizeObserver?: unknown }
    if (!scope.ResizeObserver) {
      scope.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    }
  })

  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return layoutRect(this)
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('moves a card to another column, and it stays there after a reload', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    const user = userEvent.setup()
    const first = render(<App />)

    await within(await column('To do')).findByText('Buy milk')
    await pickUp(user, 'Buy milk')
    await user.keyboard('[ArrowRight][Space]')

    expect(await within(await column('In progress')).findByText('Buy milk')).toBeInTheDocument()
    await waitFor(() => expect(fakeApi.tasks()[0]).toMatchObject({ status: 'in_progress', version: 1 }))
    first.unmount()

    render(<App />)
    expect(await within(await column('In progress')).findByText('Buy milk')).toBeInTheDocument()
    expect(titlesIn(await column('To do'))).toEqual([])
  })

  it('reorders a card within its column immediately without waiting for the server', async () => {
    // Seeding inserts at the top, so the board reads Second, First.
    fakeApi.seed([
      { title: 'First', status: 'todo' },
      { title: 'Second', status: 'todo' },
    ])
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    mswServer.use(
      http.post('/api/tasks/:id/move', async ({ request, params }) => {
        await gate
        const res = fakeApi.move(String(params.id), await request.json())
        return HttpResponse.json(res.body, { status: res.status })
      }),
    )
    const user = userEvent.setup()
    render(<App />)

    const todo = await column('To do')
    await within(todo).findByText('First')
    expect(titlesIn(todo)).toEqual(['Second', 'First'])

    await pickUp(user, 'First')
    await user.keyboard('[ArrowUp][Space]')

    // Before the server responds, the card is already in its dropped position (no snap-back).
    expect(titlesIn(todo)).toEqual(['First', 'Second'])

    release()
    await waitFor(() => expect(fakeApi.tasks().find((t) => t.title === 'First')?.version).toBe(1))
    expect(titlesIn(todo)).toEqual(['First', 'Second'])
  })

  it('keeps the dropped order when dragging across columns and then repositioning above the top card', async () => {
    fakeApi.seed([
      { title: 'Task A', status: 'todo' },
      { title: 'Prog 1', status: 'in_progress' },
      { title: 'Prog 2', status: 'in_progress' },
    ])
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    mswServer.use(
      http.post('/api/tasks/:id/move', async ({ request, params }) => {
        await gate
        const res = fakeApi.move(String(params.id), await request.json())
        return HttpResponse.json(res.body, { status: res.status })
      }),
    )
    const user = userEvent.setup()
    render(<App />)

    const inProgress = await column('In progress')
    await within(inProgress).findByText('Prog 2')
    const taskA = await screen.findByRole('button', { name: /^Task A\b/ })

    // Enter In progress near the bottom card (Prog 1 at y=100..150), wait for dnd-kit to measure the
    // newly mounted card in In progress, then drag up above Prog 2 (top at y=40..90) and drop.
    await user.pointer([
      { keys: '[MouseLeft>]', target: taskA, coords: { clientX: 20, clientY: 60 } },
      { coords: { clientX: 120, clientY: 60 } },
      { coords: { clientX: 330, clientY: 130 } },
    ])
    const movedCard = await within(inProgress).findByRole('button', { name: /^Task A\b/ })
    await user.pointer([
      { coords: { clientX: 330, clientY: 48 }, target: movedCard },
      { keys: '[/MouseLeft]', target: movedCard },
    ])

    // Immediately on drop, Task A is at index 0 (above Prog 2) before the server answers.
    expect(titlesIn(inProgress).map((t) => t?.replace(/Medium priority/g, '').trim())).toEqual([
      'Task A',
      'Prog 2',
      'Prog 1',
    ])

    release()
    await waitFor(() => expect(fakeApi.tasks().find((t) => t.title === 'Task A')).toMatchObject({ status: 'in_progress', version: 1 }))
    expect(titlesIn(inProgress).map((t) => t?.replace(/Medium priority/g, '').trim())).toEqual([
      'Task A',
      'Prog 2',
      'Prog 1',
    ])
  })

  it('moves a card into an empty column', async () => {
    fakeApi.seed([{ title: 'Ship it', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await within(await column('To do')).findByText('Ship it')
    await pickUp(user, 'Ship it')
    await user.keyboard('[ArrowRight][ArrowRight][Space]')

    expect(await within(await column('Done')).findByText('Ship it')).toBeInTheDocument()
    await waitFor(() => expect(fakeApi.tasks()[0]).toMatchObject({ status: 'done' }))
  })

  it('shows the card in its new column before the server answers', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    mswServer.use(
      http.post('/api/tasks/:id/move', async ({ request, params }) => {
        await gate
        const res = fakeApi.move(String(params.id), await request.json())
        return HttpResponse.json(res.body, { status: res.status })
      }),
    )
    const user = userEvent.setup()
    render(<App />)

    await within(await column('To do')).findByText('Buy milk')
    await pickUp(user, 'Buy milk')
    await user.keyboard('[ArrowRight][Space]')

    expect(await within(await column('In progress')).findByText('Buy milk')).toBeInTheDocument()
    expect(titlesIn(await column('To do'))).toEqual([])

    release()
    await waitFor(() => expect(fakeApi.tasks()[0]).toMatchObject({ status: 'in_progress', version: 1 }))
  })

  it('undoes the move and shows a toast when the server fails', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    mswServer.use(
      http.post('/api/tasks/:id/move', () =>
        HttpResponse.json(
          { error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } },
          { status: 500 },
        ),
      ),
    )
    const user = userEvent.setup()
    render(<App />)

    await within(await column('To do')).findByText('Buy milk')
    await pickUp(user, 'Buy milk')
    await user.keyboard('[ArrowRight][Space]')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't move the task. Your change was undone.",
    )
    await waitFor(async () => expect(titlesIn(await column('To do'))).toEqual(['Buy milk']))
    expect(titlesIn(await column('In progress'))).toEqual([])
    expect(fakeApi.tasks()[0]).toMatchObject({ status: 'todo', version: 0 })
  })

  it('highlights the column the card is over while it is dragged', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await within(await column('To do')).findByText('Buy milk')
    await pickUp(user, 'Buy milk')
    await user.keyboard('[ArrowRight]')

    expect(await column('In progress')).toHaveAttribute('data-drop-target', 'true')
    expect(await column('To do')).not.toHaveAttribute('data-drop-target', 'true')
    await user.keyboard('[Escape]')
  })

  it('cancels a move on Escape and sends nothing', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    const user = userEvent.setup()
    render(<App />)

    await within(await column('To do')).findByText('Buy milk')
    await pickUp(user, 'Buy milk')
    await user.keyboard('[ArrowRight][Escape]')

    expect(titlesIn(await column('To do'))).toEqual(['Buy milk'])
    expect(titlesIn(await column('In progress'))).toEqual([])
    expect(fakeApi.tasks()[0]).toMatchObject({ status: 'todo', version: 0 })
  })

  it('drags a card to another column with the mouse: the card shows there before the drop, and the move persists', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    mswServer.use(
      http.post('/api/tasks/:id/move', async ({ request, params }) => {
        await gate
        const res = fakeApi.move(String(params.id), await request.json())
        return HttpResponse.json(res.body, { status: res.status })
      }),
    )
    const user = userEvent.setup()
    render(<App />)

    const handle = await screen.findByRole('button', { name: /^Buy milk\b/ })
    await user.pointer([
      { keys: '[MouseLeft>]', target: handle, coords: { clientX: 20, clientY: 60 } },
      { coords: { clientX: 120, clientY: 60 } },
      { coords: { clientX: 330, clientY: 60 } },
    ])

    // While the pointer is still down, the preview has already moved the card into In progress.
    expect(await within(await column('In progress')).findByText('Buy milk')).toBeInTheDocument()
    expect(titlesIn(await column('To do'))).toEqual([])

    // The card has moved to another column, so its element is new: release over the element it is now.
    await user.pointer({ keys: '[/MouseLeft]', target: await screen.findByRole('button', { name: /^Buy milk\b/ }) })
    // The server has not answered yet, so the card stays where the drop put it.
    expect(within(await column('In progress')).getByText('Buy milk')).toBeInTheDocument()

    release()
    await waitFor(() => expect(fakeApi.tasks()[0]).toMatchObject({ status: 'in_progress', version: 1 }))
    expect(titlesIn(await column('In progress'))).toEqual(['Buy milk'])
  })

  it('takes neighbours from the full column when a filter hides some cards', async () => {
    // Seeding puts each task on top, so To do reads: Pay rent (hidden by the search), Buy milk, Ship milk.
    fakeApi.seed([
      { title: 'Ship milk', status: 'todo' },
      { title: 'Buy milk', status: 'todo' },
      { title: 'Pay rent', status: 'todo' },
    ])
    const user = userEvent.setup()
    render(<App />)

    await within(await column('To do')).findByText('Buy milk')
    await user.type(screen.getByRole('searchbox', { name: 'Search tasks' }), 'milk')
    expect(await screen.findByText('1 hidden')).toBeInTheDocument()

    // Drag Ship milk up onto Buy milk. Its true previous neighbour is Pay rent, which is hidden.
    await pickUp(user, 'Ship milk')
    await user.keyboard('[ArrowUp][Space]')

    await waitFor(() => expect(fakeApi.tasks().find((t) => t.title === 'Ship milk')).toMatchObject({ status: 'todo', version: 1 }))
    const todoOrder = fakeApi
      .tasks()
      .filter((t) => t.status === 'todo')
      .sort(compareBoardOrder)
      .map((t) => t.title)
    expect(todoOrder).toEqual(['Pay rent', 'Ship milk', 'Buy milk'])
  })
})
