import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { LanguageProvider } from '../language'
import { publishLiveSchedule } from '../planning-api'
import { DEMO_SCHEDULE as defaultSchedule } from './admin/demo'
import { BookingForm } from './BookingForm'
import { LanguageSwitch } from './LanguageSwitch'

const { submitBook, submitCustom, loadServices, loadPublicSchedule } = vi.hoisted(() => ({
  submitBook: vi.fn(),
  submitCustom: vi.fn(),
  loadServices: vi.fn(),
  loadPublicSchedule: vi.fn(),
}))

vi.mock('../planning-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../planning-api')>()
  return {
    ...actual,
    submitBook,
    submitCustom,
    loadServices,
    loadPublicSchedule,
  }
})

beforeEach(() => {
  submitBook.mockReset()
  submitBook.mockResolvedValue({ ok: true })
  submitCustom.mockReset()
  submitCustom.mockResolvedValue({ ok: true })
  loadServices.mockReset()
  loadServices.mockResolvedValue([])
  loadPublicSchedule.mockReset()
  loadPublicSchedule.mockResolvedValue(defaultSchedule)
})

test('starts on knippen + baard and lets you pick a service', async () => {
  render(
    <LanguageProvider>
      <BookingForm />
    </LanguageProvider>,
  )
  expect(screen.queryByText('Allebei')).not.toBeInTheDocument()
  expect(screen.queryByText('Beide')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Knippen \+ baard \d+ min · €/ })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: /^Knippen \d+ min · €/ })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByRole('button', { name: /^Baard \d+ min · €/ })).toHaveAttribute('aria-pressed', 'false')
  await userEvent.click(screen.getByRole('button', { name: /^Knippen \d+ min · €/ }))
  expect(screen.getByRole('button', { name: /^Knippen \d+ min · €/ })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByTestId('booking-summary')).toHaveTextContent('Knippen')
})

test('shows the chosen service and time above send', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    const summary = screen.getByTestId('booking-summary')
    expect(summary).toHaveTextContent('Knippen + baard')
    expect(summary).toHaveTextContent('di 6 okt 09:00')
    expect(summary.compareDocumentPosition(screen.getByRole('button', { name: 'Boeken' }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  } finally {
    vi.useRealTimers()
  }
})

test('an empty submit shows the Dutch hint and does not navigate', async () => {
  const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
  render(
    <LanguageProvider>
      <BookingForm />
    </LanguageProvider>,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Boeken' }))
  expect(screen.getAllByText('Vul dit nog even in.').length).toBeGreaterThan(0)
  expect(assign).not.toHaveBeenCalled()
  expect(submitBook).not.toHaveBeenCalled()
})

test('a free slot books through submitBook', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: /^Knippen \d+ min · €/ }))
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    await user.type(screen.getByLabelText('Naam'), 'Sam')
    await user.type(screen.getByLabelText('E-mail'), 'sam@mail.nl')
    await user.type(screen.getByLabelText('Telefoon'), '06 12345678')
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    expect(submitBook).toHaveBeenCalledWith({
      service: 'cut',
      name: 'Sam',
      email: 'sam@mail.nl',
      phone: '06 12345678',
      slot: '2026-10-06T09:00:00',
      kind: 'slot',
      lang: 'nl',
    })
    expect(await screen.findByText('Je afspraak staat vast. Je krijgt een bevestiging per mail.')).toBeInTheDocument()
    expect(assign).not.toHaveBeenCalled()
    expect(screen.queryByText(/mailto:bjorn889@hotmail.com/)).not.toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

