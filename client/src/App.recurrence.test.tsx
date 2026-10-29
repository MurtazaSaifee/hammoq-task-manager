import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { occurrenceDueLabel, toCalendarDate } from '@task-manager/shared'
import { App } from './App'
import { fakeApi } from './test/msw'

// App seam for recurrence (ticket 04): the full <App/> in jsdom, talking to the MSW fake.
// Dates come from the real clock, so the labels do not depend on when the suite runs: a daily task
// due today has its next occurrence due tomorrow, and the toast spells that date out.

/** The toast for an occurrence due tomorrow: weekday and short date, as the app words it. */
function tomorrowToast(): string {
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  return `Next occurrence created, due ${occurrenceDueLabel(toCalendarDate(tomorrow), toCalendarDate(new Date()))}`
}

const column = (name: 'To do' | 'In progress' | 'Done') => screen.findByRole('region', { name })

const card = (title: string) => screen.findByRole('button', { name: new RegExp(`^${title}\\b`) })

const drawer = (name: 'New task' | 'Edit task') => screen.findByRole('dialog', { name })

/**
 * jsdom has no layout, so every rect is zero and dnd-kit cannot tell which card is next to which.
 * This gives each column a x-band (300px apart) and stacks its cards 60px apart, in DOM order.
 */
function layoutRect(el: Element): DOMRect {
  const rect = (x: number, y: number, width: number, height: number) =>
    ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect
  const section = el.closest('section')
  if (!section) {
    const focusedCard = document.activeElement?.closest('li')
    return focusedCard ? layoutRect(focusedCard) : rect(0, 0, 0, 0)
  }
  const x = Array.from(document.querySelectorAll('section')).indexOf(section) * 300
  const cardEl = el.closest('li')
  if (cardEl && section.contains(cardEl)) {
    const index = Array.from(section.querySelectorAll('li')).indexOf(cardEl)
    return rect(x + 10, index * 60 + 40, 280, 50)
  }
  const cards = section.querySelectorAll('li').length
  return rect(x, 0, 280, Math.max(120, cards * 60 + 60))
}

/** Picks a card up with the keyboard sensor: focus its handle and press Space. */
async function pickUp(user: ReturnType<typeof userEvent.setup>, title: string) {
  const handle = await card(title)
  handle.focus()
  await user.keyboard('[Space]')
}

describe('completing a recurring task in the drawer', () => {
  it('shows the toast, puts the next occurrence at the top of To do and keeps the completed task in Done', async () => {
    const today = toCalendarDate(new Date())
    fakeApi.seed([
      { title: 'Existing todo', status: 'todo' },
      { title: 'Water plants', status: 'in_progress', dueDate: today, recurrence: { frequency: 'daily', interval: 1 } },
    ])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await card('Water plants'))
    const dialog = await drawer('Edit task')
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText(tomorrowToast())).toBeInTheDocument()
    const todo = await column('To do')
    expect(await within(todo).findByRole('button', { name: /^Water plants\b/ })).toBeInTheDocument()
    // The new occurrence is above the task that was already in To do.
    const cards = within(todo).getAllByRole('listitem')
    expect(cards[0]!.textContent).toMatch(/^Water plants/)
    expect(cards[1]!.textContent).toMatch(/^Existing todo/)
    expect(within(await column('Done')).getByRole('button', { name: /^Water plants\b/ })).toBeInTheDocument()
  })
})

describe('completing a recurring task by dragging it to Done', () => {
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

  it('shows the toast and the next occurrence in To do', async () => {
    const today = toCalendarDate(new Date())
    fakeApi.seed([{ title: 'Water plants', status: 'in_progress', dueDate: today, recurrence: { frequency: 'daily', interval: 1 } }])
    const user = userEvent.setup()
    render(<App />)

    await pickUp(user, 'Water plants')
    await user.keyboard('[ArrowRight][Space]')

    expect(await screen.findByText(tomorrowToast())).toBeInTheDocument()
    expect(await within(await column('To do')).findByRole('button', { name: /^Water plants\b/ })).toBeInTheDocument()
    expect(within(await column('Done')).getByRole('button', { name: /^Water plants\b/ })).toBeInTheDocument()
  })
})

describe('the Repeat row in the drawer', () => {
  it('is disabled until there is a due date, and saves the repeat with the task', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'New task' }))
    const dialog = await drawer('New task')
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Water plants')

    expect(within(dialog).getByRole('combobox', { name: 'Repeat' })).toBeDisabled()
    expect(within(dialog).getByText(/set a due date to repeat/i)).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText('Due date'), '2026-11-02')
    expect(within(dialog).getByRole('combobox', { name: 'Repeat' })).toBeEnabled()
    expect(within(dialog).queryByText(/set a due date to repeat/i)).not.toBeInTheDocument()

    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Repeat' }), 'weekly')
    const every = within(dialog).getByRole('spinbutton', { name: 'Repeat every' })
    await user.clear(every)
    await user.type(every, '2')
    await user.click(within(dialog).getByRole('button', { name: 'Create task' }))

    expect(await within(await column('To do')).findByRole('button', { name: /^Water plants\b/ })).toBeInTheDocument()
    expect(fakeApi.tasks()).toEqual([
      expect.objectContaining({
        title: 'Water plants',
        dueDate: '2026-11-02',
        recurrence: { frequency: 'weekly', interval: 2 },
      }),
    ])
  })

  it('clears the repeat when the due date is cleared', async () => {
    fakeApi.seed([
      { title: 'Water plants', status: 'todo', dueDate: '2026-11-02', recurrence: { frequency: 'monthly', interval: 1 } },
    ])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await card('Water plants'))
    const dialog = await drawer('Edit task')
    expect(within(dialog).getByRole('combobox', { name: 'Repeat' })).toHaveValue('monthly')

    await user.click(within(dialog).getByRole('button', { name: 'Clear' }))

    expect(within(dialog).getByRole('combobox', { name: 'Repeat' })).toHaveValue('none')
    expect(within(dialog).getByRole('combobox', { name: 'Repeat' })).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(fakeApi.tasks()[0]).toMatchObject({ dueDate: null, recurrence: null })
  })

  it('does not save an interval outside 1 to 365', async () => {
    fakeApi.seed([
      { title: 'Water plants', status: 'todo', dueDate: '2026-11-02', recurrence: { frequency: 'daily', interval: 1 } },
    ])
    const user = userEvent.setup()
    render(<App />)

    await user.click(await card('Water plants'))
    const dialog = await drawer('Edit task')
    const every = within(dialog).getByRole('spinbutton', { name: 'Repeat every' })
    await user.clear(every)
    await user.type(every, '0')

    expect(within(dialog).getByRole('button', { name: 'Save changes' })).toBeDisabled()
    expect(within(dialog).getByText(/whole number from 1 to 365/i)).toBeInTheDocument()
  })
})

describe('repeat icon on cards', () => {
  it('marks a repeating card with a repeat icon, and leaves other cards unmarked', async () => {
    fakeApi.seed([
      { title: 'Water plants', status: 'todo', dueDate: '2026-11-02', recurrence: { frequency: 'monthly', interval: 1 } },
      { title: 'Buy milk', status: 'todo' },
    ])
    render(<App />)

    const todo = await column('To do')
    const water = await within(todo).findByRole('button', { name: /^Water plants\b/ })
    expect(within(water).getByRole('img', { name: 'Repeats' })).toBeInTheDocument()
    const milk = within(todo).getByRole('button', { name: /^Buy milk\b/ })
    expect(within(milk).queryByRole('img', { name: 'Repeats' })).not.toBeInTheDocument()
  })
})
