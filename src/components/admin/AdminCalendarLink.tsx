import { useState } from 'react'
import { subscribeLinks } from '../../calendar-feed'
import { loadCalendarLink, type CalendarLink } from '../../planning-api'

type State =
  | { kind: 'closed' }
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'open'; link: CalendarLink; copied: boolean; checkedAt: Date; checking: boolean; checkFailed: boolean }

const APPS: { id: string; label: string }[] = [
  { id: 'google', label: 'Google Agenda' },
  { id: 'outlook', label: 'Outlook' },
  { id: 'apple', label: 'iPhone / Mac' },
]

/** "zojuist", "12 min geleden", "3 uur geleden", "2 dagen geleden". */
export function ago(iso: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000))
  if (minutes < 2) return 'zojuist'
  if (minutes < 60) return `${minutes} min geleden`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} uur geleden`
  const days = Math.round(hours / 24)
  return `${days} ${days === 1 ? 'dag' : 'dagen'} geleden`
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

function clock(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** The appointments and closed times in Bjorn's own Google Calendar, Outlook or iPhone, as a subscription. */
export function AdminCalendarLink() {
  const [state, setState] = useState<State>({ kind: 'closed' })

  async function open() {
    setState({ kind: 'loading' })
    try {
      const link = await loadCalendarLink()
      setState({ kind: 'open', link, copied: false, checkedAt: new Date(), checking: false, checkFailed: false })
    } catch {
      setState({ kind: 'failed' })
    }
  }

  /** Reads again what is in the feed and when each calendar last came for it. */
  async function check() {
    if (state.kind !== 'open' || state.checking) return
    setState({ ...state, checking: true, checkFailed: false })
    try {
      const link = await loadCalendarLink()
      setState({ kind: 'open', link, copied: state.copied, checkedAt: new Date(), checking: false, checkFailed: false })
    } catch {
      setState({ ...state, checking: false, checkFailed: true })
    }
  }

  async function copy() {
    if (state.kind !== 'open') return
    try {
      await navigator.clipboard.writeText(state.link.url)
      setState({ ...state, copied: true })
    } catch {
      /* the field stays selectable */
    }
  }

  return (
    <section className="admin-calendar-link" aria-label="Agenda koppelen">
      <p className="admin-hours-title">Agenda koppelen</p>
      {state.kind !== 'open' ? (
        <>
          <p className="admin-hint">
            Zie de afspraken en wat je zelf dichtzet ook in je eigen Google Agenda, Outlook of iPhone-agenda.
          </p>
          <button type="button" className="admin-calendar-open" disabled={state.kind === 'loading'} onClick={() => void open()}>
            {state.kind === 'loading' ? 'Laden…' : 'Koppelen aan Google of Outlook'}
          </button>
          {state.kind === 'failed' ? <p role="alert">Link ophalen mislukt. Probeer het nog eens.</p> : null}
        </>
      ) : (
        (() => {
          const { link } = state
          const links = subscribeLinks(link.url, link.name)
          const now = state.checkedAt
          return (
            <>
              <div className="admin-calendar-apps">
                <a href={links.google} target="_blank" rel="noreferrer">
                  Google Agenda
                </a>
                <a href={links.outlook} target="_blank" rel="noreferrer">
                  Outlook
                </a>
                <a href={links.apple}>iPhone / Mac</a>
              </div>

              <div className="admin-calendar-status" role="status">
                <p>
                  <strong>
                    Klaar om op te halen: {count(link.bookings, 'afspraak', 'afspraken')} en{' '}
                    {count(link.blocks, 'eigen blok', 'eigen blokken')}.
                  </strong>
                </p>
                {link.fetches ? (
                  <ul>
                    {APPS.map((app) => {
                      const seen = link.fetches?.find((item) => item.app === app.id)
                      return (
                        <li key={app.id} className={seen ? 'is-seen' : undefined}>
                          <span>{app.label}</span>
                          <em>{seen ? `opgehaald ${ago(seen.at, now)}` : 'nog niet opgehaald'}</em>
                        </li>
                      )
                    })}
                  </ul>
                ) : null}
                <div className="admin-calendar-check">
                  <button type="button" disabled={state.checking} onClick={() => void check()}>
                    {state.checking ? 'Controleren…' : 'Controleer agenda’s'}
                  </button>
                  <span>Gecontroleerd om {clock(state.checkedAt)}</span>
                </div>
                {state.checkFailed ? <p role="alert">Controleren mislukt. Probeer het nog eens.</p> : null}
              </div>

              <label className="admin-calendar-url">
                <span>Of plak deze link bij "agenda toevoegen via URL"</span>
                <input readOnly value={link.url} onFocus={(event) => event.currentTarget.select()} />
              </label>
              <button type="button" className="admin-calendar-copy" onClick={() => void copy()}>
                {state.copied ? 'Gekopieerd' : 'Link kopiëren'}
              </button>
              <p className="admin-hint">
                Google en Outlook halen de agenda zelf op: Google ongeveer twee keer per dag, Outlook elke paar uur. Dat
                is van hieruit niet te versnellen. Wat hierboven klaarstaat, staat na de volgende keer ophalen ook daar.
                Deel de link met niemand: wie hem heeft, ziet alle afspraken met namen en telefoonnummers. Een nieuw
                admin-wachtwoord maakt een nieuwe link.
              </p>
            </>
          )
        })()
      )}
    </section>
  )
}
