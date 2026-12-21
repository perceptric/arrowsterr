-- Zippie's scheduled tasks (src/lib/zippieTasks.ts): a saved instruction Zippie runs on a schedule, or whenever
-- someone presses Run now. Each run is a new chat, marked with its task, so the answer waits in Zippie Chats.
-- Safe to run twice. The worker runs it on its own (migrationsServer.ts); the app hides Scheduled until it has run.

create table if not exists public.zippie_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,   -- runs as this person, with their role
  name text not null check (char_length(name) <= 80),
  prompt text not null check (char_length(prompt) <= 4000),
  skill text check (char_length(skill) <= 200),                    -- a skill key, picked like / in the chat box
  repeat text not null default 'manual' check (repeat in ('manual', 'daily', 'weekdays', 'weekly', 'monthly')),
  weekday smallint check (weekday between 0 and 6),
  monthday smallint check (monthday between 1 and 28),
  hour smallint not null default 9 check (hour between 0 and 23),
  timezone text not null default 'UTC',
  active boolean not null default true,
  next_run_at timestamptz,                                         -- null for a task that only runs on Run now
  last_run_at timestamptz,
  last_status text check (last_status in ('done', 'failed')),
  last_error text,
  last_thread_id uuid references public.ask_threads (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists zippie_tasks_ws on public.zippie_tasks (workspace_id, created_at desc);
create index if not exists zippie_tasks_due on public.zippie_tasks (next_run_at) where active and next_run_at is not null;

alter table public.zippie_tasks enable row level security;
drop policy if exists "zippie tasks read" on public.zippie_tasks;
create policy "zippie tasks read" on public.zippie_tasks for select using (public.has_role(workspace_id, 'viewer'));

-- Each run's chat points back at its task.
alter table public.ask_threads add column if not exists task_id uuid references public.zippie_tasks (id) on delete set null;
create index if not exists ask_threads_task on public.ask_threads (task_id, updated_at desc) where task_id is not null;
