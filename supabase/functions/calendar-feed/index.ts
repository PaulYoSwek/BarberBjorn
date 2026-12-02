import { calendarApp, calendarFeed, mergeBlocks, type BlockRow, type FeedBlock, type FeedBooking } from '../../../src/calendar-feed.ts'
import { CONTACT, SITE_URL } from '../../../src/content.ts'
import { isSchemaMissing } from '../_shared/clients.ts'
import { serviceClient } from '../_shared/db.ts'
import { corsHeaders, json } from '../_shared/http.ts'
import { salonWallToUtc } from '../_shared/salon.ts'
import { calendarToken, safeEqual, validSession } from '../_shared/session.ts'

const CALENDAR_NAME = 'Bjorn’s Barber afspraken'
/** Appointments this far back stay in the calendar, so last weeks are still there to look up. */
const DAYS_BACK = 120
const PAGE = 1000

type Db = ReturnType<typeof serviceClient>

type Row = {
  id: string
  name: string
  email: string | null
  phone: string | null
  service: string
  start: string
  minutes: number | null
  price: string | null
  paid_at?: string | null
}

/** The link calendar apps subscribe to: the site's own route, which passes requests on to this function. */
async function feedUrl(): Promise<string> {
  return `${SITE_URL}/api/agenda?token=${await calendarToken()}`
}

function since(): Date {
  return new Date(Date.now() - DAYS_BACK * 24 * 60 * 60 * 1000)
}

async function bookings(db: Db): Promise<FeedBooking[]> {
  const columns = 'id, name, email, phone, service, start, minutes, price'
  const list = (extra: string) =>
    db
      .from('bookings')
      .select(extra ? `${columns}, ${extra}` : columns)
      .eq('status', 'confirmed')
      .gte('start', since().toISOString())
      .order('start')
  let listed = await list('paid_at')
  if (listed.error && isSchemaMissing(listed.error)) listed = await list('')
  if (listed.error) throw new Error(listed.error.message)
  const rows = (listed.data ?? []) as Row[]

  const named = await db.from('services').select('id, name_nl')
  const names = new Map<string, string>()
  for (const item of (named.data ?? []) as { id: string; name_nl: string | null }[]) {
    if (item.name_nl) names.set(item.id, item.name_nl)
  }

  return rows.map((row) => ({
    id: String(row.id),
    name: row.name,
    email: row.email ?? '',
    phone: row.phone ?? '',
    service: names.get(row.service) ?? row.service,
    start: new Date(String(row.start)).toISOString(),
    minutes: typeof row.minutes === 'number' && row.minutes > 0 ? row.minutes : 30,
    price: row.price,
    ...(row.paid_at === undefined ? {} : { paid: Boolean(row.paid_at) }),
  }))
}

/**
 * What Bjorn closed himself in the dashboard (the cleaner, a break, a day off),
 * one block per stretch. They belong in his own calendar as much as the bookings.
 */
async function blocks(db: Db): Promise<FeedBlock[]> {
  const from = since().toISOString().slice(0, 10)
  const rows: BlockRow[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await db
      .from('schedule_blocks')
      .select('date, time, reason')
      .gte('date', from)
      .order('date')
      .order('time')
      .range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) throw new Error(error.message)
    const batch = (data ?? []) as { date: string; time: string | null; reason: string | null }[]
    for (const row of batch) {
      rows.push({ date: String(row.date).slice(0, 10), ...(row.time ? { time: row.time } : {}), reason: row.reason ?? '' })
    }
    if (batch.length < PAGE) break
  }
  return mergeBlocks(rows).map((block): FeedBlock =>
    block.time
      ? {
          id: `block-${block.date}-${block.time.replace(':', '')}`,
          title: block.reason || 'Dicht',
          start: salonWallToUtc(`${block.date}T${block.time}:00`),
          minutes: block.minutes,
        }
      : { id: `block-${block.date}-day`, title: block.reason || 'Dag dicht', date: block.date },
  )
}

/** Remember when each calendar app last came for the feed, so the dashboard can say so. */
async function remember(db: Db, agent: string, events: number): Promise<void> {
  try {
    const saved = await db
      .from('calendar_fetches')
      .upsert({ app: calendarApp(agent), fetched_at: new Date().toISOString(), events }, { onConflict: 'app' })
    if (saved.error && !isSchemaMissing(saved.error)) console.error(saved.error.message)
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'fetch log failed')
  }
}

/** Null when the database does not keep the fetch log yet. */
async function fetches(db: Db): Promise<{ app: string; at: string; events: number }[] | null> {
  const listed = await db.from('calendar_fetches').select('app, fetched_at, events')
  if (listed.error) {
    if (isSchemaMissing(listed.error)) return null
    throw new Error(listed.error.message)
  }
  return ((listed.data ?? []) as { app: string; fetched_at: string; events: number }[]).map((row) => ({
    app: row.app,
    at: new Date(String(row.fetched_at)).toISOString(),
    events: Number(row.events) || 0,
  }))
}

/**
 * GET with the secret token: the appointments and closed times as an iCalendar
 * feed that Google Calendar, Outlook and Apple Calendar subscribe to.
 * POST from the dashboard (signed in): the feed link, what is in the feed right
 * now, and when each calendar app last fetched it.
 */
Deno.serve(async (req) => {
  try {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) })

    if (req.method === 'POST') {
      if (!(await validSession(req))) return json(req, 401, { ok: false, error: 'unauthorized' })
      const db = serviceClient()
      const [booked, closed, fetched] = await Promise.all([bookings(db), blocks(db), fetches(db)])
      return json(req, 200, {
        ok: true,
        url: await feedUrl(),
        name: CALENDAR_NAME,
        bookings: booked.length,
        blocks: closed.length,
        fetches: fetched,
      })
    }

    if (req.method === 'GET') {
      const token = new URL(req.url).searchParams.get('token') ?? ''
      if (!token || !safeEqual(token, await calendarToken())) {
        return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
      }
      const db = serviceClient()
      const [booked, closed] = await Promise.all([bookings(db), blocks(db)])
      const body = calendarFeed(
        booked,
        { name: CALENDAR_NAME, location: CONTACT.addressFull, dashboard: `${SITE_URL}/admin`, domain: 'bjornsbarber.nl' },
        new Date(),
        closed,
      )
      // The site route passes the calendar app's own user agent on in this header.
      await remember(db, req.headers.get('x-calendar-agent') ?? req.headers.get('user-agent') ?? '', booked.length + closed.length)
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': 'inline; filename="bjorns-barber.ics"',
          'Cache-Control': 'no-store',
        },
      })
    }

    return json(req, 405, { ok: false, error: 'method' })
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'unavailable')
    return new Response('Unavailable', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }
})
