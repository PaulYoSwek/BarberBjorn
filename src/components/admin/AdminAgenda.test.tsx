import { render, screen, within, fireEvent, act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { weekHoursFromDays } from '../../planning'
import { defaultSchedule, type Weekday } from '../../schedule'
import { AdminPage } from '../../pages/AdminPage'
import { AdminShell } from './AdminShell'
import { DEMO_INBOX, DEMO_SCHEDULE } from './demo'

const { adminWrite, adminBook, loadPublicSchedule, loadInbox, loadAdminBlocks, loadCalendarLink } = vi.hoisted(() => ({
  loadCalendarLink: vi.fn(),
  adminWrite: vi.fn(),
  adminBook: vi.fn(),
  loadPublicSchedule: vi.fn(),
  loadInbox: vi.fn(),
  loadAdminBlocks: vi.fn(),
}))

vi.mock('../../planning-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../planning-api')>()
  return {
    ...actual,
    adminWrite,
    adminBook,
    loadPublicSchedule,
    loadInbox,
    loadAdminBlocks,
    loadCalendarLink,
  }
})

const weekdays: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const PAGE = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11']

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  adminWrite.mockReset()
  adminWrite.mockResolvedValue({ ok: true })
  adminBook.mockReset()
  adminBook.mockResolvedValue({ ok: true, sent: true })
  loadPublicSchedule.mockReset()
  loadPublicSchedule.mockResolvedValue(DEMO_SCHEDULE)
  loadInbox.mockReset()
  loadInbox.mockResolvedValue(DEMO_INBOX)
  loadAdminBlocks.mockReset()
  loadAdminBlocks.mockRejectedValue(new Error('offline'))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T08:00:00'))
})

afterEach(() => {
  vi.useRealTimers()
})

async function openAdmin() {
  sessionStorage.setItem('barber-admin', '1')
  render(<AdminPage />)
  await screen.findByRole('button', { name: 'Kopieer naar aankomende weken' })
}

async function openReady() {
  await openAdmin()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Kopieer naar aankomende weken' })).toBeEnabled())
}

test('a stored session shows the week and a 12:00 chip writes that block', async () => {
  await openAdmin()
  expect(screen.getByRole('button', { name: /di 6 okt 09:00 vrij/ })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'ma 5 okt 12:00 vrij' }))
  expect(adminWrite).toHaveBeenCalledWith({
    type: 'blocks',
    date: '2026-10-05',
    time: '12:00',
    on: true,
    reason: '',
    color: '',
  })
  expect(screen.getByRole('button', { name: 'ma 5 okt 12:00 dicht' })).toHaveAttribute('aria-pressed', 'true')
})

test('15:00 and the last quarter 17:45 can be closed on their own', async () => {
  await openAdmin()
  await userEvent.click(screen.getByRole('button', { name: 'ma 5 okt 15:00 vrij' }))
  expect(adminWrite).toHaveBeenCalledWith({
    type: 'blocks',
    date: '2026-10-05',
    time: '15:00',
    on: true,
    reason: '',
    color: '',
  })
  expect(screen.queryByRole('button', { name: 'ma 5 okt 18:00 vrij' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'ma 5 okt 17:45 vrij' }))
  expect(adminWrite).toHaveBeenCalledWith({
    type: 'blocks',
    date: '2026-10-05',
    time: '17:45',
    on: true,
    reason: '',
    color: '',
  })
})

test('a booked slot shows the client and does not write a block', async () => {
  await openAdmin()
  const slot = await screen.findByRole('button', { name: 'ma 5 okt 10:00 geboekt Jan de Vries' })
  await userEvent.click(slot)
  expect(adminWrite).not.toHaveBeenCalled()
  const dialog = screen.getByRole('dialog', { name: 'Boeking' })
  expect(dialog).toHaveTextContent('Jan de Vries')
  expect(dialog).toHaveTextContent('jan@example.com')
  expect(dialog).toHaveTextContent('06 12345678')
  expect(dialog).toHaveTextContent('Knippen · 45 min')
  await userEvent.click(screen.getByRole('button', { name: 'Sluiten' }))
  expect(screen.queryByRole('dialog', { name: 'Boeking' })).not.toBeInTheDocument()
})

test('an empty inbox shows no clients and no fake bookings', async () => {
  loadInbox.mockResolvedValue([])
  loadPublicSchedule.mockResolvedValue(defaultSchedule)
  await openReady()
  expect(screen.queryByRole('button', { name: /geboekt/ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'ma 5 okt 10:00 vrij' })).toBeInTheDocument()
})

