import { addCalendarDays, addCalendarMonths } from './dates'
import type { Recurrence } from './task'

/**
 * The due date of the next occurrence of a recurring task (ADR-0003). The date moves forward from
 * the completed occurrence's due date, not from the day it was completed. Monthly recurrence
 * clamps to the end of a shorter month, so Jan 31 becomes Feb 28 (or Feb 29 in a leap year).
 */
export function nextDueDate(dueDate: string, recurrence: Recurrence): string {
  switch (recurrence.frequency) {
    case 'daily':
      return addCalendarDays(dueDate, recurrence.interval)
    case 'weekly':
      return addCalendarDays(dueDate, 7 * recurrence.interval)
    case 'monthly':
      return addCalendarMonths(dueDate, recurrence.interval)
  }
}
