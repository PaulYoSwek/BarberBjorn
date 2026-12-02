-- When each calendar app (Google, Outlook, Apple) last fetched the agenda feed,
-- so the dashboard can show that the two calendars are in step.
create table if not exists calendar_fetches (
  app text primary key,
  fetched_at timestamptz not null,
  events integer not null default 0
);

-- Only the edge functions (service role) read and write it.
alter table calendar_fetches enable row level security;

-- The scheduler waited five seconds for the site and then gave up, although the
-- mails still went out. Give it half a minute so its own log shows the real result.
select cron.schedule(
  'booking-followups',
  '*/10 * * * *',
  $$
  select net.http_post(
    url := 'https://www.bjornsbarber.nl/api/followups',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