test('a late schedule load keeps a 12:00 block written this session', async () => {
  let resolveLoad: (schedule: typeof defaultSchedule) => void = () => {}
  loadPublicSchedule.mockReturnValue(
    new Promise((resolve) => {
      resolveLoad = resolve
    }),
  )
  await openAdmin()
  const chip = screen.getByRole('button', { name: 'ma 5 okt 12:00 vrij' })
  await userEvent.click(chip)
  expect(adminWrite).toHaveBeenCalledWith({
    type: 'blocks',
    date: '2026-10-05',
    time: '12:00',
    on: true,
    reason: '',
    color: '',
  })
  expect(chip).toHaveAttribute('aria-pressed', 'true')
  await act(async () => {
    resolveLoad({ ...DEMO_SCHEDULE, blocks: [] })
  })
  expect(screen.getByRole('button', { name: 'ma 5 okt 12:00 dicht' })).toHaveAttribute('aria-pressed', 'true')
})

function editedWeek(open = '10:00') {
  return weekHoursFromDays(
    weekdays.map((weekday) => ({
      weekday,
      hours: weekday === 'mon' ? { open, close: '18:00' } : defaultSchedule.week[weekday],
    })),
  )
}

test('Toepassen stays disabled until the schedule load resolves', async () => {
  let resolveLoad: (schedule: typeof defaultSchedule) => void = () => {}
  loadPublicSchedule.mockReturnValue(
    new Promise((resolve) => {
      resolveLoad = resolve
    }),
  )
  await openAdmin()
  const apply = screen.getByRole('button', { name: 'Kopieer naar aankomende weken' })
  expect(apply).toBeDisabled()
  expect(screen.getByText('Agenda laden…')).toBeInTheDocument()
  await act(async () => {
    resolveLoad(DEMO_SCHEDULE)
  })
  expect(apply).toBeEnabled()
  expect(screen.queryByText('Agenda laden…')).not.toBeInTheDocument()
})

test('hour edits before the schedule loads yield to the loaded weekday hours', async () => {
  let resolveLoad: (schedule: typeof defaultSchedule) => void = () => {}
  loadPublicSchedule.mockReturnValue(
    new Promise((resolve) => {
      resolveLoad = resolve
    }),
  )
  await openAdmin()
  const open = screen.getByLabelText('Open')
  const close = screen.getByLabelText('Sluit')
  const shut = screen.getByRole('button', { name: 'ma 5 okt hele dag dicht' })
  expect(open).toBeDisabled()
  expect(close).toBeDisabled()
  expect(shut).toBeDisabled()
  fireEvent.change(open, { target: { value: '10:00' } })
  await userEvent.click(shut)
  const loaded = {
    ...DEMO_SCHEDULE,
    week: {
      ...defaultSchedule.week,
      mon: { open: '11:00', close: '17:00' },
    },
  }
  await act(async () => {
    resolveLoad(loaded)
  })
  expect(screen.getByLabelText('Open')).toHaveValue('11:00')
  expect(screen.getByLabelText('Sluit')).toHaveValue('17:00')
  expect(screen.getByRole('button', { name: 'ma 5 okt hele dag dicht' })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByRole('button', { name: /ma 5 okt 11:00–17:00/ })).toHaveTextContent(/11:00.17:00/)
  await userEvent.click(screen.getByRole('button', { name: 'Kopieer naar aankomende weken' }))
  expect(adminWrite).toHaveBeenCalledWith({ type: 'week', week: loaded.week, clearDates: PAGE })
})

test('loaded one-off hours show on that date only', async () => {
  loadPublicSchedule.mockResolvedValue({
    ...DEMO_SCHEDULE,
    exceptions: { '2026-10-06': { open: '12:00', close: '16:00' }, '2026-10-13': { closed: true } },
  })
  await openReady()
  expect(screen.getByRole('button', { name: /di 6 okt 12:00–16:00/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'di 6 okt 09:00 vrij' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByRole('button', { name: /di 13 okt dicht/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /wo 14 okt 09:00–18:00/ })).toBeInTheDocument()
})

test('a failed schedule load keeps Toepassen disabled and shows an error', async () => {
  loadPublicSchedule.mockRejectedValue(new Error('offline'))
  await openAdmin()
  expect(await screen.findByRole('alert')).toHaveTextContent('Agenda laden mislukt.')
  expect(screen.getByRole('button', { name: 'Kopieer naar aankomende weken' })).toBeDisabled()
})

test('hour edits apply to every selected day as one-off hours', async () => {
  await openReady()
  await userEvent.click(screen.getByRole('button', { name: /di 6 okt 09:00–18:00/ }))
  expect(screen.getByRole('button', { name: /ma 5 okt 09:00–18:00/ })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: /di 6 okt 09:00–18:00/ })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.change(screen.getByLabelText('Open'), { target: { value: '10:00' } })
  expect(screen.queryByRole('button', { name: 'ma 5 okt 09:00 vrij' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'di 6 okt 09:00 vrij' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'do 8 okt 09:00 vrij' })).toBeInTheDocument()
  expect(adminWrite).toHaveBeenCalledWith({ type: 'exception', date: '2026-10-05', hours: { open: '10:00', close: '18:00' } })
  expect(adminWrite).toHaveBeenCalledWith({ type: 'exception', date: '2026-10-06', hours: { open: '10:00', close: '18:00' } })
  expect(adminWrite).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'week' }))
  // Next Monday keeps the template: the edit was one-off.
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByRole('button', { name: /ma 12 okt 09:00–18:00/ })).toBeInTheDocument()
})

