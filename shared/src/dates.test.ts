import { describe, expect, it } from 'vitest'
import { dueLabel, occurrenceDueLabel, toCalendarDate } from './dates'

// Expected values are literals worked out from the calendar, not computed by the code under test.
// 2026-10-29 is a Thursday. The Sunday that ends its ISO week is 2026-11-01.

describe('dueLabel', () => {
  it.each([
    // [dueDate, today, text, tone]
    ['2026-10-28', '2026-10-29', 'Yesterday', 'overdue'],
    ['2026-10-29', '2026-10-29', 'Today', 'today'],
    ['2026-10-30', '2026-10-29', 'Tomorrow', 'soon'],
    ['2026-10-31', '2026-10-29', 'Sat', 'soon'],
    ['2026-11-04', '2026-10-29', 'Wed', 'soon'],
  ])('labels %s seen on %s as %j (%s)', (dueDate, today, text, tone) => {
    expect(dueLabel(dueDate, today)).toEqual({ text, tone })
  })

  it.each([
    ['2026-10-27', '2026-10-29', '2 days overdue', 'overdue'],
    ['2026-10-19', '2026-10-29', '10 days overdue', 'overdue'],
  ])('labels %s seen on %s as %j (%s)', (dueDate, today, text, tone) => {
    expect(dueLabel(dueDate, today)).toEqual({ text, tone })
  })

  it('switches from a weekday to a date at the 7-day boundary', () => {
    expect(dueLabel('2026-11-04', '2026-10-29')).toEqual({ text: 'Wed', tone: 'soon' }) // 6 days out
    expect(dueLabel('2026-11-05', '2026-10-29')).toEqual({ text: 'Nov 5', tone: 'later' }) // 7 days out
    expect(dueLabel('2026-11-06', '2026-10-29')).toEqual({ text: 'Nov 6', tone: 'later' }) // 8 days out
  })

  it('shows a date without a year for a later date in the same year', () => {
    expect(dueLabel('2026-11-12', '2026-10-29')).toEqual({ text: 'Nov 12', tone: 'later' })
  })

  it('rolls over a month boundary', () => {
    expect(dueLabel('2026-11-01', '2026-10-31')).toEqual({ text: 'Tomorrow', tone: 'soon' })
    expect(dueLabel('2026-10-31', '2026-11-01')).toEqual({ text: 'Yesterday', tone: 'overdue' })
  })

  it('rolls over a year boundary for the next-day labels', () => {
    expect(dueLabel('2027-01-01', '2026-12-31')).toEqual({ text: 'Tomorrow', tone: 'soon' })
    expect(dueLabel('2026-12-31', '2027-01-01')).toEqual({ text: 'Yesterday', tone: 'overdue' })
  })

  it('includes the year for a date in another year', () => {
    expect(dueLabel('2027-01-10', '2026-12-28')).toEqual({ text: 'Jan 10, 2027', tone: 'later' })
  })

  it('counts overdue days across a year boundary', () => {
    expect(dueLabel('2026-12-30', '2027-01-02')).toEqual({ text: '3 days overdue', tone: 'overdue' })
  })
})

describe('occurrenceDueLabel', () => {
  it.each([
    // [dueDate, today, text]
    ['2026-10-29', '2026-10-29', 'Thu, Oct 29'],
    ['2026-10-30', '2026-10-29', 'Fri, Oct 30'],
    ['2026-11-06', '2026-10-29', 'Fri, Nov 6'],
    ['2026-12-31', '2026-10-29', 'Thu, Dec 31'],
    ['2027-01-10', '2026-12-28', 'Sun, Jan 10, 2027'], // another year: the year is shown
    ['2028-02-29', '2026-10-29', 'Tue, Feb 29, 2028'], // a leap day, two years on
  ])('formats %s seen on %s as %j', (dueDate, today, text) => {
    expect(occurrenceDueLabel(dueDate, today)).toBe(text)
  })
})

describe('toCalendarDate', () => {
  it.each([
    [new Date(2026, 9, 29, 23, 30), '2026-10-29'],
    [new Date(2026, 10, 1, 0, 30), '2026-11-01'],
    [new Date(2027, 0, 1, 12, 0), '2027-01-01'],
  ])('uses the local calendar date for %s', (date, expected) => {
    expect(toCalendarDate(date)).toBe(expected)
  })
})
