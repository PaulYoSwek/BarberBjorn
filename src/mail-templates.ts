import { CONTACT, copy, type Lang } from './content.ts'

export type MailKey = 'thanks' | 'received' | 'accepted' | 'declined' | 'moved' | 'reminder' | 'review'

export const MAIL_KEYS: MailKey[] = ['thanks', 'received', 'accepted', 'declined', 'moved', 'reminder', 'review']

/** Dashboard names for the templates. */
export const MAIL_LABEL: Record<MailKey, string> = {
  thanks: 'Bedankt voor je boeking',
  received: 'Aanvraag ander tijdstip ontvangen',
  accepted: 'Ander tijdstip bevestigd',
  declined: 'Ander tijdstip geweigerd',
  moved: 'Afspraak verplaatst',
  reminder: 'Herinnering, een dag vooraf',
  review: 'Na afloop: alles naar wens? + review',
}

const ADDRESS = CONTACT.addressLine

/**
 * Starting texts for every mail. Bjorn can change them under Settings; these
 * are used until he does, and whenever a stored template is missing.
 * Placeholders: {{name}} {{service}} {{date}} {{time}}.
 */
export const MAIL_TEMPLATES: Record<MailKey, Record<Lang, { subject: string; body: string }>> = {
  thanks: {
    nl: {
      subject: 'Je afspraak bij Bjorn’s Barber staat vast',
      body: `Hoi {{name}},

Bedankt voor je boeking. Je afspraak staat vast:

{{service}}
{{date}} om {{time}}
${ADDRESS}

Lukt het toch niet? Stuur even een mail terug, dan zoeken we een ander moment.

Tot dan,
Bjorn`,
    },
    en: {
      subject: 'Your appointment at Bjorn’s Barber is booked',
      body: `Hi {{name}},

Thanks for booking. Your appointment is set:

{{service}}
{{date}} at {{time}}
${ADDRESS}

Can't make it after all? Just reply to this mail and we'll find another time.

See you then,
Bjorn`,
    },
  },
  received: {
    nl: {
      subject: 'We hebben je aanvraag ontvangen',
      body: `Hoi {{name}},

Bedankt voor je aanvraag. Je vroeg om:

{{service}}
{{date}} om {{time}}

Bjorn kijkt of dat past en je krijgt zo snel mogelijk een mail of het doorgaat.

Groet,
Bjorn`,
    },
    en: {
      subject: 'We received your request',
      body: `Hi {{name}},

Thanks for your request. You asked for:

{{service}}
{{date}} at {{time}}

Bjorn will check whether that works and you'll get a mail as soon as possible.

Best,
Bjorn`,
    },
  },
  accepted: {
    nl: {
      subject: 'Je afspraak bij Bjorn’s Barber is bevestigd',
      body: `Hoi {{name}},

Goed nieuws: je gevraagde tijd past. Je afspraak staat vast:

{{service}}
{{date}} om {{time}}
${ADDRESS}

Tot dan,
Bjorn`,
    },
    en: {
      subject: 'Your appointment at Bjorn’s Barber is confirmed',
      body: `Hi {{name}},

Good news: the time you asked for works. Your appointment is set:

{{service}}
{{date}} at {{time}}
${ADDRESS}

See you then,
Bjorn`,
    },
  },
  declined: {
    nl: {
      subject: 'Dat tijdstip lukt helaas niet',
      body: `Hoi {{name}},

{{date}} om {{time}} lukt helaas niet. Kies een vrije tijd op de site, of stuur een mail terug, dan zoeken we samen een ander moment.

Groet,
Bjorn`,
    },
    en: {
      subject: "That time doesn't work, sorry",
      body: `Hi {{name}},

{{date}} at {{time}} doesn't work, sorry. Pick a free time on the site, or reply to this mail and we'll find another moment together.

Best,
Bjorn`,
    },
  },
  moved: {
    nl: {
      subject: 'Je afspraak bij Bjorn’s Barber is verplaatst',
      body: `Hoi {{name}},

Je afspraak is verplaatst naar een nieuw moment:

{{service}}
{{date}} om {{time}}
${ADDRESS}

Past dit niet? Stuur even een mail terug, dan zoeken we een ander moment.

Tot dan,
Bjorn`,
    },
    en: {
      subject: 'Your appointment at Bjorn’s Barber has moved',
      body: `Hi {{name}},

Your appointment has moved to a new time:

{{service}}
{{date}} at {{time}}
${ADDRESS}

Doesn't this work for you? Just reply to this mail and we'll find another time.

See you then,
Bjorn`,
    },
  },
  reminder: {
    nl: {
      subject: 'Herinnering: je afspraak op {{date}} om {{time}}',
      body: `Hoi {{name}},

Even een herinnering aan je afspraak bij Bjorn’s Barber:

{{service}}
{{date}} om {{time}}
${ADDRESS}

Lukt het toch niet? Laat het zo snel mogelijk weten door deze mail te beantwoorden.

Tot dan,
Bjorn`,
    },
    en: {
      subject: 'Reminder: your appointment on {{date}} at {{time}}',
      body: `Hi {{name}},

A quick reminder of your appointment at Bjorn’s Barber:

{{service}}
{{date}} at {{time}}
${ADDRESS}

Can't make it after all? Let me know as soon as you can by replying to this mail.

See you then,
Bjorn`,
    },
  },
  review: {
    nl: {
      subject: 'Was alles naar wens bij Bjorn’s Barber?',
      body: `Hoi {{name}},

Bedankt voor je bezoek. Was alles naar wens? Als er iets niet goed was, beantwoord dan gerust deze mail, dan hoor ik het graag.

Tevreden? Dan help je me enorm met een korte review op Google. Het kost een minuutje.

Tot de volgende keer,
Bjorn`,
    },
    en: {
      subject: 'Was everything all right at Bjorn’s Barber?',
      body: `Hi {{name}},

Thanks for coming in. Was everything all right? If something wasn't, just reply to this mail, I'd like to hear it.

Happy with it? A short review on Google would help me a lot. It takes a minute.

See you next time,
Bjorn`,
    },
  },
}

const WEEKDAY_NAMES: Record<Lang, string[]> = {
  nl: ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
}

/** "2026-10-07" → "woensdag 7 oktober" / "Wednesday 7 October". */
export function humanDate(date: string, lang: Lang): string {
  const day = new Date(`${date.slice(0, 10)}T12:00:00Z`)
  if (Number.isNaN(day.getTime())) return date
  const weekday = WEEKDAY_NAMES[lang][day.getUTCDay()]
  const month = copy[lang].months[day.getUTCMonth()]
  return `${weekday} ${day.getUTCDate()} ${month}`
}

/** Which template fits a booking when Bjorn mails it again. */
export function templateFor(booking: { status: string; kind: string }): MailKey {
  if (booking.status === 'declined') return 'declined'
  if (booking.kind === 'custom' && booking.status === 'pending') return 'received'
  if (booking.kind === 'custom') return 'accepted'
  return 'thanks'
}
