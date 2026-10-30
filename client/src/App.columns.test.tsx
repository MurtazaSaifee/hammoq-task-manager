import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toCalendarDate } from '@task-manager/shared'
import { App } from './App'
import { fakeApi } from './test/msw'

// App seam for the column board (ADR-0007): due tone on finished cards, hover-only controls, and the
// phone column switcher. jsdom has no layout, so rects are stubbed where a test needs them.

const column = (name: 'To do' | 'In progress' | 'Done') => screen.findByRole('region', { name })

const yesterday = () => {
  const date = new Date()
  date.setDate(date.getDate() - 1)
  return toCalendarDate(date)
}

describe('due dates on finished tasks', () => {
  it('shows a done task due yesterday in a neutral tone, and an open one in the overdue red', async () => {
    fakeApi.seed([
      { title: 'Shipped late', status: 'done', dueDate: yesterday() },
      { title: 'Still open', status: 'todo', dueDate: yesterday() },
    ])
    render(<App />)

    const done = within(await column('Done')).getByText('Yesterday')
    expect(done).toHaveAttribute('data-tone', 'neutral')
    expect(done).not.toHaveClass('text-pc-danger')

    const open = within(await column('To do')).getByText('Yesterday')
    expect(open).toHaveAttribute('data-tone', 'overdue')
    expect(open).toHaveClass('text-pc-danger')
  })
})

describe('hover-only controls', () => {
  it('lets a card float its Archive and Delete over its corner on a device that can hover', async () => {
    fakeApi.seed([{ title: 'Buy milk', status: 'todo' }])
    render(<App />)

    const archive = await screen.findByRole('button', { name: 'Archive Buy milk' })
    const group = archive.parentElement!
    expect(group).toHaveClass('can-hover:absolute', 'can-hover:opacity-0', 'can-hover:group-hover:opacity-100')
    // Without hover (touch), the group is in flow and always visible: nothing hides it at any width.
    expect(group).not.toHaveClass('opacity-0')
    expect(group).not.toHaveClass('md:opacity-0')
  })

  it('keeps Archive all visible on every device while the Done column has cards', async () => {
    fakeApi.seed([{ title: 'Filed', status: 'done' }])
    render(<App />)

    const archiveAll = within(await column('Done')).getByRole('button', { name: 'Archive all' })
    expect(archiveAll.parentElement).not.toHaveClass('can-hover:opacity-0')
    expect(archiveAll).not.toHaveClass('can-hover:opacity-0')
  })

  it('hides Archive all while filters are active, since it would archive hidden tasks too', async () => {
    // The search hides one of the two done cards, so Archive all would also archive a hidden card.
    fakeApi.seed([
      { title: 'Filed', status: 'done' },
      { title: 'Other', status: 'done' },
    ])
    render(<App />)
    const user = userEvent.setup()

    await user.type(screen.getByRole('searchbox', { name: 'Search tasks' }), 'Filed')
    expect(await screen.findByText('1 hidden')).toBeInTheDocument()

    expect(within(await column('Done')).queryByRole('button', { name: 'Archive all' })).not.toBeInTheDocument()
  })
})

describe('phone column switcher', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** Each column is a full-width page on phones. The scroller is the parent of the columns. */
  function stubPhoneLayout(scroller: HTMLElement) {
    const rect = (left: number) =>
      ({ x: left, y: 0, left, top: 0, width: 300, height: 100, right: left + 300, bottom: 100, toJSON: () => ({}) }) as DOMRect
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const index = Array.from(document.querySelectorAll('section')).indexOf(this as HTMLElement)
      return rect(index >= 0 ? index * 300 - scroller.scrollLeft : 0)
    })
  }

  it('lists the three columns with their counts, and marks the first as in view', async () => {
    fakeApi.seed([
      { title: 'A', status: 'todo' },
      { title: 'B', status: 'todo' },
      { title: 'C', status: 'in_progress' },
    ])
    render(<App />)

    const switcher = await screen.findByRole('group', { name: 'Show column' })
    expect(switcher).toHaveClass('md:hidden')
    expect(within(switcher).getByRole('button', { name: /To do\s*2/ })).toHaveAttribute('aria-current', 'true')
    expect(within(switcher).getByRole('button', { name: /In progress\s*1/ })).not.toHaveAttribute('aria-current')
    expect(within(switcher).getByRole('button', { name: /Done\s*0/ })).toBeInTheDocument()
  })

  it('scrolls to a column when its segment is pressed', async () => {
    render(<App />)
    const user = userEvent.setup()
    const scroller = (await column('To do')).parentElement!
    stubPhoneLayout(scroller)
    scroller.scrollTo = vi.fn()

    const switcher = screen.getByRole('group', { name: 'Show column' })
    await user.click(within(switcher).getByRole('button', { name: /In progress/ }))

    expect(scroller.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ left: 300 }))
    expect(within(switcher).getByRole('button', { name: /In progress/ })).toHaveAttribute('aria-current', 'true')
  })

  it('follows the column in view as the phone scrolls', async () => {
    render(<App />)
    const scroller = (await column('To do')).parentElement!
    stubPhoneLayout(scroller)

    scroller.scrollLeft = 600
    fireEvent.scroll(scroller)

    const switcher = screen.getByRole('group', { name: 'Show column' })
    expect(within(switcher).getByRole('button', { name: /Done/ })).toHaveAttribute('aria-current', 'true')
    expect(within(switcher).getByRole('button', { name: /To do/ })).not.toHaveAttribute('aria-current')
  })

  it('hides the horizontal scrollbar of the column scroller', async () => {
    render(<App />)
    const scroller = (await column('To do')).parentElement!
    expect(scroller).toHaveClass('[scrollbar-width:none]')
  })
})
