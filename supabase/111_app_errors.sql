-- Server errors by ref. The screen shows plain words and a short ref ("Ref N5G6K"); the raw error is saved here under
-- that ref, so it can be found without the server's logs. Kept 30 days (errorsServer.ts deletes older rows).
-- No policies on purpose: only the server, with the secret key, reads and writes it.
create table if not exists public.app_errors (
  ref text primary key,
  "where" text not null,
  message text not null,
  stack text,
  created_at timestamptz not null default now()
);
create index if not exists app_errors_created_at on public.app_errors (created_at);
alter table public.app_errors enable row level security;
