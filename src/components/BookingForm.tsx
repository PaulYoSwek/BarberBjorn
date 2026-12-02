import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { todayIso, validateBooking, type BookingInput } from '../booking'
import { euroLabel } from '../clients'
import { copy, type ServiceId } from '../content'
import { completeService, offered, SEED_SERVICES, setServiceCatalog, type ServiceInfo } from '../service-catalog'
import { useLang } from '../language'
import { setOpeningHours } from '../seo'
import {
  loadPublicSchedule,
  loadServices,
  subscribeLiveSchedule,
  submitBook,
} from '../planning-api'
import {
  agendaDays,
  defaultSchedule,
  firstBookableDate,
  DEFAULT_MINUTES,
  SERVICE_MINUTES,
  spanStarts,
  type AgendaDay,
  type BookingHold,
  type Schedule,
} from '../schedule'
import { BookedDialog, type Receipt } from './BookedDialog'
import { axisOf, blockStyle, TimeGrid, type GridColumn } from './TimeGrid'

const empty: BookingInput = { service: 'both', name: '', email: '', phone: '', slot: '', kind: 'slot' }
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
/** How often the agenda re-reads the live schedule while it is on screen. */
const REFRESH_MS = 60_000
/** Height of an hour in the agenda: a quarter-hour is a comfortable tap. */
const PX_PER_HOUR = 96
/** On a phone the quarter-hours are a little taller: they are tapped with a thumb and carry their time. */
const PX_PER_HOUR_NARROW = 112
const NARROW = '(max-width: 800px)'

function monthIndex(date: string) {
  return Number(date.slice(5, 7)) - 1
}

function dayStamp(day: AgendaDay, labels: { key: string; label: string }[], short: string[]) {
  const name = labels.find((item) => item.key === day.weekday)?.label ?? day.weekday
  return `${name} ${Number(day.date.slice(8, 10))} ${short[monthIndex(day.date)]}`
}