test('an empty Dutch submit follows the active language', async () => {
  window.history.replaceState(null, '', '/')
  localStorage.clear()
  render(
    <LanguageProvider>
      <LanguageSwitch />
      <BookingForm />
    </LanguageProvider>,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Boeken' }))
  expect(screen.getAllByText('Vul dit nog even in.').length).toBeGreaterThan(0)
  await userEvent.click(screen.getByRole('button', { name: 'EN' }))
  expect(screen.getAllByText('Add this first.').length).toBeGreaterThan(0)
  expect(screen.queryByText('Vul dit nog even in.')).not.toBeInTheDocument()
})

test('opens on the week of the first day with free time', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-04T12:00:00'))
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    // Sunday 4 October: the first free day is Monday the 5th, so that week opens.
    expect(screen.getByRole('heading', { name: 'ma 5 okt – zo 11 okt' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ma 5 okt 09:00' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'ma 28 sep 09:00' })).not.toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

test('a free slot can be selected without picking a service first', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    const slot = screen.getByRole('button', { name: 'di 6 okt 09:00' })
    expect(slot).toBeEnabled()
    await user.click(slot)
    expect(slot).toHaveClass('is-on')
    expect(slot).toHaveAttribute('aria-pressed', 'true')
  } finally {
    vi.useRealTimers()
  }
})

test('closed days stay visible and taken times stay blocked', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    expect(screen.getByRole('heading', { name: 'ma 5 okt – zo 11 okt' })).toBeInTheDocument()
    // The weekend is closed: its columns say so and hold no times.
    expect(screen.getAllByText('dicht')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'za 10 okt 09:00' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ma 5 okt 10:00' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'di 6 okt 09:00' })).toBeEnabled()
    for (let week = 0; week < 4; week++) await userEvent.click(screen.getByRole('button', { name: 'Volgende week' }))
    expect(screen.getByRole('heading', { name: 'ma 2 nov – zo 8 nov' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ma 2 nov 09:00' })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'Vorige week' }))
    expect(screen.getByRole('heading', { name: 'ma 26 okt – zo 1 nov' })).toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

test('a live dashboard close updates the public agenda immediately', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    expect(screen.getAllByText('dicht')).toHaveLength(2)
    loadPublicSchedule.mockResolvedValue({
      week: defaultSchedule.week,
      blocks: [{ date: '2026-10-06' }, { date: '2026-10-07', time: '15:00' }],
      bookings: [{ start: '2026-10-08T10:00:00', minutes: 45 }],
    })
    publishLiveSchedule()
    await waitFor(() => {
      expect(screen.getAllByText('dicht')).toHaveLength(3)
    })
    expect(screen.queryByRole('button', { name: 'di 6 okt 09:00' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'wo 7 okt 15:00' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'do 8 okt 10:00' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'do 8 okt 09:30' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'do 8 okt 11:00' })).toBeEnabled()
  } finally {
    vi.useRealTimers()
  }
})

test('the agenda follows the loaded public schedule', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  loadPublicSchedule.mockResolvedValue({
    ...defaultSchedule,
    blocks: [{ date: '2026-10-06' }],
  })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await waitFor(() => {
      expect(screen.getAllByText('dicht')).toHaveLength(3)
    })
  } finally {
    vi.useRealTimers()
  }
})

test('a taken book error shows the Dutch taken line', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  submitBook.mockResolvedValue({ ok: false, error: 'taken' })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    await user.type(screen.getByLabelText('Naam'), 'Sam')
    await user.type(screen.getByLabelText('E-mail'), 'sam@mail.nl')
    await user.type(screen.getByLabelText('Telefoon'), '06 12345678')
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    expect(await screen.findByText('Die tijd is al weg. Kies een vrije.')).toBeInTheDocument()
    expect(screen.queryByText('taken')).not.toBeInTheDocument()
    expect(screen.queryByText('Je afspraak staat vast. Je krijgt een bevestiging per mail.')).not.toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

test('a successful slot book takes that start and ignores another submit', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    await user.type(screen.getByLabelText('Naam'), 'Sam')
    await user.type(screen.getByLabelText('E-mail'), 'sam@mail.nl')
    await user.type(screen.getByLabelText('Telefoon'), '06 12345678')
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    expect(await screen.findByText('Je afspraak staat vast. Je krijgt een bevestiging per mail.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'di 6 okt 09:00' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    expect(submitBook).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Je afspraak staat vast. Je krijgt een bevestiging per mail.')).toBeInTheDocument()
    // The 75-minute booking at 09:00 holds 09:00 to 10:15, so 10:15 is the next free start.
    expect(screen.getByRole('button', { name: 'di 6 okt 10:00' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'di 6 okt 10:15' }))
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    expect(submitBook).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

test('a second click while book is in flight does not submit twice', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  let release: (value: { ok: true }) => void = () => {}
  submitBook.mockImplementation(
    () =>
      new Promise((resolve) => {
        release = resolve
      }),
  )
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    await user.type(screen.getByLabelText('Naam'), 'Sam')
    await user.type(screen.getByLabelText('E-mail'), 'sam@mail.nl')
    await user.type(screen.getByLabelText('Telefoon'), '06 12345678')
    const send = screen.getByRole('button', { name: 'Boeken' })
    fireEvent.click(send)
    fireEvent.click(send)
    expect(submitBook).toHaveBeenCalledTimes(1)
    expect(send).toBeDisabled()
    release({ ok: true })
    expect(await screen.findByText('Je afspraak staat vast. Je krijgt een bevestiging per mail.')).toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

test('a late schedule load keeps a start booked in this session', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  let releaseSchedule: (value: typeof defaultSchedule) => void = () => {}
  loadPublicSchedule.mockImplementation(
    () =>
      new Promise((resolve) => {
        releaseSchedule = resolve
      }),
  )
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    await user.type(screen.getByLabelText('Naam'), 'Sam')
    await user.type(screen.getByLabelText('E-mail'), 'sam@mail.nl')
    await user.type(screen.getByLabelText('Telefoon'), '06 12345678')
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    expect(await screen.findByText('Je afspraak staat vast. Je krijgt een bevestiging per mail.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'di 6 okt 09:00' })).toBeDisabled()
    releaseSchedule({
      ...defaultSchedule,
      bookings: [{ start: '2026-10-06T10:00:00', minutes: 45 }],
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'di 6 okt 10:00' })).toBeDisabled()
    })
    expect(screen.getByRole('button', { name: 'di 6 okt 09:00' })).toBeDisabled()
    expect(screen.getByText('Je afspraak staat vast. Je krijgt een bevestiging per mail.')).toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

test('a taken time reloads the agenda so the grid is honest again', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  submitBook.mockResolvedValue({ ok: false, error: 'taken' })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    await user.type(screen.getByLabelText('Naam'), 'Sam')
    await user.type(screen.getByLabelText('E-mail'), 'sam@mail.nl')
    await user.type(screen.getByLabelText('Telefoon'), '06 12345678')
    loadPublicSchedule.mockResolvedValue({
      ...defaultSchedule,
      bookings: [...(defaultSchedule.bookings ?? []), { start: '2026-10-06T09:00:00', minutes: 60 }],
    })
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    expect(await screen.findByText('Die tijd is al weg. Kies een vrije.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'di 6 okt 09:00' })).toBeDisabled())
  } finally {
    vi.useRealTimers()
  }
})

test('the service label uses live minutes when services have loaded', async () => {
  loadServices.mockResolvedValue([
    { id: 'cut', price: '€32', minutes: 40 },
    { id: 'beard', price: '€18', minutes: 25 },
    { id: 'both', price: '€45', minutes: 70 },
  ])
  render(
    <LanguageProvider>
      <BookingForm />
    </LanguageProvider>,
  )
  expect(await screen.findByTestId('booking-summary')).toHaveTextContent('70 min')
})

test('the site blackens exactly the half-hours the dashboard closed', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  loadPublicSchedule.mockResolvedValue({
    ...defaultSchedule,
    bookings: [],
    blocks: [
      { date: '2026-10-06', time: '10:30' },
      { date: '2026-10-06', time: '11:00' },
    ],
  })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await waitFor(() => expect(screen.getByRole('button', { name: 'di 6 okt 10:30' })).toHaveClass('is-taken'))
    expect(screen.getByRole('button', { name: 'di 6 okt 11:00' })).toHaveClass('is-taken')
    // Knippen + baard (60 min) from 10:00 would run into 10:30: grey, not black.
    const ten = screen.getByRole('button', { name: 'di 6 okt 10:00' })
    expect(ten).toBeDisabled()
    expect(ten).toHaveClass('is-nofit')
    expect(ten).not.toHaveClass('is-taken')
    // A beard (20 min) fits at 10:00.
    await user.click(screen.getByRole('button', { name: /^Baard \d+ min · €/ }))
    expect(screen.getByRole('button', { name: 'di 6 okt 10:00' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'di 6 okt 10:30' })).toHaveClass('is-taken')
  } finally {
    vi.useRealTimers()
  }
})

test('booking without a phone number is stopped with a hint at the field', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    await user.type(screen.getByLabelText('Naam'), 'Sam')
    await user.type(screen.getByLabelText('E-mail'), 'sam@mail.nl')
    const phone = screen.getByLabelText('Telefoon')
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    expect(submitBook).not.toHaveBeenCalled()
    expect(phone.closest('label')).toHaveTextContent('Vul dit nog even in.')
    await user.type(phone, '12')
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    expect(phone.closest('label')).toHaveTextContent('Dit nummer klopt niet. Gebruik minstens 8 cijfers.')
    expect(submitBook).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Privacyverklaring' })).toHaveAttribute('href', '/privacy')
  } finally {
    vi.useRealTimers()
  }
})

test('choosing a start shows the whole appointment and the end time', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    // Knippen + baard: 75 minutes = five quarter-hours.
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    expect(screen.getByRole('button', { name: 'di 6 okt 09:00' })).toHaveClass('is-on')
    for (const time of ['09:15', '09:30', '09:45', '10:00']) {
      expect(screen.getByRole('button', { name: `di 6 okt ${time}` })).toHaveClass('is-span')
    }
    expect(screen.getByRole('button', { name: 'di 6 okt 10:15' })).not.toHaveClass('is-span')
    expect(screen.getByTestId('booking-summary')).toHaveTextContent('di 6 okt 09:00–10:15')
    // Switching to a 45-minute cut narrows the span and asks for a start again.
    await user.click(screen.getByRole('button', { name: /^Knippen \d+ min · €/ }))
    expect(screen.getByTestId('booking-summary')).toHaveTextContent('Nog geen tijd gekozen')
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    expect(screen.getByRole('button', { name: 'di 6 okt 09:30' })).toHaveClass('is-span')
    expect(screen.getByRole('button', { name: 'di 6 okt 09:45' })).not.toHaveClass('is-span')
    expect(screen.getByTestId('booking-summary')).toHaveTextContent('di 6 okt 09:00–09:45')
    // Every quarter-hour up to closing is shown; starts where the cut would run past 18:00 are grey.
    expect(screen.getByRole('button', { name: 'di 6 okt 17:15' })).toBeEnabled()
    const late = screen.getByRole('button', { name: 'di 6 okt 17:30' })
    expect(late).toBeDisabled()
    expect(late).toHaveClass('is-nofit')
    expect(late).toHaveAttribute('title', 'Deze dienst past hier niet meer voor sluitingstijd. Kies een eerdere tijd.')
    expect(screen.getByRole('button', { name: 'di 6 okt 17:45' })).toBeDisabled()
  } finally {
    vi.useRealTimers()
  }
})

test('a chosen start is let go when a reload shows it taken', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'di 6 okt 11:00' }))
    expect(screen.getByTestId('booking-summary')).toHaveTextContent('di 6 okt 11:00')
    loadPublicSchedule.mockResolvedValue({
      ...defaultSchedule,
      bookings: [...(defaultSchedule.bookings ?? []), { start: '2026-10-06T11:30:00', minutes: 45 }],
    })
    publishLiveSchedule()
    await waitFor(() => expect(screen.getByRole('button', { name: 'di 6 okt 11:00' })).toBeDisabled())
    await waitFor(() => expect(screen.getByTestId('booking-summary')).toHaveTextContent('Nog geen tijd gekozen'))
  } finally {
    vi.useRealTimers()
  }
})

