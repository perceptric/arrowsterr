-- One knowledge graph per brand (docs/zippie-graph-plan.md): the things Arrowsterr knows about a brand and how they connect.
-- Zippie reads it (src/lib/zippieGraph.ts) and src/lib/graphServer.ts fills it. It's a map: scores, clicks and answers stay in
-- their own tables, and a thing points at its row. It can be deleted and rebuilt from those tables at any time.
-- Runs on its own from the app (README, Migrations run on their own). Safe to run twice.

create table if not exists public.graph_things (
  brand_id uuid not null references public.brands (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  key text not null,                         -- what makes it this thing, like competitor:northdesk.com. Never just a name when a site is known
  kind text not null check (kind in ('brand', 'competitor', 'product', 'buyer', 'topic', 'prompt', 'source', 'page', 'search', 'piece', 'knowledge', 'automation', 'report', 'connection')),
  name text not null,
  aliases text[] not null default '{}',      -- other names it goes by
  url text,
  ref text,                                  -- the table its live numbers are in
  ref_id text,
  data jsonb not null default '{}'::jsonb,
  added_at timestamptz not null default now(),
  primary key (brand_id, key)
);

create table if not exists public.graph_links (
  brand_id uuid not null references public.brands (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  from_key text not null,
  kind text not null,
  to_key text not null,
  how text not null check (how in ('row', 'address', 'name', 'ai')),  -- how we know: a saved id, the same address, the name, or an AI's guess
  times int not null default 1,
  seen_first date,
  seen_last date,
  data jsonb not null default '{}'::jsonb,
  primary key (brand_id, from_key, kind, to_key),
  foreign key (brand_id, from_key) references public.graph_things (brand_id, key) on delete cascade,
  foreign key (brand_id, to_key) references public.graph_things (brand_id, key) on delete cascade
);
create index if not exists graph_links_to_idx on public.graph_links (brand_id, to_key);

-- When each brand's graph was built, the counts read from its AI answers (so a refresh doesn't read every answer
-- again) and the short brief Zippie gets. Only the server reads it.
create table if not exists public.graph_builds (
  brand_id uuid primary key references public.brands (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  built_at timestamptz not null default now(),
  answers jsonb,
  answers_at timestamptz,
  brief text not null default ''
);

alter table public.graph_things enable row level security;
alter table public.graph_links enable row level security;
alter table public.graph_builds enable row level security; -- no policies: only the server
drop policy if exists "graph things read" on public.graph_things;
create policy "graph things read" on public.graph_things for select using (public.has_role(workspace_id, 'viewer'));
drop policy if exists "graph links read" on public.graph_links;
create policy "graph links read" on public.graph_links for select using (public.has_role(workspace_id, 'viewer'));

-- Swap in a brand's new graph, all of it or none. What's still there keeps the day it was first seen.
-- p_answers null keeps the saved counts.
create or replace function public.graph_save(p_brand uuid, p_things jsonb, p_links jsonb, p_brief text, p_answers jsonb default null)
returns void language plpgsql set search_path = public as $$
declare ws uuid;
begin
  -- One build at a time for a brand.
  perform pg_advisory_xact_lock(hashtextextended('graph:' || p_brand::text, 0));
  select workspace_id into ws from brands where id = p_brand;
  if ws is null then return; end if;

  insert into graph_things as t (brand_id, workspace_id, key, kind, name, aliases, url, ref, ref_id, data)
  select p_brand, ws, x.key, x.kind, x.name, coalesce(x.aliases, '{}'), x.url, x.ref, x.ref_id, coalesce(x.data, '{}'::jsonb)
  from jsonb_to_recordset(p_things) as x (key text, kind text, name text, aliases text[], url text, ref text, ref_id text, data jsonb)
  on conflict (brand_id, key) do update
    set kind = excluded.kind, name = excluded.name, aliases = excluded.aliases, url = excluded.url, ref = excluded.ref, ref_id = excluded.ref_id, data = excluded.data
    where (t.kind, t.name, t.aliases, t.url, t.ref, t.ref_id, t.data) is distinct from
          (excluded.kind, excluded.name, excluded.aliases, excluded.url, excluded.ref, excluded.ref_id, excluded.data);

  insert into graph_links as l (brand_id, workspace_id, from_key, kind, to_key, how, times, seen_first, seen_last, data)
  select p_brand, ws, x.from_key, x.kind, x.to_key, x.how, coalesce(x.times, 1), x.seen_first, x.seen_last, coalesce(x.data, '{}'::jsonb)
  from jsonb_to_recordset(p_links) as x (from_key text, kind text, to_key text, how text, times int, seen_first date, seen_last date, data jsonb)
  on conflict (brand_id, from_key, kind, to_key) do update
    set how = excluded.how, times = excluded.times, seen_first = least(l.seen_first, excluded.seen_first), seen_last = excluded.seen_last, data = excluded.data
    where (l.how, l.times, l.seen_last, l.data) is distinct from (excluded.how, excluded.times, excluded.seen_last, excluded.data)
       or excluded.seen_first < l.seen_first;

  delete from graph_links l where l.brand_id = p_brand and not exists (
    select 1 from jsonb_to_recordset(p_links) as x (from_key text, kind text, to_key text)
    where x.from_key = l.from_key and x.kind = l.kind and x.to_key = l.to_key);
  delete from graph_things t where t.brand_id = p_brand and not exists (
    select 1 from jsonb_to_recordset(p_things) as x (key text) where x.key = t.key);

  insert into graph_builds as b (brand_id, workspace_id, built_at, answers, answers_at, brief)
  values (p_brand, ws, now(), p_answers, case when p_answers is not null then now() end, coalesce(p_brief, ''))
  on conflict (brand_id) do update
    set built_at = now(), brief = excluded.brief,
        answers = coalesce(excluded.answers, b.answers), answers_at = coalesce(excluded.answers_at, b.answers_at);
end $$;

-- A brand's whole graph in one read, since the API hands back at most 1,000 rows at a time.
create or replace function public.graph_read(p_brand uuid, p_ws uuid) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'built_at', (select built_at from graph_builds where brand_id = p_brand and workspace_id = p_ws),
    'things', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'kind', kind, 'name', name, 'aliases', to_jsonb(aliases), 'url', url, 'ref', ref, 'ref_id', ref_id, 'data', data))
                        from graph_things where brand_id = p_brand and workspace_id = p_ws), '[]'::jsonb),
    'links', coalesce((select jsonb_agg(jsonb_build_object('from_key', from_key, 'kind', kind, 'to_key', to_key, 'how', how, 'times', times, 'seen_first', seen_first, 'seen_last', seen_last, 'data', data))
                       from graph_links where brand_id = p_brand and workspace_id = p_ws), '[]'::jsonb));
$$;

-- The brand's own products AI showed shoppers, for each prompt and AI.
create or replace function public.graph_cards(p_brand uuid, p_since date) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select prompt, engine, product_id, count(*)::int as n, min(day) as first, max(day) as last
    from shop_cards where brand_id = p_brand and day >= p_since and product_id is not null and verdict = 'matched'
    group by prompt, engine, product_id) x;
$$;

revoke execute on function public.graph_save(uuid, jsonb, jsonb, text, jsonb), public.graph_read(uuid, uuid), public.graph_cards(uuid, date) from public, anon, authenticated;
grant execute on function public.graph_save(uuid, jsonb, jsonb, text, jsonb), public.graph_read(uuid, uuid), public.graph_cards(uuid, date) to service_role;
