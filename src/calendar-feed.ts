/**
 * The booked appointments as an iCalendar feed, for Google Calendar, Outlook
 * and Apple Calendar to subscribe to. Pure text building, shared by the edge
 * function and the tests.
 */

export type FeedBooking = {
  id: string
  name: string
  email: string
  phone: string
  /** The service as Bjorn named it. */
  service: string
  /** UTC instant, ISO 8601. */
  start: string
  minutes: number
  price: string | null
  /** Undefined when payment is not tracked. */
  paid?: boolean
}

/** A time Bjorn closed himself in the dashboard: the cleaner, a break, a day off. */
export type FeedBlock = {
  id: string
  title: string
} & (
  | { /** UTC instant, ISO 8601. */ start: string; minutes: number }
  | { /** A whole day, yyyy-mm-dd. */ date: string }
)

export type BlockRow = { date: string; time?: string; reason?: string }
export type MergedBlock = { date: string; time?: string; minutes: number; reason: string }

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

/**
 * The dashboard stores a closed time per quarter-hour. A calendar wants one
 * block per stretch: neighbouring quarter-hours with the same reason become one.
 * Whole days stay whole days.
 */
export function mergeBlocks(rows: BlockRow[], slot = 15): MergedBlock[] {
  const merged: MergedBlock[] = []
  const sorted = rows
    .map((row) => ({ date: row.date.slice(0, 10), time: row.time ? row.time.slice(0, 5) : undefined, reason: (row.reason ?? '').trim() }))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))
  for (const row of sorted) {
    if (!row.time) {
      merged.push({ date: row.date, minutes: 0, reason: row.reason })
      continue
    }
    const last = merged[merged.length - 1]
    if (last && last.time && last.date === row.date && last.reason === row.reason && minutesOf(last.time) + last.minutes === minutesOf(row.time)) {
      last.minutes += slot
    } else {
      merged.push({ date: row.date, time: row.time, minutes: slot, reason: row.reason })
    }
  }
  return merged
}

export type FeedInfo = {
  name: string
  location: string
  dashboard: string
  /** Domain for the event ids, so they stay unique across calendars. */
  domain: string
}

/** iCalendar text: backslash, semicolon, comma and line breaks are escaped. */
function text(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

/** 2026-10-30T09:15:00.000Z → 20261030T091500Z */
function stamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}

/** Lines longer than 75 octets continue on the next line after a space (RFC 5545). */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line)
  if (bytes.length <= 75) return line
  const parts: string[] = []
  let current = ''
  let size = 0
  for (const char of line) {
    const length = new TextEncoder().encode(char).length
    const limit = parts.length === 0 ? 75 : 74
    if (size + length > limit) {
      parts.push(current)
      current = ''
      size = 0
    }
    current += char
    size += length
  }
  parts.push(current)
  return parts.join('\r\n ')
}

export function calendarFeed(bookings: FeedBooking[], info: FeedInfo, now = new Date(), blocks: FeedBlock[] = []): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${info.domain}//Afspraken//NL`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${text(info.name)}`,
    'X-WR-TIMEZONE:Europe/Amsterdam',
    // A hint to refresh hourly; Google and Outlook pick their own pace.
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ]
  const created = stamp(now)
  for (const booking of bookings) {
    const start = new Date(booking.start)
    if (Number.isNaN(start.getTime())) continue
    const end = new Date(start.getTime() + booking.minutes * 60_000)
    const details = [
      `${booking.service} · ${booking.minutes} min${booking.price ? ` · ${booking.price}` : ''}`,
      booking.paid === true ? 'Betaald' : booking.paid === false ? 'Nog niet betaald' : '',
      booking.phone ? `Telefoon: ${booking.phone}` : '',
      booking.email ? `E-mail: ${booking.email}` : '',
      `Dashboard: ${info.dashboard}`,
    ].filter(Boolean)
    lines.push(
      'BEGIN:VEVENT',
      `UID:${booking.id}@${info.domain}`,
      `DTSTAMP:${created}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${text(`${booking.name} · ${booking.service}`)}`,
      `DESCRIPTION:${text(details.join('\n'))}`,
      `LOCATION:${text(info.location)}`,
      'STATUS:CONFIRMED',
      'TRANSP:OPAQUE',
      'END:VEVENT',
    )
  }
  for (const block of blocks) {
    const head = ['BEGIN:VEVENT', `UID:${block.id}@${info.domain}`, `DTSTAMP:${created}`]
    if ('date' in block) {
      const day = new Date(`${block.date}T12:00:00Z`)
      if (Number.isNaN(day.getTime())) continue
      const next = new Date(day.getTime() + 24 * 60 * 60_000)
      const plain = (date: Date) => date.toISOString().slice(0, 10).replace(/-/g, '')
      head.push(`DTSTART;VALUE=DATE:${plain(day)}`, `DTEND;VALUE=DATE:${plain(next)}`)
    } else {
      const start = new Date(block.start)
      if (Number.isNaN(start.getTime())) continue
      head.push(`DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + block.minutes * 60_000))}`)
    }
    lines.push(
      ...head,
      `SUMMARY:${text(block.title)}`,
      `DESCRIPTION:${text(['Zelf dichtgezet in het dashboard.', `Dashboard: ${info.dashboard}`].join('\n'))}`,
      `LOCATION:${text(info.location)}`,
      'STATUS:CONFIRMED',
      'TRANSP:OPAQUE',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

/** Which calendar is fetching the feed, from its user agent; "other" covers browsers and tests. */
export function calendarApp(agent: string): 'google' | 'outlook' | 'apple' | 'other' {
  if (/Google-Calendar-Importer/i.test(agent)) return 'google'
  if (/Microsoft|Outlook|Exchange/i.test(agent)) return 'outlook'
  if (/dataaccessd|CalendarAgent|iOS\/|iPhone|iPad|macOS|Mac OS X.*CalendarAgent/i.test(agent)) return 'apple'
  return 'other'
}

/** Links that open the subscribe screen of each calendar app for a feed URL. */
export function subscribeLinks(url: string, name: string) {
  const webcal = url.replace(/^https?:\/\//, 'webcal://')
  return {
    google: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`,
    outlook: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name)}`,
    apple: webcal,
  }
}
