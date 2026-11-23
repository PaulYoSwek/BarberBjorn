import { useEffect, useRef } from 'react'
import { CONTACT } from '../content'
import { useLang } from '../language'
import { humanDate } from '../mail-templates'

/** What was just booked, as the visitor entered it. */
export type Receipt = {
  name: string
  email: string
  service: string
  minutes: number
  price: string
  /** Salon wall time, yyyy-mm-ddThh:mm:00. */
  slot: string
  /** False when the server could not send the confirmation mail. */
  mailed: boolean
}

function endClock(time: string, minutes: number): string {
  const [hours, mins] = time.split(':').map(Number)
  const total = hours * 60 + mins + minutes
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** The booking went through: say so unmistakably, with everything the visitor needs to remember. */
export function BookedDialog({ receipt, onClose }: { receipt: Receipt; onClose: () => void }) {
  const { t, lang } = useLang()
  const close = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    close.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const date = receipt.slot.slice(0, 10)
  const time = receipt.slot.slice(11, 16)
  const copy = t.booked

  return (
    <div className="booked-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <section className="booked" role="dialog" aria-modal="true" aria-labelledby="booked-title">
        <span className="booked-check" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="30" height="30">
            <path d="M5 12.5 10 17.5 19.5 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="square" />
          </svg>
        </span>
        <p className="kicker">{copy.kicker}</p>
        <h2 id="booked-title">{copy.title}</h2>
        <p className="booked-lead">{copy.lead.replace('{name}', receipt.name.trim().split(/\s+/)[0] ?? '')}</p>
        <dl className="booked-facts">
          <div>
            <dt>{copy.service}</dt>
            <dd>
              {receipt.service} · {receipt.minutes} min
            </dd>
          </div>
          <div>
            <dt>{copy.date}</dt>
            <dd>
              {humanDate(date, lang)} {date.slice(0, 4)}
            </dd>
          </div>
          <div>
            <dt>{copy.time}</dt>
            <dd>
              {time}–{endClock(time, receipt.minutes)}
            </dd>
          </div>
          {receipt.price ? (
            <div>
              <dt>{copy.price}</dt>
              <dd>{receipt.price}</dd>
            </div>
          ) : null}
          <div>
            <dt>{copy.where}</dt>
            <dd>{CONTACT.addressFull}</dd>
          </div>
        </dl>
        {receipt.mailed ? (
          <p className="booked-mail">
            {copy.mailed} <strong>{receipt.email}</strong>. {copy.spam}
          </p>
        ) : (
          <p className="booked-mail is-missing">{copy.notMailed}</p>
        )}
        <p className="booked-change">
          {copy.change} <a href={CONTACT.phoneHref}>{CONTACT.phone}</a>.
        </p>
        <button ref={close} type="button" className="booked-close" onClick={onClose}>
          {copy.close}
        </button>
      </section>
    </div>
  )
}