test('the agenda re-reads the schedule when the window regains focus', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await waitFor(() => expect(loadPublicSchedule).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: /^Knippen \d+ min · €/ }))
    // The dashboard on another device closes 13:15; a 45-minute cut at 13:00 must stop being offered.
    loadPublicSchedule.mockResolvedValue({ ...defaultSchedule, blocks: [{ date: '2026-10-06', time: '13:15' }] })
    window.dispatchEvent(new Event('focus'))
    await waitFor(() => expect(loadPublicSchedule).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByRole('button', { name: 'di 6 okt 13:15' })).toHaveClass('is-taken'))
    expect(screen.getByRole('button', { name: 'di 6 okt 13:00' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'di 6 okt 12:45' })).toBeDisabled()
    // 12:30 to 13:15 ends exactly where the closed quarter starts, so it still fits.
    expect(screen.getByRole('button', { name: 'di 6 okt 12:30' })).toBeEnabled()
  } finally {
    vi.useRealTimers()
  }
})

test('the last start that fits highlights the appointment all the way to closing time', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    // Knippen + baard (75 min), closing at 18:00: 16:45 is the last start that fits.
    for (const time of ['17:00', '17:15', '17:30', '17:45']) {
      const cell = screen.getByRole('button', { name: `di 6 okt ${time}` })
      expect(cell).toBeDisabled()
      expect(cell).toHaveClass('is-nofit')
    }
    await user.click(screen.getByRole('button', { name: 'di 6 okt 16:45' }))
    expect(screen.getByRole('button', { name: 'di 6 okt 16:45' })).toHaveClass('is-on')
    for (const time of ['17:00', '17:15', '17:30', '17:45']) {
      expect(screen.getByRole('button', { name: `di 6 okt ${time}` })).toHaveClass('is-span')
    }
    expect(screen.getByTestId('booking-summary')).toHaveTextContent('di 6 okt 16:45–18:00')
  } finally {
    vi.useRealTimers()
  }
})

