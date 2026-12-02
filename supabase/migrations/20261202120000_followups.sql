-- Automatic mails around an appointment: a reminder the day before and a
-- review request an hour after. Each is stamped when it went out.
alter table bookings add column if not exists reminder_sent_at timestamptz;
alter table bookings add column if not exists review_sent_at timestamptz;

-- The scheduler: every ten minutes the site's own route passes the call on to
-- the function that sends what is due. No key is stored here.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'booking-followups',
  '*/10 * * * *',
  $$
  select net.http_post(
    url := 'https://www.bjornsbarber.nl/api/followups',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  );
  $$
);

-- Every starting mail text, the two new ones included; rows Bjorn already has keep what he wrote in Settings.
insert into mail_templates (key, lang, subject, body) values
  ('thanks', 'nl', 'Je afspraak bij Bjorn’s Barber staat vast', 'Hoi {{name}},

Bedankt voor je boeking. Je afspraak staat vast:

{{service}}
{{date}} om {{time}}
Ferdinandstraat 21, Axel

Lukt het toch niet? Stuur even een mail terug, dan zoeken we een ander moment.

Tot dan,
Bjorn'),
  ('thanks', 'en', 'Your appointment at Bjorn’s Barber is booked', 'Hi {{name}},

Thanks for booking. Your appointment is set:

{{service}}
{{date}} at {{time}}
Ferdinandstraat 21, Axel

Can''t make it after all? Just reply to this mail and we''ll find another time.

See you then,
Bjorn'),
  ('received', 'nl', 'We hebben je aanvraag ontvangen', 'Hoi {{name}},

Bedankt voor je aanvraag. Je vroeg om:

{{service}}
{{date}} om {{time}}

Bjorn kijkt of dat past en je krijgt zo snel mogelijk een mail of het doorgaat.

Groet,
Bjorn'),
  ('received', 'en', 'We received your request', 'Hi {{name}},

Thanks for your request. You asked for:

{{service}}
{{date}} at {{time}}

Bjorn will check whether that works and you''ll get a mail as soon as possible.

Best,
Bjorn'),
  ('accepted', 'nl', 'Je afspraak bij Bjorn’s Barber is bevestigd', 'Hoi {{name}},

Goed nieuws: je gevraagde tijd past. Je afspraak staat vast:

{{service}}
{{date}} om {{time}}
Ferdinandstraat 21, Axel

Tot dan,
Bjorn'),
  ('accepted', 'en', 'Your appointment at Bjorn’s Barber is confirmed', 'Hi {{name}},

Good news: the time you asked for works. Your appointment is set:

{{service}}
{{date}} at {{time}}
Ferdinandstraat 21, Axel

See you then,
Bjorn'),
  ('declined', 'nl', 'Dat tijdstip lukt helaas niet', 'Hoi {{name}},

{{date}} om {{time}} lukt helaas niet. Kies een vrije tijd op de site, of stuur een mail terug, dan zoeken we samen een ander moment.

Groet,
Bjorn'),
  ('declined', 'en', 'That time doesn''t work, sorry', 'Hi {{name}},

{{date}} at {{time}} doesn''t work, sorry. Pick a free time on the site, or reply to this mail and we''ll find another moment together.

Best,
Bjorn'),
  ('moved', 'nl', 'Je afspraak bij Bjorn’s Barber is verplaatst', 'Hoi {{name}},

Je afspraak is verplaatst naar een nieuw moment:

{{service}}
{{date}} om {{time}}
Ferdinandstraat 21, Axel

Past dit niet? Stuur even een mail terug, dan zoeken we een ander moment.

Tot dan,
Bjorn'),
  ('moved', 'en', 'Your appointment at Bjorn’s Barber has moved', 'Hi {{name}},

Your appointment has moved to a new time:

{{service}}
{{date}} at {{time}}
Ferdinandstraat 21, Axel

Doesn''t this work for you? Just reply to this mail and we''ll find another time.

See you then,
Bjorn'),
  ('reminder', 'nl', 'Herinnering: je afspraak op {{date}} om {{time}}', 'Hoi {{name}},

Even een herinnering aan je afspraak bij Bjorn’s Barber:

{{service}}
{{date}} om {{time}}
Ferdinandstraat 21, Axel

Lukt het toch niet? Laat het zo snel mogelijk weten door deze mail te beantwoorden.

Tot dan,
Bjorn'),
  ('reminder', 'en', 'Reminder: your appointment on {{date}} at {{time}}', 'Hi {{name}},

A quick reminder of your appointment at Bjorn’s Barber:

{{service}}
{{date}} at {{time}}
Ferdinandstraat 21, Axel

Can''t make it after all? Let me know as soon as you can by replying to this mail.

See you then,
Bjorn'),
  ('review', 'nl', 'Was alles naar wens bij Bjorn’s Barber?', 'Hoi {{name}},

Bedankt voor je bezoek. Was alles naar wens? Als er iets niet goed was, beantwoord dan gerust deze mail, dan hoor ik het graag.

Tevreden? Dan help je me enorm met een korte review op Google. Het kost een minuutje.

Tot de volgende keer,
Bjorn'),
  ('review', 'en', 'Was everything all right at Bjorn’s Barber?', 'Hi {{name}},

Thanks for coming in. Was everything all right? If something wasn''t, just reply to this mail, I''d like to hear it.

Happy with it? A short review on Google would help me a lot. It takes a minute.

See you next time,
Bjorn')
on conflict (key, lang) do nothing;
