-- When each calendar app (Google, Outlook, Apple) last fetched the agenda feed,
-- so the dashboard can show that the two calendars are in step.
create table if not exists calendar_fetches (
  app text primary key,
  fetched_at timestamptz not null,
  events integer not null default 0
);

-- Only the edge functions (service role) read and write it.
alter table calendar_fetches enable row level security;
