import { expect, test } from 'vitest'
import { calendarApp, calendarFeed, mergeBlocks, subscribeLinks } from './calendar-feed'

const info = { name: 'Bjorn’s Barber afspraken', location: 'Ferdinandstraat 21, 4571 AN Axel', dashboard: 'https://www.bjornsbarber.nl/admin', domain: 'bjornsbarber.nl' }

test('each booking becomes an event in UTC with its length, client and service', () => {
  const ics = calendarFeed(
    [
      {
        id: 'b1',
        name: 'Jan de Vries',
        email: 'jan@example.com',
        phone: '06 12345678',
        service: 'Knippen + baard',
        start: '2026-11-02T09:00:00.000Z',
        minutes: 75,
        price: '€35',
        paid: false,
      },
    ],
    info,
    new Date('2026-10-30T12:00:00Z'),
  )
  expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
  expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
  expect(ics).toContain('UID:b1@bjornsbarber.nl')
  expect(ics).toContain('DTSTART:20261102T090000Z')
  expect(ics).toContain('DTEND:20261102T101500Z')
  expect(ics).toContain('SUMMARY:Jan de Vries · Knippen + baard')
  // Commas and line breaks are escaped; the address and details stay one property each.
  expect(ics).toContain('LOCATION:Ferdinandstraat 21\\, 4571 AN Axel')
  expect(ics.replace(/\r\n /g, '')).toContain('DESCRIPTION:Knippen + baard · 75 min · €35\\nNog niet betaald\\nTelefoon: 06 12345678')
  expect(ics).toContain('X-WR-CALNAME:Bjorn’s Barber afspraken')
})

test('long lines are folded so strict calendar apps accept them', () => {
  const ics = calendarFeed(
    [{ id: 'b2', name: 'A'.repeat(120), email: '', phone: '', service: 'Baard', start: '2026-11-02T09:00:00Z', minutes: 30, price: null }],
    info,
  )
  for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
  expect(ics.replace(/\r\n /g, '')).toContain(`SUMMARY:${'A'.repeat(120)} · Baard`)
})

test('subscribe links open Google, Outlook and Apple with the feed', () => {
  const links = subscribeLinks('https://x.supabase.co/functions/v1/calendar-feed?token=abc', 'Afspraken')
  expect(links.apple).toBe('webcal://x.supabase.co/functions/v1/calendar-feed?token=abc')
  expect(links.google).toBe(
    'https://calendar.google.com/calendar/render?cid=' + encodeURIComponent('webcal://x.supabase.co/functions/v1/calendar-feed?token=abc'),
  )
  expect(links.outlook).toContain('https://outlook.live.com/calendar/0/addfromweb?url=' + encodeURIComponent('https://x.supabase.co/functions/v1/calendar-feed?token=abc'))
  expect(links.outlook).toContain('&name=Afspraken')
})

test('quarter-hours Bjorn closed become one block per stretch and reason', () => {
  const merged = mergeBlocks([
    { date: '2026-12-10', time: '12:15', reason: 'Schoonmaakster' },
    { date: '2026-12-10', time: '12:00', reason: 'Schoonmaakster' },
    { date: '2026-12-10', time: '12:30', reason: 'Schoonmaakster' },
    // A gap, then another reason right after: two more blocks.
    { date: '2026-12-10', time: '14:00', reason: '' },
    { date: '2026-12-10', time: '14:15', reason: 'Pauze' },
    // The same clock time the next day is its own block.
    { date: '2026-12-11', time: '12:00', reason: 'Schoonmaakster' },
    { date: '2026-12-12' },
  ])
  expect(merged).toEqual([
    { date: '2026-12-10', time: '12:00', minutes: 45, reason: 'Schoonmaakster' },
    { date: '2026-12-10', time: '14:00', minutes: 15, reason: '' },
    { date: '2026-12-10', time: '14:15', minutes: 15, reason: 'Pauze' },
    { date: '2026-12-11', time: '12:00', minutes: 15, reason: 'Schoonmaakster' },
    { date: '2026-12-12', minutes: 0, reason: '' },
  ])
})

test('closed times are events of their own; a day off is an all-day event', () => {
  const ics = calendarFeed([], info, new Date('2026-12-01T12:00:00Z'), [
    { id: 'block-2026-12-10-1200', title: 'Schoonmaakster', start: '2026-12-10T11:00:00.000Z', minutes: 45 },
    { id: 'block-2026-12-12-day', title: 'Dag dicht', date: '2026-12-12' },
  ])
  expect(ics).toContain('UID:block-2026-12-10-1200@bjornsbarber.nl')
  expect(ics).toContain('SUMMARY:Schoonmaakster')
  expect(ics).toContain('DTSTART:20261210T110000Z')
  expect(ics).toContain('DTEND:20261210T114500Z')
  expect(ics).toContain('DTSTART;VALUE=DATE:20261212')
  expect(ics).toContain('DTEND;VALUE=DATE:20261213')
  expect(ics).toContain('SUMMARY:Dag dicht')
  expect(ics.split('BEGIN:VEVENT').length - 1).toBe(2)
})

test('the calendar app is recognised from its user agent', () => {
  expect(calendarApp('Google-Calendar-Importer')).toBe('google')
  expect(calendarApp('Microsoft Office/16.0 (Microsoft Outlook 16.0; Pro)')).toBe('outlook')
  expect(calendarApp('Microsoft.Exchange/15.20 (CalendarSync)')).toBe('outlook')
  expect(calendarApp('iOS/18.1 (22B83) dataaccessd/1.0')).toBe('apple')
  expect(calendarApp('Mozilla/5.0 (Windows NT 10.0) Chrome/130')).toBe('other')
  expect(calendarApp('')).toBe('other')
})
