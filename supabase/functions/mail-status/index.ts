import { json, rejectUnlessSession, servePost } from '../_shared/http.ts'
import { bjornEmail } from '../_shared/resend.ts'

type Sent = { id?: string; to?: string[] | string; created_at?: string; last_event?: string; subject?: string }

const PAGES = 5
const PAGE_SIZE = 100

function recipients(mail: Sent): string[] {
  const to = Array.isArray(mail.to) ? mail.to : typeof mail.to === 'string' ? [mail.to] : []
  return to.map((item) => item.trim().toLowerCase())
}

function tally(list: Sent[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const mail of list) {
    const event = mail.last_event ?? 'unknown'
    counts[event] = (counts[event] ?? 0) + 1
  }
  return counts
}

/**
 * Dashboard only: what happened to the mails after Resend accepted them.
 * Answers "does Bjorn's own inbox get the new-booking notices?" without
 * anyone having to open the Resend dashboard. Returns counts and dates,
 * never the content or the clients' addresses.
 */
servePost(async (req) => {
  const denied = await rejectUnlessSession(req)
  if (denied) return denied
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) return json(req, 200, { ok: false, error: 'no-key' })
  const owner = bjornEmail().toLowerCase()

  const mails: Sent[] = []
  let after = ''
  for (let page = 0; page < PAGES; page++) {
    const url = `https://api.resend.com/emails?limit=${PAGE_SIZE}${after ? `&after=${after}` : ''}`
    const response = await fetch(url, { headers: { Authorization: `Bearer ${key}` } })
    if (!response.ok) {
      // A sending-only key may not read; say so instead of guessing.
      const detail = (await response.text()).slice(0, 300)
      return json(req, 200, { ok: false, error: 'resend', status: response.status, detail })
    }
    const body = (await response.json()) as { data?: Sent[]; has_more?: boolean }
    const batch = body.data ?? []
    mails.push(...batch)
    const last = batch[batch.length - 1]?.id
    if (!body.has_more || !last) break
    after = last
  }

  const toOwner = mails.filter((mail) => recipients(mail).includes(owner))
  const toClients = mails.filter((mail) => !recipients(mail).includes(owner))
  // Microsoft mailboxes behave differently from the rest; compare them as a group.
  const microsoft = /@(hotmail|outlook|live|msn)\./
  const clientsMicrosoft = toClients.filter((mail) => recipients(mail).some((to) => microsoft.test(to)))

  return json(req, 200, {
    ok: true,
    ownerSet: Boolean(owner),
    scanned: mails.length,
    oldest: mails[mails.length - 1]?.created_at ?? null,
    owner: {
      total: toOwner.length,
      events: tally(toOwner),
      latest: toOwner.slice(0, 12).map((mail) => ({ at: mail.created_at ?? '', event: mail.last_event ?? 'unknown' })),
    },
    clients: { total: toClients.length, events: tally(toClients) },
    clientsMicrosoft: { total: clientsMicrosoft.length, events: tally(clientsMicrosoft) },
  })
})
