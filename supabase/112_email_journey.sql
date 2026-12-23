-- The emails after the first week (docs/email-flows-plan.md): three new categories people can turn off on their own,
-- and a log of the skills Zippie uses, so "Zippie has skills" only goes to people who haven't tried one.
-- Run this once in Supabase → SQL Editor, after 111_app_errors.sql.

alter table public.notification_prefs add column if not exists milestones boolean not null default true; -- first named, passed a competitor, best week
alter table public.notification_prefs add column if not exists monthly boolean not null default true;    -- the monthly recap
alter table public.notification_prefs add column if not exists updates boolean not null default true;    -- what's new in Arrowsterr

create table if not exists public.skill_uses (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  skill text not null check (char_length(skill) <= 200),
  at timestamptz not null default now()
);
create index if not exists skill_uses_ws on public.skill_uses (workspace_id, at desc);
alter table public.skill_uses enable row level security;
drop policy if exists "skill uses add" on public.skill_uses;
create policy "skill uses add" on public.skill_uses for insert with check (user_id = auth.uid() and public.has_role(workspace_id, 'viewer'));