test('changing open hours drops earlier slots on that day only', async () => {
  await openReady()
  expect(screen.getByRole('button', { name: 'ma 5 okt 09:00 vrij' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'di 6 okt 09:00 vrij' })).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Open'), { target: { value: '10:00' } })
  expect(screen.queryByRole('button', { name: 'ma 5 okt 09:00 vrij' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'ma 5 okt 10:00 geboekt Jan de Vries' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'di 6 okt 09:00 vrij' })).toBeInTheDocument()
})

test('Kopieer naar aankomende weken writes the edited weekday hours and clears the one-offs', async () => {
  await openReady()
  fireEvent.change(screen.getByLabelText('Open'), { target: { value: '10:00' } })
  await userEvent.click(screen.getByRole('button', { name: 'Kopieer naar aankomende weken' }))
  expect(adminWrite).toHaveBeenCalledWith({ type: 'week', week: editedWeek(), clearDates: PAGE })
  await act(async () => {
    await adminWrite.mock.results.at(-1)?.value
  })
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByLabelText('Open')).toHaveValue('10:00')
  await userEvent.click(screen.getByRole('button', { name: 'Kopieer naar aankomende weken' }))
  await waitFor(() =>
    expect(adminWrite).toHaveBeenCalledWith({
      type: 'week',
      week: editedWeek(),
      clearDates: ['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18'],
    }),
  )
})

test('Kopieer naar aankomende weken copies closed quarter-hours and says it worked', async () => {
  loadPublicSchedule.mockResolvedValue({
    ...DEMO_SCHEDULE,
    // A one-off close next Tuesday that the copy replaces, and a holiday it keeps.
    blocks: [{ date: '2026-10-13', time: '15:00' }, { date: '2026-10-14' }],
  })
  await openReady()
  await userEvent.click(screen.getByRole('button', { name: 'ma 5 okt 12:00 vrij' }))
  await userEvent.click(screen.getByRole('button', { name: 'ma 5 okt 12:30 vrij' }))
  await userEvent.click(screen.getByRole('button', { name: 'wo 7 okt 16:00 vrij' }))
  await userEvent.click(screen.getByRole('button', { name: 'Kopieer naar aankomende weken' }))
  await waitFor(() =>
    expect(adminWrite).toHaveBeenCalledWith({
      type: 'copyBlocks',
      from: '2026-10-12',
      weeks: 106,
      pattern: {
        mon: [{ time: '12:00', reason: '', color: '' }, { time: '12:30', reason: '', color: '' }],
        tue: [],
        wed: [{ time: '16:00', reason: '', color: '' }],
        thu: [],
        fri: [],
        sat: [],
        sun: [],
      },
    }),
  )
  const status = await screen.findByRole('status')
  expect(status).toHaveTextContent('Gekopieerd naar de komende 106 weken')
  expect(status).toHaveTextContent('3 dichte kwartieren per week')
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByRole('button', { name: 'ma 12 okt 12:00 dicht' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'ma 12 okt 12:30 dicht' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'ma 12 okt 12:15 vrij' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'di 13 okt 15:00 vrij' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /wo 14 okt dicht/ })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByRole('button', { name: 'wo 21 okt 16:00 dicht' })).toHaveAttribute('aria-pressed', 'true')
})

