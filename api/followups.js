/**
 * The database scheduler calls this every ten minutes; it passes the call on
 * to the Supabase function that sends the reminder and review mails that are
 * due. The function sends each mail once whoever calls it, so this route
 * needs no secret of its own and none has to live in the database.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false })
    return
  }
  const base = (process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').replace(/\/+$/, '')
  const key = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? ''
  if (!base || !key) {
    res.status(503).json({ ok: false, error: 'unavailable' })
    return
  }
  try {
    const upstream = await fetch(`${base}/functions/v1/booking-followups`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json' },
      body: '{}',
    })
    const body = await upstream.json().catch(() => ({ ok: false }))
    res.setHeader('Cache-Control', 'no-store')
    res.status(upstream.status).json(body)
  } catch {
    res.status(503).json({ ok: false, error: 'unavailable' })
  }
}
