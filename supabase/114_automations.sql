-- Automations (src/lib/zippieTasks.ts): what starts one, the steps it works through, and every run.
-- After 113_zippie_tasks.sql. Safe to run twice; the worker runs it on its own (migrationsServer.ts).

alter table public.zippie_tasks add column if not exists trigger text not null default 'manual';
alter table public.zippie_tasks add column if not exists event text;                     -- for trigger 'event': an EVENTS key
alter table public.zippie_tasks add column if not exists brand_id uuid references public.brands (id) on delete set null; -- only that brand's events
alter table public.zippie_tasks add column if not exists steps jsonb not null default '[]'::jsonb;
alter table public.zippie_tasks alter column prompt set default '';
alter table public.zippie_tasks alter column active set default false;                   -- a new automation is a draft until it's turned on
do $$ begin
  alter table public.zippie_tasks add constraint zippie_tasks_trigger check (trigger in ('manual', 'schedule', 'event'));
exception when duplicate_object then null; end $$;
-- Automations from 113 kept one instruction and a repeat: their schedule is their trigger, their instruction their first step.
update public.zippie_tasks set trigger = 'schedule' where repeat <> 'manual' and trigger = 'manual';
update public.zippie_tasks
  set steps = jsonb_build_array(jsonb_build_object('id', 's1', 'type', 'ask', 'prompt', prompt, 'skill', skill))
  where steps = '[]'::jsonb and prompt <> '';
create index if not exists zippie_tasks_event on public.zippie_tasks (workspace_id, event) where active and trigger = 'event';

-- One row per run. The worker moves it one step at a time; a Wait step parks it until resume_at.
create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.zippie_tasks (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  thread_id uuid references public.ask_threads (id) on delete set null,   -- the run's chat, made at its first Ask Zippie step
  status text not null default 'queued' check (status in ('queued', 'running', 'waiting', 'done', 'failed')),
  step int not null default 0,                                            -- the next step to do, counted from 0
  started_by text not null default 'manual' check (started_by in ('manual', 'schedule', 'event')),
  event text,
  payload jsonb,                                                          -- the event's details, read by the first Ask Zippie step
  steps jsonb not null default '[]'::jsonb,                               -- the steps as they were when the run started
  resume_at timestamptz,
  error text,
  log jsonb not null default '[]'::jsonb,                                 -- [{ step, ok, note, at }]
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists automation_runs_task on public.automation_runs (task_id, created_at desc);
alter table public.automation_runs enable row level security;
drop policy if exists "automation runs read" on public.automation_runs;
create policy "automation runs read" on public.automation_runs for select using (public.has_role(workspace_id, 'viewer'));
