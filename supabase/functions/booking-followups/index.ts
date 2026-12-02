import { reminderDue, reviewDue, reviewsToAsk, type FollowUpRow } from '../../../src/follow-ups.ts'
import { serviceClient } from '../_shared/db.ts'
import { json, servePost } from '../_shared/http.ts'
import { sendBookingMail } from '../_shared/notify.ts'

type Row = FollowUpRow & { name: string; service: string; lang: string | null }
type Db = ReturnType<typeof serviceClient>

const HOUR = 60 * 60 * 1000

/**
 * Take the mail for this run: only the caller that flips the stamp from empty
 * sends it, so two runs at once never mail a client twice.
 */
async function claim(db: Db, id: string, column: 'reminder_sent_at' | 'review_sent_at'): Promise<boolean> {
  const taken = await db.from('bookings').update({ [column]: new Date().toISOString() }).eq('id', id).is(column, null).select('id')
  if (taken.error) throw new Error(taken.error.message)
  return (taken.data ?? []).length > 0
}

async function release(db: Db, id: string, column: 'reminder_sent_at' | 'review_sent_at'): Promise<void> {
  const undone = await db.from('bookings').update({ [column]: null }).eq('id', id)
  if (undone.error) console.error(undone.error.message)
}

async function send(db: Db, row: Row, key: 'reminder' | 'review', column: 'reminder_sent_at' | 'review_sent_at'): Promise<boolean> {
  if (!(await claim(db, row.id, column))) return false
  try {
    const result = await sendBookingMail(
      db,
      { id: row.id, email: row.email.trim(), name: row.name, service: row.service, start: row.start, lang: row.lang ?? 'nl' },
      key,
      undefined,
      { keepMailFlag: true },
    )
    // Not sent: free it, so the next run tries again while it is still due.
    if (!result.sent) await release(db, row.id, column)
    return result.sent
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'follow-up failed')
    await release(db, row.id, column)
    return false
  }
}

/**
 * Runs every ten minutes from the database scheduler. Sends what is due and
 * nothing else, so calling it more often, or from outside, changes nothing:
 * every mail goes out once.
 */
servePost(async (req) => {
  const db = serviceClient()
  const now = new Date()
  // Everything that could be due: from a day back (reviews) to a day and a bit ahead (reminders).
  const listed = await db
    .from('bookings')
    .select('id, name, email, service, start, minutes, status, lang, created_at, reminder_sent_at, review_sent_at')
    .eq('status', 'confirmed')
    .gte('start', new Date(now.getTime() - 24 * HOUR).toISOString())
    .lte('start', new Date(now.getTime() + 25 * HOUR).toISOString())
  if (listed.error) throw new Error(listed.error.message)
  const rows = ((listed.data ?? []) as Row[]).map((row) => ({
    ...row,
    email: row.email ?? '',
    start: new Date(String(row.start)).toISOString(),
    minutes: typeof row.minutes === 'number' && row.minutes > 0 ? row.minutes : 30,
  }))

  let reminders = 0
  for (const row of rows.filter((item) => reminderDue(item, now))) {
    if (await send(db, row, 'reminder', 'reminder_sent_at')) reminders += 1
  }

  let reviews = 0
  const dueReviews = rows.filter((item) => reviewDue(item, now))
  if (dueReviews.length > 0) {
    const before = await db.from('bookings').select('email').not('review_sent_at', 'is', null)
    if (before.error) throw new Error(before.error.message)
    const asked = ((before.data ?? []) as { email: string | null }[]).map((item) => item.email ?? '')
    for (const row of reviewsToAsk(dueReviews, asked) as Row[]) {
      if (await send(db, row, 'review', 'review_sent_at')) reviews += 1
    }
  }

  return json(req, 200, { ok: true, reminders, reviews })
})