function minutesOfClock(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

function endClock(time: string, minutes: number): string {
  const [hours, mins] = time.split(':').map(Number)
  const total = hours * 60 + mins + minutes
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function whenStamp(
  slot: string,
  days: AgendaDay[],
  labels: { key: string; label: string }[],
  short: string[],
  minutes: number,
) {
  if (!slot) return ''
  const date = slot.slice(0, 10)
  const time = slot.slice(11, 16)
  const span = minutes > 0 ? `${time}–${endClock(time, minutes)}` : time
  const day = days.find((item) => item.date === date)
  if (day) return `${dayStamp(day, labels, short)} ${span}`
  const weekday = WEEKDAYS[new Date(`${date}T12:00:00`).getDay()]
  const name = labels.find((item) => item.key === weekday)?.label ?? weekday
  return `${name} ${Number(date.slice(8, 10))} ${short[monthIndex(date)]} ${span}`
}

const TAKEN_SIGNALS = new Set(['taken', 'takenError', copy.nl.takenError, copy.en.takenError])

function withSessionHolds(loaded: Schedule, holds: BookingHold[]): Schedule {
  if (holds.length === 0) return loaded
  const bookings = loaded.bookings ?? []
  const seen = new Set(bookings.map((item) => item.start))
  const extra = holds.filter((item) => !seen.has(item.start))
  if (extra.length === 0) return loaded
  return { ...loaded, bookings: [...bookings, ...extra] }
}

function shownSubmitError(error: string, taken: string) {
  return TAKEN_SIGNALS.has(error) ? taken : error
}

export function BookingForm() {
  const { t, lang } = useLang()
  const [input, setInput] = useState<BookingInput>(empty)
  const [errors, setErrors] = useState<Partial<Record<keyof BookingInput, string>>>({})
  const [status, setStatus] = useState<'book' | ''>('')
  const [submitError, setSubmitError] = useState('')
  const [schedule, setSchedule] = useState<Schedule>(defaultSchedule)
  const [minutes, setMinutes] = useState<Record<ServiceId, number> | null>(null)
  const [services, setServices] = useState<ServiceInfo[]>(SEED_SERVICES)
  const inputRef = useRef(input)
  inputRef.current = input
  /** The day in focus; empty means "the first day with a free time". */
  const [pickedDate, setPickedDate] = useState('')
  const [hover, setHover] = useState('')
  // Phones show the same week as wider screens, with the start time written in every free quarter-hour.
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches)
  const [latched, setLatched] = useState(false)
  /** The booking that just went through, shown in a popup until it is closed. */
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const fieldsRef = useRef<HTMLDivElement>(null)
  const axisStartRef = useRef(9 * 60)

  useEffect(() => {
    const query = window.matchMedia(NARROW)
    const onChange = () => setNarrow(query.matches)
    query.addEventListener?.('change', onChange)
    return () => query.removeEventListener?.('change', onChange)
  }, [])
  const busy = useRef(false)
  const [sending, setSending] = useState(false)
  const sessionHolds = useRef<BookingHold[]>([])
  const refreshRef = useRef<() => void>(() => {})

  const edit = (next: BookingInput) => {
    setLatched(false)
    setInput(next)
  }

  useEffect(() => {
    let cancelled = false
    let generation = 0
    function refresh() {
      const mine = ++generation
      loadPublicSchedule()
        .then((next) => {
          if (cancelled || mine !== generation) return
          setSchedule(withSessionHolds(next, sessionHolds.current))
          setOpeningHours(next.week)
        })
        .catch(() => {})
    }
    refreshRef.current = refresh
    refresh()
    // Another tab on this device (the dashboard) changed something.
    const stop = subscribeLiveSchedule(refresh)
    // Coming back to the tab or window: someone else may have booked, or the dashboard closed a time.
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    // And every minute while the page is open, for a dashboard on another device.
    const timer = window.setInterval(onVisible, REFRESH_MS)
    loadServices()
      .then((rows) => {
        if (cancelled || rows.length === 0) return
        const next: Record<ServiceId, number> = {}
        for (const row of rows) next[row.id] = row.minutes
        setServiceCatalog(rows)
        setServices(rows.map(completeService))
        setMinutes(next)
      })
      .catch(() => {})
    return () => {
      cancelled = true
      stop()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      window.clearInterval(timer)
    }
  }, [])

  const agendaExtra = useMemo(
    () => ({
      week: schedule.week,
      exceptions: schedule.exceptions,
      blocks: schedule.blocks,
      bookings: schedule.bookings,
      ...(minutes ? { minutes } : {}),
    }),
    [schedule, minutes],
  )
  const choices = useMemo(() => offered(services), [services])

  // The chosen service was hidden or removed in the dashboard: fall back to one that is offered.
  useEffect(() => {
    if (choices.length === 0 || choices.some((item) => item.id === input.service)) return
    const next = choices.find((item) => item.id === 'both') ?? choices[0]
    setInput((current) => ({ ...current, service: next.id, slot: current.kind === 'slot' ? '' : current.slot }))
  }, [choices, input.service])

  const days = useMemo(
    () => agendaDays(input.service, new Date(), agendaExtra),
    [input.service, agendaExtra],
  )
  const byDate = useMemo(() => new Map(days.map((day) => [day.date, day])), [days])
  // A picked day that lost its last free time (someone booked, hours changed) falls back to the first free one.
  // The day in focus: the one tapped in the month, else the first with a free time.
  const picked = byDate.has(pickedDate) ? pickedDate : (firstBookableDate(days) ?? days[0].date)
  const focusIndex = Math.max(0, days.findIndex((day) => day.date === picked))
  const weekDays = days.slice(Math.floor(focusIndex / 7) * 7, Math.floor(focusIndex / 7) * 7 + 7)
  const shownDays = weekDays
  const pxPerHour = narrow ? PX_PER_HOUR_NARROW : PX_PER_HOUR
  const weekIndex = Math.floor(focusIndex / 7)
  const lastWeekIndex = Math.floor((days.length - 1) / 7)
  const weekBack = weekIndex > 0
  const weekForward = weekIndex < lastWeekIndex
  /** Moves the day in focus by a number of days, staying inside the horizon. */
  const shiftFocus = (delta: number) => {
    const next = days[Math.min(days.length - 1, Math.max(0, focusIndex + delta))]
    setPickedDate(next.date)
  }
  const todayDate = todayIso()

  // A chosen start that no longer fits (someone else booked, hours changed) is let go.
  useEffect(() => {
    if (input.kind !== 'slot' || !input.slot) return
    const day = days.find((item) => item.date === input.slot.slice(0, 10))
    const found = day?.slots.find((item) => item.start === input.slot)
    if (!found || !found.fits || found.taken || found.past) {
      setInput((current) => (current.slot === input.slot ? { ...current, slot: '' } : current))
    }
  }, [days, input.kind, input.slot])

  useEffect(() => {
    setErrors((current) => {
      if (Object.keys(current).length === 0) return current
      const result = validateBooking(inputRef.current, t, todayIso(), new Date(), agendaExtra)
      if (result.ok) return current
      return result.errors
    })
  }, [t, agendaExtra])

  const setService = (next: ServiceId) => {
    edit({ ...input, service: next, slot: '' })
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy.current || latched) return
    const result = validateBooking(input, t, todayIso(), new Date(), agendaExtra)
    if (!result.ok) {
      setErrors(result.errors)
      setStatus('')
      setSubmitError('')
      return
    }
    busy.current = true
    setSending(true)
    setErrors({})
    const payload = { ...input, lang }
    try {
      const sent = await submitBook(payload)
      if (!sent.ok) {
        setStatus('')
        setSubmitError(sent.error)
        // The grid is stale when the time was just taken: show the real state.
        if (TAKEN_SIGNALS.has(sent.error)) refreshRef.current()
        return
      }
      setSubmitError('')
      setStatus('book')
      setLatched(true)
      if (input.kind === 'slot' && input.service) {
        const holdMinutes = minutes?.[input.service] ?? SERVICE_MINUTES[input.service] ?? DEFAULT_MINUTES
        const booked = choices.find((item) => item.id === input.service)
        setReceipt({
          name: input.name,
          email: input.email.trim(),
          service: booked?.name[lang] ?? '',
          minutes: holdMinutes,
          price: booked ? euroLabel(booked.price) : '',
          slot: input.slot,
          mailed: sent.sent !== false,
        })
        const hold = { start: input.slot, minutes: holdMinutes }
        sessionHolds.current = [...sessionHolds.current, hold]
        setSchedule((current) => ({
          ...current,
          bookings: [...(current.bookings ?? []), hold],
        }))
        setInput((current) => ({ ...current, slot: '' }))
      }
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  const service = input.service || 'both'
  const duration = minutes?.[service] ?? SERVICE_MINUTES[service] ?? DEFAULT_MINUTES
  const serviceName = choices.find((item) => item.id === service)?.name[lang] ?? ''
  const when = whenStamp(input.slot, days, t.days, t.monthShort, duration)
  // The cells an appointment would cover: the chosen start, or the start under the pointer.
  const covered = new Set(input.kind === 'slot' && input.slot ? spanStarts(input.slot, duration) : [])
  const previewed = new Set(hover && hover !== input.slot ? spanStarts(hover, duration) : [])

  // Open the grid at the first free start of the day in focus, an hour of context above it.
  const firstFree = days[focusIndex]?.slots.find((slot) => slot.fits && !slot.taken && !slot.past)?.time
  useEffect(() => {
    const box = scrollRef.current
    if (!box || !firstFree) return
    const top = ((minutesOfClock(firstFree) - axisStartRef.current) / 60) * pxPerHour
    box.scrollTop = Math.max(0, top - pxPerHour * 0.75)
  }, [firstFree, picked, pxPerHour])

  const dayHours = (day: AgendaDay) =>
    day.closed || day.slots.length === 0
      ? undefined
      : { open: day.slots[0].time, close: endClock(day.slots[day.slots.length - 1].time, 15) }
  const axis = axisOf(shownDays.map((day) => ({ hours: dayHours(day) })))
  axisStartRef.current = axis.start
  const gridColumns: GridColumn[] = shownDays.map((day) => {
    const label = dayStamp(day, t.days, t.monthShort)
    const weekday = t.days.find((item) => item.key === day.weekday)?.label ?? day.weekday
    return {
      key: day.date,
      className: day.date === todayDate ? 'is-today' : undefined,
      hours: dayHours(day),
      header: (
        <>
          <span className="tg-day">{weekday}</span>
          <strong className="tg-num">{Number(day.date.slice(8, 10))}</strong>
        </>
      ),
      children: day.slots.map((slot) => {
        const blocked = !slot.fits || slot.taken || slot.past
        const on = input.slot === slot.start
        const inSpan = !on && covered.has(slot.start)
        const inPreview = !on && !inSpan && previewed.has(slot.start)
        // Black only where the dashboard shows closed or booked; a start that is open
        // but too short for the chosen service is greyed out like a past time.
        const kind = slot.past
          ? 'is-past'
          : slot.held
            ? 'is-taken'
            : slot.taken || !slot.fits
              ? 'is-nofit'
              : undefined
        // A phone column is too narrow for "14:00–14:45" and has no hover: every free
        // quarter-hour simply says when it starts, so it reads as something to tap.
        const text = narrow
          ? blocked || inSpan
            ? ''
            : slot.time
          : on
            ? `${slot.time}–${endClock(slot.time, duration)}`
            : slot.start === hover && !blocked
              ? `${slot.time}–${endClock(slot.time, duration)}`
              : ''
        return (
          <button
            key={slot.start}
            type="button"
            aria-label={`${label} ${slot.time}`}
            title={kind === 'is-nofit' ? (slot.fits ? t.noFitHint : t.noFitError) : undefined}
            aria-pressed={on}
            disabled={blocked}
            className={
              ['tg-cell', on ? 'is-on' : undefined, inSpan ? 'is-span' : undefined, inPreview ? 'is-preview' : undefined, kind]
                .filter(Boolean)
                .join(' ')
            }
            style={blockStyle(slot.time, 15, axis.start, pxPerHour)}
            onMouseEnter={() => {
              if (!blocked) setHover(slot.start)
            }}
            onMouseLeave={() => setHover('')}
            onFocus={() => {
              if (!blocked) setHover(slot.start)
            }}
            onBlur={() => setHover('')}
            onClick={() => edit({ ...input, slot: slot.start })}
          >
            {text}
          </button>
        )
      }),
    }
  })

  return (
    <section id="afspraak" className="booking">
      <form onSubmit={onSubmit}>
        <div className="booking-top">
          <p className="kicker">{t.bookKicker}</p>
          <h2>{t.bookTitle}</h2>
          <p>{t.bookIntro}</p>
          <div
            className="booking-services"
            role="group"
            aria-label={t.serviceLabel}
            style={{ '--service-cols': choices.length === 4 ? 2 : Math.min(3, Math.max(1, choices.length)) } as CSSProperties}
          >
            {choices.map((item) => {
              const mins = minutes?.[item.id] ?? item.minutes
              const on = input.service === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={on}
                  className={on ? 'is-on' : undefined}
                  onClick={() => setService(item.id)}
                >
                  {item.name[lang]}{' '}
                  <span>
                    {mins} min · {euroLabel(item.price)}
                  </span>
                  {item.detail[lang] ? <small>{item.detail[lang]}</small> : null}
                </button>
              )
            })}
          </div>
        </div>
        <div className="agenda-wrap">
                <div className="agenda-main">
                  <div className="agenda-bar">
                    <div className="agenda-week">
                      <button type="button" aria-label={t.weekPrev} disabled={!weekBack} onClick={() => shiftFocus(-7)}>
                        ←
                      </button>
                      <button type="button" aria-label={t.weekNext} disabled={!weekForward} onClick={() => shiftFocus(7)}>
                        →
                      </button>
                    </div>
                    <h4 className="agenda-range">
                      {`${dayStamp(shownDays[0], t.days, t.monthShort)} – ${dayStamp(shownDays[shownDays.length - 1], t.days, t.monthShort)}`}
                    </h4>
                  </div>
                  {narrow ? (
                    <ul className="agenda-key" aria-label={t.agendaKey.hint}>
                      <li className="is-free">{t.agendaKey.free}</li>
                      <li className="is-taken">{t.agendaKey.taken}</li>
                      <li className="is-closed">{t.agendaKey.closed}</li>
                      <li className="is-picked">{t.agendaKey.picked}</li>
                    </ul>
                  ) : null}
                  <div className={`tg-scroll${narrow ? ' is-week-narrow' : ''}`} ref={scrollRef}>
                    <TimeGrid
                      columns={gridColumns}
                      axisStart={axis.start}
                      axisEnd={axis.end}
                      pxPerHour={pxPerHour}
                      closedLabel={t.closedLabel}
                    />
                  </div>
                  {narrow ? (
                    <p className={`agenda-picked${when ? ' is-set' : ''}`} role="status">
                      {when ? (
                        // The next step is below the grid: one tap glides down to the name, mail and phone fields.
                        <button
                          type="button"
                          aria-label={`${t.agendaKey.chosen}: ${when}. ${t.agendaKey.next}`}
                          onClick={() => {
                            const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
                            fieldsRef.current?.scrollIntoView?.({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
                          }}
                        >
                          <span>{t.agendaKey.chosen}</span>
                          <strong>{when}</strong>
                          <em>
                            {t.agendaKey.next}
                            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                              <path d="M8 2.5v10M3.5 8.5 8 13l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
                            </svg>
                          </em>
                        </button>
                      ) : (
                        t.agendaKey.hint
                      )}
                    </p>
                  ) : null}
                </div>
          {errors.slot && <span role="alert">{errors.slot}</span>}
        </div>
        <div className="booking-fields" ref={fieldsRef}>
          <label>
            {t.nameLabel}
            <input value={input.name} autoComplete="name" onChange={(event) => edit({ ...input, name: event.target.value })} />
            {errors.name && <span role="alert">{errors.name}</span>}
          </label>
          <label>
            {t.emailLabel}
            <input type="email" value={input.email} autoComplete="email" onChange={(event) => edit({ ...input, email: event.target.value })} />
            {errors.email && <span role="alert">{errors.email}</span>}
          </label>
          <label>
            {t.phoneLabel}
            <input value={input.phone} type="tel" inputMode="tel" autoComplete="tel" onChange={(event) => edit({ ...input, phone: event.target.value })} />
            {errors.phone && <span role="alert">{errors.phone}</span>}
          </label>
        </div>
        <div className="booking-confirm">
          <p className="booking-summary" data-testid="booking-summary">
            <span>{serviceName}{duration > 0 ? ` · ${duration} min` : ''}</span>
            <strong>{when || t.noTimeYet}</strong>
          </p>
          <button type="submit" disabled={sending} aria-busy={sending}>
            {sending ? t.sendingLabel : t.sendLabel}
          </button>
        </div>
        <p className="booking-privacy">
          {t.privacyNote}{' '}
          <a href={lang === 'en' ? '/privacy?lang=en' : '/privacy'}>{t.privacyLink}</a>
        </p>
        {status === 'book' && (
          <p className="booking-done" role="status">
            {t.bookSuccess}
          </p>
        )}
        {submitError && <p role="alert">{shownSubmitError(submitError, t.takenError)}</p>}
      </form>
      {receipt ? <BookedDialog receipt={receipt} onClose={() => setReceipt(null)} /> : null}
    </section>
  )
}