test('a failed block copy rolls the later weeks back and shows no success', async () => {
  await openReady()
  await userEvent.click(screen.getByRole('button', { name: 'ma 5 okt 12:00 vrij' }))
  adminWrite.mockImplementation(async (body: { type: string }) =>
    body.type === 'copyBlocks' ? { ok: false, error: 'offline' } : { ok: true },
  )
  await userEvent.click(screen.getByRole('button', { name: 'Kopieer naar aankomende weken' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Opslaan mislukt')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByRole('button', { name: 'ma 12 okt 12:00 vrij' })).toBeInTheDocument()
})

test('each day column can close the whole day', async () => {
  await openReady()
  await userEvent.click(screen.getByRole('button', { name: 'ma 5 okt hele dag dicht' }))
  expect(screen.queryByRole('button', { name: 'ma 5 okt 12:00 vrij' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /ma 5 okt dicht/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'ma 5 okt hele dag dicht' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'di 6 okt 09:00 vrij' })).toBeInTheDocument()
  expect(adminWrite).toHaveBeenCalledWith({ type: 'blocks', date: '2026-10-05', time: '', on: true, reason: '', color: '' })
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByRole('button', { name: /ma 12 okt 09:00–18:00/ })).toBeInTheDocument()
})

test('reopening a Saturday gives it hours for that date only', async () => {
  await openReady()
  await userEvent.click(screen.getByRole('button', { name: 'za 10 okt hele dag dicht' }))
  expect(screen.getByRole('button', { name: /za 10 okt 09:00–18:00/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'za 10 okt 09:00 vrij' })).toBeInTheDocument()
  await waitFor(() =>
    expect(adminWrite).toHaveBeenCalledWith({ type: 'exception', date: '2026-10-10', hours: { open: '09:00', close: '18:00' } }),
  )
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByRole('button', { name: /za 17 okt dicht/ })).toBeInTheDocument()
})

test('Kopieer naar aankomende weken makes a closed day the template', async () => {
  await openReady()
  await userEvent.click(screen.getByRole('button', { name: 'wo 7 okt hele dag dicht' }))
  await userEvent.click(screen.getByRole('button', { name: 'Kopieer naar aankomende weken' }))
  const call = adminWrite.mock.calls.find((args) => args[0]?.type === 'week')?.[0] as { week: Record<Weekday, unknown> }
  expect(call.week.wed).toEqual({ closed: true })
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByRole('button', { name: /wo 14 okt dicht/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'wo 14 okt hele dag dicht' })).toHaveAttribute('aria-pressed', 'true')
})

test('a failed apply reverts the template and says so', async () => {
  await openReady()
  fireEvent.change(screen.getByLabelText('Open'), { target: { value: '10:00' } })
  await waitFor(() => expect(adminWrite).toHaveBeenCalledWith(expect.objectContaining({ type: 'exception' })))
  adminWrite.mockResolvedValue({ ok: false, error: 'offline' })
  await userEvent.click(screen.getByRole('button', { name: 'Kopieer naar aankomende weken' }))
  expect(adminWrite).toHaveBeenCalledWith({ type: 'week', week: editedWeek(), clearDates: PAGE })
  expect(await screen.findByRole('alert')).toHaveTextContent('Opslaan mislukt')
  // The one-off edit on Monday 5 stays; next Monday is back on the template.
  expect(screen.getByLabelText('Open')).toHaveValue('10:00')
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByLabelText('Open')).toHaveValue('09:00')
})

test('a failed cloud write reopens the slot and says so', async () => {
  adminWrite.mockResolvedValue({ ok: false, error: 'offline' })
  await openAdmin()
  await userEvent.click(screen.getByRole('button', { name: 'ma 5 okt 15:00 vrij' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Opslaan mislukt')
  expect(screen.getByRole('button', { name: 'ma 5 okt 15:00 vrij' })).toHaveAttribute('aria-pressed', 'false')
})

test('day columns page a week with Sunday last and a booked half-hour stays booked', async () => {
  await openAdmin()
  expect(screen.getByRole('button', { name: /ma 5 okt 09:00–18:00/ })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'za 10 okt dicht' })).toHaveTextContent('dicht')
  expect(screen.getByRole('button', { name: 'zo 11 okt dicht' })).toHaveTextContent('dicht')
  expect(screen.getByRole('button', { name: 'Vorige week' })).toBeDisabled()
  expect(await screen.findByRole('button', { name: 'ma 5 okt 10:00 geboekt Jan de Vries' })).toBeEnabled()
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByRole('button', { name: /ma 12 okt 09:00–18:00/ })).toBeInTheDocument()
})

