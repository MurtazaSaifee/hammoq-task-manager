/**
 * Calendar-date helpers for date-only due dates (ADR-0003: `YYYY-MM-DD`, no time, no zone).
 *
 * Every date here is a calendar date string, and all arithmetic runs on whole days in UTC, so
 * the result never depends on the machine's timezone or daylight saving. Only `toCalendarDate`
 * reads the local clock, and it is the one place the app turns "now" into a calendar date.
 */

const MS_PER_DAY = 86_400_000
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

export const DUE_TONES = ['overdue', 'today', 'soon', 'later'] as const
export type DueTone = (typeof DUE_TONES)[number]

export interface DueLabel {
  text: string
  tone: DueTone
}

/** The local calendar date of `date` as `YYYY-MM-DD`. The browser's clock and zone decide the day. */
export function toCalendarDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Whole days since 1970-01-01 for a calendar date string. */
function dayNumber(calendarDate: string): number {
  const [year, month, day] = calendarDate.split('-').map(Number) as [number, number, number]
  return Date.UTC(year, month - 1, day) / MS_PER_DAY
}

/** The UTC midnight Date for a day number (see dayNumber). */
function dayFromDayNumber(day: number): Date {
  return new Date(day * MS_PER_DAY)
}

/** Whole days from `today` to `dueDate`: negative when overdue, zero when due today. */
function daysUntil(dueDate: string, today: string): number {
  return dayNumber(dueDate) - dayNumber(today)
}

/**
 * The Sunday that ends the ISO week (Monday start) containing `today`, as `YYYY-MM-DD`.
 * "This week" in the filters runs from today to this Sunday.
 */
export function endOfWeek(today: string): string {
  const weekday = dayFromDayNumber(dayNumber(today)).getUTCDay() // 0 = Sunday
  const daysToSunday = (7 - weekday) % 7
  return toCalendarDateFromDayNumber(dayNumber(today) + daysToSunday)
}

function toCalendarDateFromDayNumber(day: number): string {
  const date = dayFromDayNumber(day)
  const year = String(date.getUTCFullYear()).padStart(4, '0')
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const dayOfMonth = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${dayOfMonth}`
}

/** `calendarDate` moved by whole days. Negative counts move back. */
export function addCalendarDays(calendarDate: string, days: number): string {
  return toCalendarDateFromDayNumber(dayNumber(calendarDate) + days)
}

/**
 * `calendarDate` moved by whole months. A day that does not exist in the target month is clamped
 * to that month's last day, so Jan 31 + 1 month is Feb 28, or Feb 29 in a leap year.
 */
export function addCalendarMonths(calendarDate: string, months: number): string {
  const [year, month, day] = calendarDate.split('-').map(Number) as [number, number, number]
  const monthIndex = month - 1 + months
  const targetYear = year + Math.floor(monthIndex / 12)
  const targetMonth = ((monthIndex % 12) + 12) % 12
  // Day 0 of the following month is the last day of the target month.
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  const targetDay = Math.min(day, lastDay)
  return toCalendarDateFromDayNumber(Date.UTC(targetYear, targetMonth, targetDay) / MS_PER_DAY)
}

/**
 * Short relative label for a due date (ADR-0007, "Precision").
 *
 * - yesterday → "Yesterday", 2 or more days late → "N days overdue" (tone overdue)
 * - today → "Today" (tone today)
 * - tomorrow → "Tomorrow", 2 to 6 days ahead → short weekday such as "Fri" (tone soon)
 * - 7 or more days ahead → "Nov 12", or "Nov 12, 2027" in another year (tone later)
 */
export function dueLabel(dueDate: string, today: string): DueLabel {
  const days = daysUntil(dueDate, today)

  if (days < -1) return { text: `${-days} days overdue`, tone: 'overdue' }
  if (days === -1) return { text: 'Yesterday', tone: 'overdue' }
  if (days === 0) return { text: 'Today', tone: 'today' }
  if (days === 1) return { text: 'Tomorrow', tone: 'soon' }
  if (days <= 6) return { text: WEEKDAYS[dayFromDayNumber(dayNumber(dueDate)).getUTCDay()]!, tone: 'soon' }

  const [dueYear, dueMonth, dueDay] = dueDate.split('-').map(Number) as [number, number, number]
  const todayYear = Number(today.slice(0, 4))
  const text = `${MONTHS[dueMonth - 1]!} ${dueDay}${dueYear === todayYear ? '' : `, ${dueYear}`}`
  return { text, tone: 'later' }
}

/**
 * A due date spelled out for the "Next occurrence created" toast: weekday and short date, such as
 * "Fri, Nov 6". The year is added when the date falls in another year from `today`.
 */
export function occurrenceDueLabel(dueDate: string, today: string): string {
  const [dueYear, dueMonth, dueDay] = dueDate.split('-').map(Number) as [number, number, number]
  const weekday = WEEKDAYS[dayFromDayNumber(dayNumber(dueDate)).getUTCDay()]!
  const year = dueYear === Number(today.slice(0, 4)) ? '' : `, ${dueYear}`
  return `${weekday}, ${MONTHS[dueMonth - 1]!} ${dueDay}${year}`
}
