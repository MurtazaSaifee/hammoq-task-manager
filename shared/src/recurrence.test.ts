import { describe, expect, it } from 'vitest'
import { nextDueDate } from './recurrence'
import type { Recurrence } from './task'

// Expected dates are literals worked out by hand from the calendar, never recomputed in the test.
const every = (frequency: Recurrence['frequency'], interval = 1): Recurrence => ({ frequency, interval })

describe('nextDueDate: daily', () => {
  it.each([
    ['2026-10-29', 1, '2026-10-30'],
    ['2026-10-29', 3, '2026-11-01'],
    ['2026-10-31', 1, '2026-11-01'],
    ['2026-02-28', 1, '2026-03-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2026-10-29', 365, '2027-10-29'],
  ])('from %s every %i day(s) is %s', (dueDate, interval, expected) => {
    expect(nextDueDate(dueDate, every('daily', interval))).toBe(expected)
  })
})

describe('nextDueDate: weekly', () => {
  it.each([
    ['2026-10-29', 1, '2026-11-05'],
    ['2026-10-29', 2, '2026-11-12'],
    ['2026-12-28', 1, '2027-01-04'],
    ['2028-02-24', 1, '2028-03-02'],
    ['2026-10-29', 52, '2027-10-28'],
  ])('from %s every %i week(s) is %s', (dueDate, interval, expected) => {
    expect(nextDueDate(dueDate, every('weekly', interval))).toBe(expected)
  })
})

describe('nextDueDate: monthly', () => {
  it.each([
    ['2026-10-29', 1, '2026-11-29'],
    ['2026-10-29', 3, '2027-01-29'],
    ['2026-12-15', 1, '2027-01-15'],
    ['2026-12-01', 12, '2027-12-01'],
  ])('from %s every %i month(s) is %s', (dueDate, interval, expected) => {
    expect(nextDueDate(dueDate, every('monthly', interval))).toBe(expected)
  })

  it.each([
    // Jan 31 in a non-leap year: February has 28 days.
    ['2026-01-31', 1, '2026-02-28'],
    // Jan 31 in a leap year: February has 29 days.
    ['2028-01-31', 1, '2028-02-29'],
    // A 31st moved into a 30-day month.
    ['2026-08-31', 1, '2026-09-30'],
    // Interval 2 from Jan 31 lands in March, which has 31 days, so no clamp.
    ['2026-01-31', 2, '2026-03-31'],
    // Interval 1 from Nov 30 into the year after a non-leap February.
    ['2026-11-30', 3, '2027-02-28'],
    // Feb 29 plus a year: the following February is not a leap year.
    ['2028-02-29', 12, '2029-02-28'],
  ])('clamps the day of month: from %s every %i month(s) is %s', (dueDate, interval, expected) => {
    expect(nextDueDate(dueDate, every('monthly', interval))).toBe(expected)
  })

  it('rolls over the year when the month passes December', () => {
    expect(nextDueDate('2026-11-15', every('monthly', 2))).toBe('2027-01-15')
  })
})