test('a service added in the dashboard can be booked; a hidden one is not offered', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  loadServices.mockResolvedValue([
  { id: 'cut', price: '€27,50', minutes: 45, name: { nl: 'Knippen', en: 'Cut' }, detail: { nl: 'Haar', en: 'Hair' }, sort: 1, active: true },
  { id: 'beard', price: '€20', minutes: 30, name: { nl: 'Baard', en: 'Beard' }, detail: { nl: '', en: '' }, sort: 2, active: true },
  { id: 'both', price: '€35', minutes: 75, name: { nl: 'Knippen + baard', en: 'Cut + beard' }, detail: { nl: '', en: '' }, sort: 3, active: true },
  { id: 'kids', price: '€15', minutes: 30, name: { nl: 'Kinderen knippen', en: 'Kids cut' }, detail: { nl: 'Tot 12 jaar', en: 'Up to 12' }, sort: 4, active: true },
  { id: 'old', price: '€99', minutes: 60, name: { nl: 'Oude dienst', en: '' }, detail: { nl: '', en: '' }, sort: 5, active: false },
])
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    const kids = await screen.findByRole('button', { name: /^Kinderen knippen \d+ min · €/ })
    expect(screen.queryByRole('button', { name: 'Oude dienst' })).not.toBeInTheDocument()
    await user.click(kids)
    expect(screen.getByTestId('booking-summary')).toHaveTextContent('Kinderen knippen · 30 min')
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    await user.type(screen.getByLabelText('Naam'), 'Sam')
    await user.type(screen.getByLabelText('E-mail'), 'sam@mail.nl')
    await user.type(screen.getByLabelText('Telefoon'), '06 12345678')
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    expect(submitBook).toHaveBeenCalledWith(expect.objectContaining({ service: 'kids', slot: '2026-10-06T09:00:00' }))
  } finally {
    vi.useRealTimers()
  }
})

