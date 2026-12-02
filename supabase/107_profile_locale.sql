-- The language each person sees the app in (docs/i18n.md). Set from the browser on first sign-in, then from
-- Settings › Profile › Language. Null until then. The app checks the value against its own list.
-- Runs on its own from the app (README, Migrations run on their own). Safe to run twice.

alter table public.profiles add column if not exists locale text check (char_length(locale) <= 10);
