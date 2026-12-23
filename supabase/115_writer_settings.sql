-- The Writer's settings for each brand (src/lib/writerSettings.ts): which house rules it follows, the team's own
-- rules, which writing skills its editors use and which Knowledge pages it reads. Writer › Rules, Skills and
-- Knowledge edit it; the Agentic Writer reads it through loadWriterContext in src/lib/writerServer.ts.
-- The worker runs this file on its own. Safe to run again.
--
-- Members read. Editors write.

create table if not exists public.writer_settings (
  brand_id uuid primary key references public.brands (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 65536),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);
create index if not exists writer_settings_ws on public.writer_settings (workspace_id);

alter table public.writer_settings enable row level security;
drop policy if exists "writer settings read" on public.writer_settings;
drop policy if exists "writer settings add" on public.writer_settings;
drop policy if exists "writer settings edit" on public.writer_settings;
drop policy if exists "writer settings delete" on public.writer_settings;
create policy "writer settings read" on public.writer_settings for select using (public.has_role(workspace_id, 'viewer'));
create policy "writer settings add" on public.writer_settings for insert with check (public.has_role(workspace_id, 'editor'));
create policy "writer settings edit" on public.writer_settings for update using (public.has_role(workspace_id, 'editor')) with check (public.has_role(workspace_id, 'editor'));
create policy "writer settings delete" on public.writer_settings for delete using (public.has_role(workspace_id, 'editor'));

-- The brand must live in the same workspace as the row (same check as runs).
drop trigger if exists writer_settings_brand_matches on public.writer_settings;
create trigger writer_settings_brand_matches before insert or update on public.writer_settings
  for each row execute function public.run_brand_matches();
