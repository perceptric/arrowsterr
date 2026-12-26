-- Writing style from sample articles (src/lib/styleSamples.ts): the articles a brand wants its writing to sound like.
-- Brand › Writing style edits them; the writer, Zippie and the MCP server read them through styleSamplesServer.ts.
-- A brand with no rows writes like the starter articles. The links a brand gave Tone of voice are carried over: their
-- text is empty until the app reads them. The worker runs this file on its own. Safe to run again.
--
-- Members read. Editors write.

create table if not exists public.style_samples (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  url text not null default '' check (length(url) <= 1000),
  title text not null default '' check (length(title) <= 200),
  author text not null default '' check (length(author) <= 60),
  text text not null default '' check (length(text) <= 20000),
  words integer not null default 0,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists style_samples_brand on public.style_samples (brand_id, created_at);
create index if not exists style_samples_ws on public.style_samples (workspace_id);
create unique index if not exists style_samples_url on public.style_samples (brand_id, url) where url <> '';

alter table public.style_samples enable row level security;
drop policy if exists "style samples read" on public.style_samples;
drop policy if exists "style samples add" on public.style_samples;
drop policy if exists "style samples edit" on public.style_samples;
drop policy if exists "style samples delete" on public.style_samples;
create policy "style samples read" on public.style_samples for select using (public.has_role(workspace_id, 'viewer'));
create policy "style samples add" on public.style_samples for insert with check (public.has_role(workspace_id, 'editor'));
create policy "style samples edit" on public.style_samples for update using (public.has_role(workspace_id, 'editor')) with check (public.has_role(workspace_id, 'editor'));
create policy "style samples delete" on public.style_samples for delete using (public.has_role(workspace_id, 'editor'));

-- The brand must live in the same workspace as the row (same check as runs).
drop trigger if exists style_samples_brand_matches on public.style_samples;
create trigger style_samples_brand_matches before insert or update on public.style_samples
  for each row execute function public.run_brand_matches();

-- Carry over what people chose for Tone of voice, once: their links, and writing they pasted themselves (with a
-- persona saved, that text may be pages the app picked on its own, so it stays where it is).
insert into public.style_samples (brand_id, workspace_id, url, title, text, words)
select * from (
  select v.brand_id, v.workspace_id, u, '', '', 0
  from public.brand_voices v cross join lateral unnest(v.sample_urls) u
  union all
  select v.brand_id, v.workspace_id, '', 'Pasted writing', left(v.sample_text, 16000), array_length(regexp_split_to_array(trim(left(v.sample_text, 16000)), '\s+'), 1)
  from public.brand_voices v
  where v.persona is null and char_length(v.sample_text) >= 900
) old
where not exists (select 1 from public.style_samples)
on conflict do nothing;