test('a booking that went through opens a popup with everything about it', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  submitBook.mockResolvedValue({ ok: true, sent: true })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: /^Knippen \d+ min · €/ }))
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    await user.type(screen.getByLabelText('Naam'), 'Sam de Boer')
    await user.type(screen.getByLabelText('E-mail'), 'sam@mail.nl')
    await user.type(screen.getByLabelText('Telefoon'), '06 12345678')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    const dialog = await screen.findByRole('dialog', { name: 'Je afspraak staat vast' })
    expect(dialog).toHaveTextContent('Bedankt Sam, je boeking is binnen.')
    expect(dialog).toHaveTextContent('Knippen · 45 min')
    expect(dialog).toHaveTextContent('dinsdag 6 oktober 2026')
    expect(dialog).toHaveTextContent('09:00–09:45')
    expect(dialog).toHaveTextContent('Ferdinandstraat 21, 4571 AN Axel')
    expect(dialog).toHaveTextContent('We hebben een bevestiging gemaild naar sam@mail.nl')
    expect(dialog).toHaveTextContent('Kijk even bij spam')
    expect(screen.getByRole('button', { name: 'Sluiten' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // The line under the form stays as a reminder.
    expect(screen.getByRole('status')).toHaveTextContent('Je afspraak staat vast.')
  } finally {
    vi.useRealTimers()
  }
})