test('shell marks the active tab at the top and shows the inbox badge', async () => {
  const { container } = render(<AdminShell pending={2} />)
  expect(container.querySelector('.admin-bar')).toBe(container.querySelector('.admin')?.firstElementChild)
  expect(screen.getByRole('img', { name: 'Bjorn’s Barber' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Agenda' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('button', { name: 'Afspraken 2' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Mail' }))
  expect(screen.getByRole('button', { name: 'Mail' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('button', { name: 'Agenda' })).not.toHaveAttribute('aria-current')
  expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Naar de website' })).toHaveAttribute('href', '/')
  expect(screen.queryByRole('button', { name: 'Kopieer naar aankomende weken' })).not.toBeInTheDocument()
})

test('a closed quarter-hour can carry a reason and colour, shown in the cell, the legend and later weeks', async () => {
  await openReady()
  await userEvent.type(screen.getByLabelText('Reden (mag leeg)'), 'Schoonmaker')
  await userEvent.click(screen.getByRole('radio', { name: 'Blauw' }))
  await userEvent.click(screen.getByRole('button', { name: 'ma 5 okt 12:00 vrij' }))
  await userEvent.click(screen.getByRole('button', { name: 'ma 5 okt 12:15 vrij' }))
  expect(adminWrite).toHaveBeenCalledWith({
    type: 'blocks',
    date: '2026-10-05',
    time: '12:00',
    on: true,
    reason: 'Schoonmaker',
    color: 'blue',
  })
  const first = screen.getByRole('button', { name: 'ma 5 okt 12:00 dicht Schoonmaker' })
  const second = screen.getByRole('button', { name: 'ma 5 okt 12:15 dicht Schoonmaker' })
  expect(first).toHaveStyle({ background: '#2f6fb5' })
  expect(first).toHaveTextContent('Schoonmaker')
  // The second cell of the same run only shows its time.
  expect(second).toHaveClass('is-cont')
  expect(second).not.toHaveTextContent('Schoonmaker')
  expect(screen.getByRole('button', { name: 'Reden kiezen: Schoonmaker' })).toBeInTheDocument()
  // Tapping once more reopens the quarter-hour.
  await userEvent.click(first)
  expect(adminWrite).toHaveBeenLastCalledWith({ type: 'blocks', date: '2026-10-05', time: '12:00', on: false })
  expect(screen.getByRole('button', { name: 'ma 5 okt 12:00 vrij' })).toBeInTheDocument()
  // Copying carries the reason and colour.
  await userEvent.click(screen.getByRole('button', { name: 'Kopieer naar aankomende weken' }))
  await waitFor(() =>
    expect(adminWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'copyBlocks',
        pattern: expect.objectContaining({ mon: [{ time: '12:15', reason: 'Schoonmaker', color: 'blue' }] }),
      }),
    ),
  )
  await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
  expect(screen.getByRole('button', { name: 'ma 12 okt 12:15 dicht Schoonmaker' })).toHaveStyle({ background: '#2f6fb5' })
})

test('a whole closed day keeps its reason and the dashboard shows it', async () => {
  await openReady()
  await userEvent.type(screen.getByLabelText('Reden (mag leeg)'), 'Vakantie')
  await userEvent.click(screen.getByRole('radio', { name: 'Rood' }))
  await userEvent.click(screen.getByRole('button', { name: 'wo 7 okt hele dag dicht' }))
  expect(adminWrite).toHaveBeenCalledWith({ type: 'blocks', date: '2026-10-07', time: '', on: true, reason: 'Vakantie', color: 'red' })
  expect(screen.getByRole('button', { name: 'wo 7 okt dicht Vakantie' })).toHaveTextContent('Vakantie')
})

test('reasons from the dashboard read replace the public blocks, which have none', async () => {
  loadPublicSchedule.mockResolvedValue({ ...DEMO_SCHEDULE, blocks: [{ date: '2026-10-06', time: '09:00' }] })
  loadAdminBlocks.mockResolvedValue([{ date: '2026-10-06', time: '09:00', reason: 'Pauze', color: 'green' }])
  await openReady()
  expect(await screen.findByRole('button', { name: 'di 6 okt 09:00 dicht Pauze' })).toHaveStyle({ background: '#2e8b57' })
})

test('in plan mode a free quarter-hour opens a form that books the appointment', async () => {
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(screen.getByRole('radio', { name: 'Afspraak te plannen' }))
  await user.click(screen.getByRole('button', { name: 'ma 5 okt 12:00 vrij' }))
  expect(adminWrite).not.toHaveBeenCalled()
  const dialog = screen.getByRole('dialog', { name: 'Afspraak plannen' })
  expect(dialog).toHaveTextContent('ma 5 okt · 12:00–12:45')
  await user.selectOptions(screen.getByLabelText('Dienst'), 'both')
  expect(dialog).toHaveTextContent('12:00–13:15')
  // A known client fills in their own contact details.
  await user.type(screen.getByLabelText('Naam'), 'Jan de Vries')
  expect(screen.getByLabelText('E-mail (mag leeg)')).toHaveValue('jan@example.com')
  expect(screen.getByLabelText('Telefoon (mag leeg)')).toHaveValue('06 12345678')
  // The dashboard fetches the appointments again; the new one is there now.
  loadInbox.mockResolvedValue([
    ...DEMO_INBOX,
    { ...DEMO_INBOX[0], id: 'planned', service: 'both', start: '2026-10-05T12:00:00', minutes: 75 },
  ])
  await user.click(screen.getByRole('button', { name: 'Inplannen' }))
  expect(adminBook).toHaveBeenCalledWith({
    service: 'both',
    start: '2026-10-05T12:00:00',
    name: 'Jan de Vries',
    email: 'jan@example.com',
    phone: '06 12345678',
    mail: true,
  })
  expect(screen.queryByRole('dialog', { name: 'Afspraak plannen' })).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Afspraak ingepland: Jan de Vries, 12:00.')
  expect(await screen.findByRole('button', { name: 'ma 5 okt 12:00 geboekt Jan de Vries' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'ma 5 okt 13:00 geboekt Jan de Vries' })).toBeInTheDocument()
})

