-- Drafts from outside Arrowsterr (docs/drafts-api.md): drafts pushed from a person's own AI through the MCP server or
-- /api/v1/drafts, and drafts imported from a file, a Google Doc, a Drive folder or a live page.
-- Runs on its own from the app (README, Migrations run on their own). Safe to run twice.

-- Where a draft came from: null for one made in the app, else 'mcp', 'api', 'upload', 'gdoc', 'drive' or 'url'.
-- external_id is the caller's own id (a file id, a path, a CMS id), so pushing the same draft again updates it.
-- source_url is the page or document it was read from.
alter table public.docs add column if not exists source text;
alter table public.docs add column if not exists external_id text;
alter table public.docs add column if not exists source_url text;
create unique index if not exists docs_workspace_external_idx on public.docs (workspace_id, external_id) where external_id is not null;

-- A Google Drive folder a brand syncs into Drafts. Each Google Doc in it becomes a draft, and the daily run reads the
-- folder again: a new doc is added, and a changed doc updates its draft unless someone edited that draft in the app.
create table if not exists public.draft_syncs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  site_id uuid not null references public.sites (id) on delete cascade,
  folder_id text not null check (char_length(folder_id) between 1 and 200),
  name text not null default '' check (char_length(name) <= 300),
  last_run_at timestamptz,
  last_error text,
  imported integer not null default 0,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (site_id, folder_id)
);
alter table public.draft_syncs enable row level security;

drop policy if exists "draft syncs read" on public.draft_syncs;
create policy "draft syncs read" on public.draft_syncs for select using (public.has_role(workspace_id, 'viewer'));
drop policy if exists "draft syncs add" on public.draft_syncs;
create policy "draft syncs add" on public.draft_syncs for insert with check (
  public.has_role(workspace_id, 'editor')
  and exists (select 1 from public.sites s where s.id = site_id and s.workspace_id = draft_syncs.workspace_id)
);
drop policy if exists "draft syncs delete" on public.draft_syncs;
create policy "draft syncs delete" on public.draft_syncs for delete using (public.has_role(workspace_id, 'editor'));