test('the popup is honest when the confirmation mail could not be sent', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  submitBook.mockResolvedValue({ ok: true, sent: false })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: /^Knippen \d+ min · €/ }))
    await user.click(screen.getByRole('button', { name: 'di 6 okt 09:00' }))
    await user.type(screen.getByLabelText('Naam'), 'Sam')
    await user.type(screen.getByLabelText('E-mail'), 'sam@mail.nl')
    await user.type(screen.getByLabelText('Telefoon'), '06 12345678')
    await user.click(screen.getByRole('button', { name: 'Boeken' }))
    const dialog = await screen.findByRole('dialog', { name: 'Je afspraak staat vast' })
    expect(dialog).toHaveTextContent('de bevestigingsmail kon niet worden verstuurd')
    expect(dialog).not.toHaveTextContent('We hebben een bevestiging gemaild')
    await user.click(screen.getByRole('button', { name: 'Sluiten' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

test('a phone shows the whole week, with the start time in every free quarter-hour', async () => {
  window.history.replaceState(null, '', '/?lang=nl')
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-05T12:00:00'))
  const wide = window.matchMedia
  // A narrow screen, without the reduced-motion preference.
  window.matchMedia = ((query: string) => ({ ...wide(query), matches: query.includes('max-width') })) as typeof window.matchMedia
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  try {
    render(
      <LanguageProvider>
        <BookingForm />
      </LanguageProvider>,
    )
    await user.click(screen.getByRole('button', { name: /^Knippen \d+ min · €/ }))
    // Several days of the week side by side, and no day-by-day arrows.
    const tuesday = screen.getByRole('button', { name: 'di 6 okt 09:00' })
    expect(screen.getByRole('button', { name: 'wo 7 okt 09:00' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'vr 9 okt 09:00' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Volgende dag' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Volgende week' })).toBeInTheDocument()
    expect(tuesday).toHaveTextContent('09:00')
    expect(screen.getByRole('button', { name: 'di 6 okt 09:15' })).toHaveTextContent('09:15')
    // The key says what the colours mean; nothing is chosen yet.
    expect(screen.getByText('jouw keuze')).toBeInTheDocument()
    const line = screen.getAllByRole('status').find((item) => item.className.includes('agenda-picked'))!
    expect(line).toHaveTextContent('Tik op een vrije tijd om die te kiezen.')
    await user.click(tuesday)
    expect(tuesday).toHaveAttribute('aria-pressed', 'true')
    expect(line).toHaveTextContent('Gekozen')
    expect(line).toHaveTextContent('di 6 okt 09:00–09:45')
    // The quarter-hours the appointment covers no longer offer their own time.
    expect(screen.getByRole('button', { name: 'di 6 okt 09:15' })).toHaveTextContent('')
    // The chosen line is a button that glides down to the fields.
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    await user.click(screen.getByRole('button', { name: 'Gekozen: di 6 okt 09:00–09:45. Vul je gegevens in' }))
    expect(scrolled).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    expect((scrolled.mock.contexts[0] as HTMLElement).className).toBe('booking-fields')
  } finally {
    window.matchMedia = wide
    vi.useRealTimers()
  }
})
