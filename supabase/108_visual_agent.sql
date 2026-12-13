-- The visual agent (docs/draft-visuals-design.md): a run that reads a finished article and adds screenshots, charts and diagrams.
-- Runs on its own from the app (README, Migrations run on their own). Safe to run twice.
--
-- agent_runs: one row per run of an agent. The runtime saves the Claude conversation (messages) after each turn and
--   pauses (waiting_on) while the Fly worker makes images, so a crashed job picks up where it stopped. state holds the
--   placements, notes and counters. Members read. Only the server writes.
-- page_shots: the cache of page screenshots, by url + focus, so the same page is not pictured twice. Server only.
-- writer_images: a row can now belong to a run instead of a draft (run_id, with version 0), and a screenshot row
--   keeps what the worker saw on the page (focus, page_title, final_url, focus_found, cache_key).

create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('visuals')),
  doc_id uuid not null references public.docs (id) on delete cascade,
  draft_id uuid references public.writer_drafts (id) on delete set null,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  messages jsonb not null default '[]',             -- the Claude conversation so far
  waiting_on jsonb,                                 -- the images the run waits for, null when it is not waiting
  waiting_since timestamptz,
  state jsonb not null default '{}',                -- placements, notes, counters
  turns int not null default 0,
  cost_usd numeric not null default 0,
  errors int not null default 0,                    -- model errors in a row
  result jsonb,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists agent_runs_doc_idx on public.agent_runs (doc_id, created_at desc);
create index if not exists agent_runs_running_idx on public.agent_runs (updated_at) where status = 'running';
-- One running run per article and kind: two starts at once (two clicks, Write draft and an MCP call) can't both win.
create unique index if not exists agent_runs_one_running_idx on public.agent_runs (doc_id, kind) where status = 'running';

alter table public.agent_runs enable row level security;
drop policy if exists "agent runs read" on public.agent_runs;
create policy "agent runs read" on public.agent_runs for select using (public.has_role(workspace_id, 'viewer'));

create table if not exists public.page_shots (
  key text primary key,                             -- hash of url + focus
  url text,
  focus text,
  path text,                                        -- the file in the doc-images bucket
  width int,
  height int,
  page_title text,
  final_url text,
  focus_found boolean,
  taken_at timestamptz not null default now()
);
alter table public.page_shots enable row level security;

-- ─────────────── run images in writer_images ───────────────
alter table public.writer_images alter column draft_id drop not null;
alter table public.writer_images add column if not exists run_id uuid references public.agent_runs (id) on delete cascade;
alter table public.writer_images add column if not exists focus text;
alter table public.writer_images add column if not exists page_title text;
alter table public.writer_images add column if not exists final_url text;
alter table public.writer_images add column if not exists focus_found boolean;
alter table public.writer_images add column if not exists cache_key text;
alter table public.writer_images drop constraint if exists writer_images_owner_check;
alter table public.writer_images add constraint writer_images_owner_check check (draft_id is not null or run_id is not null);
create unique index if not exists writer_images_run_n_idx on public.writer_images (run_id, n) where run_id is not null;

-- ─────────────── the worker's lease ───────────────
-- As in 057, plus images of a run that is still running (a run's images are left alone once it is done or failed).
create or replace function public.lease_writer_image(p_worker text, p_lease_seconds int default 90)
returns setof public.writer_images language sql security definer set search_path = '' as $$
  update public.writer_images i set status = 'working', attempts = i.attempts + 1, locked_by = p_worker,
    locked_until = now() + make_interval(secs => p_lease_seconds), updated_at = now()
  where i.id = (
    select q.id from public.writer_images q
    left join public.writer_drafts d on d.id = q.draft_id
    left join public.agent_runs r on r.id = q.run_id
    where ((q.run_id is null and d.status = 'generating' and d.version = q.version)
        or (q.run_id is not null and r.status = 'running'))
      and (q.status = 'queued' or (q.status = 'working' and q.locked_until < now() and q.attempts < 3))
    order by q.created_at, q.n
    limit 1
    for update of q skip locked
  )
  returning i.*;
$$;
revoke execute on function public.lease_writer_image(text, int) from public, anon, authenticated;
