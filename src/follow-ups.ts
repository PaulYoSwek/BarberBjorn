/**
 * The two mails that go out around an appointment on their own: a reminder
 * the day before and, an hour after, a "was everything all right?" with a
 * link to leave a review. Pure timing rules, shared by the edge function and
 * the tests.
 */

const HOUR = 60 * 60 * 1000

/** The reminder goes out a day ahead. */
export const REMINDER_HOURS_BEFORE = 24
/** Closer than this to the appointment a reminder no longer helps (the scheduler was down). */
export const REMINDER_LATEST_HOURS_BEFORE = 3
/** Booked this close to the reminder moment, the confirmation mail already did the job. */
export const REMINDER_MIN_HOURS_AFTER_BOOKING = 2
/** The review request goes out this long after the appointment ended. */
export const REVIEW_HOURS_AFTER = 1
/** Later than this after it was due, the moment has passed. */
export const REVIEW_WINDOW_HOURS = 6

export type FollowUpRow = {
  id: string
  email: string
  status: string
  /** UTC instant. */
  start: string
  minutes: number
  created_at: string
  reminder_sent_at: string | null
  review_sent_at: string | null
}

function usable(row: FollowUpRow): boolean {
  return row.status === 'confirmed' && row.email.trim() !== ''
}

/** A day ahead, once, and not for an appointment booked on such short notice that it was just confirmed. */
export function reminderDue(row: FollowUpRow, now: Date): boolean {
  if (!usable(row) || row.reminder_sent_at) return false
  const start = new Date(row.start).getTime()
  const made = new Date(row.created_at).getTime()
  if (Number.isNaN(start) || Number.isNaN(made)) return false
  const at = now.getTime()
  const due = start - REMINDER_HOURS_BEFORE * HOUR
  if (made > due - REMINDER_MIN_HOURS_AFTER_BOOKING * HOUR) return false
  return at >= due && at <= start - REMINDER_LATEST_HOURS_BEFORE * HOUR
}

/** An hour after the appointment ended, once, while it is still fresh. */
export function reviewDue(row: FollowUpRow, now: Date): boolean {
  if (!usable(row) || row.review_sent_at) return false
  const start = new Date(row.start).getTime()
  if (Number.isNaN(start)) return false
  const due = start + row.minutes * 60 * 1000 + REVIEW_HOURS_AFTER * HOUR
  const at = now.getTime()
  return at >= due && at <= due + REVIEW_WINDOW_HOURS * HOUR
}

/**
 * A client is asked for a review once, not after every visit: drop the rows
 * whose address was asked before, and keep one row per address in this run.
 */
export function reviewsToAsk(due: FollowUpRow[], askedBefore: Iterable<string>): FollowUpRow[] {
  const asked = new Set([...askedBefore].map((email) => email.trim().toLowerCase()))
  const list: FollowUpRow[] = []
  for (const row of due) {
    const key = row.email.trim().toLowerCase()
    if (asked.has(key)) continue
    asked.add(key)
    list.push(row)
  }
  return list
}