test('a planned appointment cannot run into another booking', async () => {
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(screen.getByRole('radio', { name: 'Afspraak te plannen' }))
  // Jan is booked at 10:00; a 45-minute cut from 09:30 would run into him.
  await user.click(screen.getByRole('button', { name: 'ma 5 okt 09:30 vrij' }))
  expect(screen.getByText('Deze tijd loopt over een andere afspraak heen.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Inplannen' })).toBeDisabled()
  await user.selectOptions(screen.getByLabelText('Dienst'), 'beard')
  expect(screen.getByRole('button', { name: 'Inplannen' })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'Annuleren' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('a refused plan keeps the form open with the reason', async () => {
  adminBook.mockResolvedValue({ ok: false, error: 'overlap' })
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(screen.getByRole('radio', { name: 'Afspraak te plannen' }))
  await user.click(screen.getByRole('button', { name: 'ma 5 okt 15:00 vrij' }))
  await user.type(screen.getByLabelText('Naam'), 'Piet')
  expect(screen.queryByLabelText('Stuur een bevestiging per mail')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Inplannen' }))
  expect(adminBook).toHaveBeenCalledWith(expect.objectContaining({ name: 'Piet', email: '', mail: false }))
  expect(screen.getByRole('alert')).toHaveTextContent('Op dit tijdstip staat al een afspraak.')
  expect(screen.getByRole('dialog', { name: 'Afspraak plannen' })).toBeInTheDocument()
})

test('an appointment earlier today can be written down afterwards, without a mail', async () => {
  vi.setSystemTime(new Date('2026-10-05T13:00:00'))
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(screen.getByRole('radio', { name: 'Afspraak te plannen' }))
  await user.click(screen.getByRole('button', { name: 'ma 5 okt 12:00 vrij' }))
  const dialog = screen.getByRole('dialog', { name: 'Afspraak plannen' })
  expect(dialog).toHaveTextContent('Dit tijdstip is al geweest.')
  await user.type(screen.getByLabelText('Naam'), 'Lauren Willaert')
  await user.type(screen.getByLabelText('E-mail (mag leeg)'), 'lauren@example.com')
  expect(screen.queryByLabelText('Stuur een bevestiging per mail')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Inplannen' }))
  expect(adminBook).toHaveBeenCalledWith(expect.objectContaining({ start: '2026-10-05T12:00:00', name: 'Lauren Willaert', mail: false }))
  expect(screen.queryByRole('dialog', { name: 'Afspraak plannen' })).not.toBeInTheDocument()
})

test('typing part of a name offers the known client; a tap fills mail and phone', async () => {
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(screen.getByRole('radio', { name: 'Afspraak te plannen' }))
  await user.click(screen.getByRole('button', { name: 'ma 5 okt 12:00 vrij' }))
  await user.type(screen.getByLabelText('Naam'), 'ja')
  const option = within(screen.getByRole('listbox', { name: 'Bekende klanten' })).getByRole('option', { name: /Jan de Vries/ })
  expect(option).toHaveTextContent('06 12345678 · jan@example.com')
  await user.click(option)
  expect(screen.getByLabelText('Naam')).toHaveValue('Jan de Vries')
  expect(screen.getByLabelText('E-mail (mag leeg)')).toHaveValue('jan@example.com')
  expect(screen.getByLabelText('Telefoon (mag leeg)')).toHaveValue('06 12345678')
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
})

test('a client can be picked from the list, which fills name, mail and phone', async () => {
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(screen.getByRole('radio', { name: 'Afspraak te plannen' }))
  await user.click(screen.getByRole('button', { name: 'ma 5 okt 12:00 vrij' }))
  const picker = screen.getByLabelText('Bekende klant')
  expect(picker).toHaveTextContent('Sara Meijer · 06 87654321')
  await user.selectOptions(picker, 'sara meijer')
  expect(screen.getByLabelText('Naam')).toHaveValue('Sara Meijer')
  expect(screen.getByLabelText('E-mail (mag leeg)')).toHaveValue('sara@example.com')
  expect(screen.getByLabelText('Telefoon (mag leeg)')).toHaveValue('06 87654321')
  expect(picker).toHaveValue('sara meijer')
})

test('a booked appointment can get another service from its dialog', async () => {
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(await screen.findByRole('button', { name: 'ma 5 okt 10:00 geboekt Jan de Vries' }))
  const dialog = screen.getByRole('dialog', { name: 'Boeking' })
  expect(within(dialog).getByRole('button', { name: 'Dienst opslaan' })).toBeDisabled()
  await user.selectOptions(within(dialog).getByLabelText('Dienst'), 'beard')
  expect(dialog).toHaveTextContent('Wordt 10:00–10:30.')
  await user.click(within(dialog).getByRole('button', { name: 'Dienst opslaan' }))
  expect(adminWrite).toHaveBeenCalledWith({ type: 'bookingService', id: 'demo-jan', service: 'beard' })
  expect(screen.queryByRole('dialog', { name: 'Boeking' })).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Dienst gewijzigd: Jan de Vries, Baard om 10:00.')
})

test('a longer service that runs into the next appointment is refused with a reason', async () => {
  adminWrite.mockResolvedValue({ ok: false, error: 'overlap' })
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(await screen.findByRole('button', { name: 'ma 5 okt 10:00 geboekt Jan de Vries' }))
  const dialog = screen.getByRole('dialog', { name: 'Boeking' })
  await user.selectOptions(within(dialog).getByLabelText('Dienst'), 'both')
  await user.click(within(dialog).getByRole('button', { name: 'Dienst opslaan' }))
  expect(within(dialog).getByRole('alert')).toHaveTextContent('loopt de afspraak over een andere afspraak heen')
  expect(screen.getByRole('dialog', { name: 'Boeking' })).toBeInTheDocument()
})

test('a booked appointment can be removed after a confirmation', async () => {
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(await screen.findByRole('button', { name: 'ma 5 okt 10:00 geboekt Jan de Vries' }))
  const dialog = screen.getByRole('dialog', { name: 'Boeking' })
  await user.click(within(dialog).getByRole('button', { name: 'Afspraak verwijderen' }))
  expect(adminWrite).not.toHaveBeenCalled()
  expect(dialog).toHaveTextContent('Dit kan niet ongedaan worden')
  // After the delete the server no longer has Jan, in the bookings nor in the public occupancy.
  loadInbox.mockResolvedValue(DEMO_INBOX.filter((row) => row.id !== 'demo-jan'))
  loadPublicSchedule.mockResolvedValue({
    ...DEMO_SCHEDULE,
    bookings: (DEMO_SCHEDULE.bookings ?? []).filter((hold) => hold.start !== '2026-10-05T10:00:00'),
  })
  await user.click(within(dialog).getByRole('button', { name: 'Echt verwijderen' }))
  expect(adminWrite).toHaveBeenCalledWith({ type: 'bookingDelete', id: 'demo-jan' })
  expect(screen.getByRole('status')).toHaveTextContent('Afspraak verwijderd: Jan de Vries, 10:00.')
  expect(await screen.findByRole('button', { name: 'ma 5 okt 10:00 vrij' })).toBeInTheDocument()
})

test('the length of a planned appointment follows the service but can be changed', async () => {
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(screen.getByRole('radio', { name: 'Afspraak te plannen' }))
  await user.click(screen.getByRole('button', { name: 'ma 5 okt 12:00 vrij' }))
  const dialog = screen.getByRole('dialog', { name: 'Afspraak plannen' })
  const length = within(dialog).getByLabelText('Duur')
  expect(length).toHaveValue('45')
  await user.selectOptions(within(dialog).getByLabelText('Dienst'), 'both')
  expect(length).toHaveValue('75')
  const options = [...(length as HTMLSelectElement).options].map((option) => Number(option.value))
  expect(options.slice(0, 3)).toEqual([5, 10, 15])
  expect(Math.max(...options)).toBe(120)
  await user.selectOptions(length, '50')
  expect(dialog).toHaveTextContent('ma 5 okt · 12:00–12:50')
  await user.type(within(dialog).getByLabelText('Naam'), 'Lauren Willaert')
  await user.click(within(dialog).getByRole('button', { name: 'Inplannen' }))
  expect(adminBook).toHaveBeenCalledWith(expect.objectContaining({ service: 'both', start: '2026-10-05T12:00:00', minutes: 50 }))
})

test('the agenda pages forward to two years from now', async () => {
  await openReady()
  const next = screen.getByRole('button', { name: 'Volgende week' })
  for (let index = 0; index < 105; index++) fireEvent.click(next)
  expect(next).toBeDisabled()
  // 105 weeks after the week of 5 October 2026.
  expect(screen.getByText('9 okt – 15 okt 2028')).toBeInTheDocument()
})

test('a week across new year shows both years', async () => {
  await openReady()
  expect(screen.getByText('5 okt – 11 okt 2026')).toBeInTheDocument()
  const next = screen.getByRole('button', { name: 'Volgende week' })
  for (let index = 0; index < 12; index++) fireEvent.click(next)
  expect(screen.getByText('28 dec 2026 – 3 jan 2027')).toBeInTheDocument()
})

test('the agenda offers the appointments as a calendar to subscribe to', async () => {
  loadCalendarLink.mockResolvedValue({ url: 'https://x.supabase.co/functions/v1/calendar-feed?token=abc', name: 'Afspraken', bookings: 3, blocks: 1, fetches: null })
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const block = screen.getByRole('region', { name: 'Agenda koppelen' })
  expect(loadCalendarLink).not.toHaveBeenCalled()
  await user.click(within(block).getByRole('button', { name: 'Koppelen aan Google of Outlook' }))
  expect(within(block).getByRole('link', { name: 'Google Agenda' })).toHaveAttribute(
    'href',
    'https://calendar.google.com/calendar/render?cid=' + encodeURIComponent('webcal://x.supabase.co/functions/v1/calendar-feed?token=abc'),
  )
  expect(within(block).getByRole('link', { name: 'Outlook' }).getAttribute('href')).toContain('outlook.live.com/calendar/0/addfromweb')
  expect(within(block).getByRole('link', { name: 'iPhone / Mac' })).toHaveAttribute('href', 'webcal://x.supabase.co/functions/v1/calendar-feed?token=abc')
  expect(within(block).getByDisplayValue('https://x.supabase.co/functions/v1/calendar-feed?token=abc')).toBeInTheDocument()
})

test('the calendar block says what is ready and when each calendar last fetched it', async () => {
  loadCalendarLink.mockResolvedValue({
    url: 'https://www.bjornsbarber.nl/api/agenda?token=abc',
    name: 'Afspraken',
    bookings: 74,
    blocks: 1,
    // The test clock stands at 5 October 2026, 08:00 local time.
    fetches: [{ app: 'google', at: new Date('2026-10-05T07:46:00').toISOString() }],
  })
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const block = screen.getByRole('region', { name: 'Agenda koppelen' })
  await user.click(within(block).getByRole('button', { name: 'Koppelen aan Google of Outlook' }))
  const status = within(block).getByRole('status')
  expect(status).toHaveTextContent('Klaar om op te halen: 74 afspraken en 1 eigen blok.')
  expect(status).toHaveTextContent('Google Agendaopgehaald 14 min geleden')
  expect(status).toHaveTextContent('Outlooknog niet opgehaald')

  // Checking again reads the latest state.
  loadCalendarLink.mockResolvedValue({
    url: 'https://www.bjornsbarber.nl/api/agenda?token=abc',
    name: 'Afspraken',
    bookings: 75,
    blocks: 2,
    fetches: [
      { app: 'google', at: new Date('2026-10-05T07:46:00').toISOString() },
      { app: 'outlook', at: new Date('2026-10-05T07:59:30').toISOString() },
    ],
  })
  await user.click(within(block).getByRole('button', { name: 'Controleer agenda’s' }))
  expect(loadCalendarLink).toHaveBeenCalledTimes(2)
  expect(status).toHaveTextContent('75 afspraken en 2 eigen blokken')
  expect(status).toHaveTextContent('Outlookopgehaald zojuist')
  expect(status).toHaveTextContent('Gecontroleerd om 08:00')
})

test('an appointment in the agenda can be settled from its dialog, or through the Bon', async () => {
  loadInbox.mockResolvedValue(DEMO_INBOX.map((row) => ({ ...row, paid: false })))
  await openReady()
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(await screen.findByRole('button', { name: 'ma 5 okt 10:00 geboekt Jan de Vries' }))
  const dialog = screen.getByRole('dialog', { name: 'Boeking' })
  const pay = within(dialog).getByRole('group', { name: 'Afrekenen' })
  expect(pay).toHaveTextContent('Nog niet betaald')
  await user.click(within(pay).getByRole('button', { name: 'Betaald' }))
  expect(adminWrite).toHaveBeenCalledWith({ type: 'bookingPaid', id: 'demo-jan', paid: true })
  // The dialog stays open and now says so; the mark can be taken back.
  expect(within(screen.getByRole('dialog', { name: 'Boeking' })).getByRole('group', { name: 'Afrekenen' })).toHaveTextContent('Betaald')
  expect(screen.getByRole('button', { name: 'Toch niet betaald' })).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Jan de Vries heeft betaald.')

  // The Bon opens from the same place, for a discount or products.
  await user.click(screen.getByRole('button', { name: 'Bon: korting of producten' }))
  expect(screen.queryByRole('dialog', { name: 'Boeking' })).not.toBeInTheDocument()
  expect(screen.getByRole('dialog', { name: 'Bon Jan de Vries' })).toBeInTheDocument()
  expect(screen.getByLabelText(/Klant heeft betaald/)).toBeChecked()
})
