-- Each brand keeps its own Knowledge, chats, automations, team chat channels, Content plan and task count.
-- After 120_style_samples.sql. Safe to run twice; the worker runs it on its own (migrationsServer.ts).

-- ─────────────── Content plan ───────────────
-- Two brands can share a website (acme.com in the US and the UK), and each has its own plan. One site per brand is
-- still kept by the unique brand_id. A plan with no brand goes to the brand with that website.
alter table public.sites drop constraint if exists sites_workspace_id_domain_key;
update public.sites s set brand_id = b.id
  from (select distinct on (workspace_id, domain) id, workspace_id, domain from public.brands order by workspace_id, domain, created_at) b
  where s.brand_id is null and b.workspace_id = s.workspace_id and b.domain = s.domain
    and not exists (select 1 from public.sites o where o.brand_id = b.id)
    and s.id = (select min(x.id::text)::uuid from public.sites x where x.brand_id is null and x.workspace_id = s.workspace_id and x.domain = s.domain);

-- ─────────────── Knowledge ───────────────
-- brand_id is the brand a page is about. Null means every brand reads it. A page goes when its brand is deleted.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ask_knowledge' and column_name = 'brand_id') then
    alter table public.ask_knowledge add column brand_id uuid references public.brands (id) on delete cascade;
    -- Once: pages read from a brand's own website, and its writer persona, go to that brand. Every other page stays shared.
    update public.ask_knowledge k set brand_id = (
      select b.id from public.brands b
      where b.workspace_id = k.workspace_id and k.kind = 'url'
        and regexp_replace(lower(b.domain), '^www\.', '') = regexp_replace(regexp_replace(lower(k.source), '^https?://(www\.)?', ''), '[/?#:].*$', '')
      -- Two brands on one website: the page named after one goes to it.
      order by position(lower(b.name) in lower(k.name)) > 0 desc, b.created_at limit 1)
    where k.scope = 'workspace' and k.kind = 'url';
    update public.ask_knowledge k set brand_id = (
      select b.id from public.brands b where b.workspace_id = k.workspace_id and lower(k.name) = lower('Persona: ' || b.name || ' writer') order by b.created_at limit 1)
    where k.scope = 'workspace' and k.brand_id is null and k.name ilike 'Persona: % writer';
  end if;
end $$;
create index if not exists ask_knowledge_brand on public.ask_knowledge (workspace_id, brand_id);

-- ─────────────── Chats ───────────────
-- The brand a chat is about. Null: a chat about every brand, or from before chats had one.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ask_threads' and column_name = 'brand_id') then
    alter table public.ask_threads add column brand_id uuid references public.brands (id) on delete cascade;
    -- Once, from what each chat worked on: its pieces on one brand's plan, then its website fixes.
    update public.ask_threads t set brand_id = w.brand_id from (
      select p.thread_id, min(s.brand_id::text)::uuid as brand_id
      from public.ask_thread_pieces p join public.calendar_items i on i.id = p.item_id join public.sites s on s.id = i.site_id
      where s.brand_id is not null group by p.thread_id having count(distinct s.brand_id) = 1) w
    where w.thread_id = t.id;
    update public.ask_threads t set brand_id = w.brand_id from (
      select c.thread_id, min(x.brand_id::text)::uuid as brand_id
      from public.change_sets c join public.cms_connections x on x.id = c.connection_id
      where c.thread_id is not null and x.brand_id is not null group by c.thread_id having count(distinct x.brand_id) = 1) w
    where w.thread_id = t.id and t.brand_id is null;
    -- A workspace with one brand: its chats are about that brand.
    update public.ask_threads t set brand_id = b.brand_id from (
      select workspace_id, min(id::text)::uuid as brand_id from public.brands group by workspace_id having count(*) = 1) b
    where b.workspace_id = t.workspace_id and t.brand_id is null;
  end if;
end $$;
create index if not exists ask_threads_brand on public.ask_threads (workspace_id, brand_id, updated_at desc);

-- ─────────────── Automations ───────────────
-- Deleting a brand used to leave its automations running for every brand. They go with the brand now.
alter table public.zippie_tasks drop constraint if exists zippie_tasks_brand_id_fkey;
alter table public.zippie_tasks add constraint zippie_tasks_brand_id_fkey foreign key (brand_id) references public.brands (id) on delete cascade;

-- ─────────────── A brand is always in the same workspace ───────────────
-- Not run_brand_matches: that one also refuses rows with no brand.
create or replace function public.maybe_brand_matches() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.brand_id is not null and not exists (select 1 from public.brands where id = new.brand_id and workspace_id = new.workspace_id) then
    raise exception 'That brand is not in this workspace.';
  end if;
  return new;
end;
$$;
drop trigger if exists ask_knowledge_brand_matches on public.ask_knowledge;
create trigger ask_knowledge_brand_matches before insert or update of brand_id on public.ask_knowledge for each row execute function public.maybe_brand_matches();
drop trigger if exists ask_threads_brand_matches on public.ask_threads;
create trigger ask_threads_brand_matches before insert or update of brand_id on public.ask_threads for each row execute function public.maybe_brand_matches();
drop trigger if exists zippie_tasks_brand_matches on public.zippie_tasks;
create trigger zippie_tasks_brand_matches before insert or update of brand_id on public.zippie_tasks for each row execute function public.maybe_brand_matches();

-- ─────────────── Team chat and task limits ───────────────
-- Empty fields fall back to the workspace's row in integrations, like slack_channel. task_limit null: no limit of its own.
alter table public.brand_settings add column if not exists teams_webhook text;
alter table public.brand_settings add column if not exists discord_webhook text;
alter table public.brand_settings add column if not exists task_limit int check (task_limit > 0);

-- Tasks each brand used in the workspace's billing month. brand_usage (098) stays apart: it's what partners bill from.
create table if not exists public.brand_tasks (
  brand_id uuid not null references public.brands (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  period text not null,
  tasks int not null default 0,
  primary key (brand_id, period)
);
create index if not exists brand_tasks_ws on public.brand_tasks (workspace_id, period);
alter table public.brand_tasks enable row level security; -- no policies: only the server reads or writes it

-- Count tasks on a brand. False when they'd pass the brand's own limit, and then nothing is counted.
create or replace function public.take_brand_tasks(p_brand uuid, p_ws uuid, p_period text, p_n int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare used_now int; most int;
begin
  if not exists (select 1 from public.brands where id = p_brand and workspace_id = p_ws) then return true; end if;
  insert into public.brand_tasks (brand_id, workspace_id, period) values (p_brand, p_ws, p_period) on conflict (brand_id, period) do nothing;
  select tasks into used_now from public.brand_tasks where brand_id = p_brand and period = p_period for update;
  select task_limit into most from public.brand_settings where brand_id = p_brand;
  if most is not null and used_now + p_n > most then return false; end if;
  update public.brand_tasks set tasks = tasks + p_n where brand_id = p_brand and period = p_period;
  return true;
end;
$$;
create or replace function public.give_back_brand_tasks(p_brand uuid, p_period text, p_n int) returns void
language sql security definer set search_path = '' as $$
  update public.brand_tasks set tasks = greatest(0, tasks - p_n) where brand_id = p_brand and period = p_period;
$$;
revoke execute on function public.take_brand_tasks(uuid, uuid, text, int) from public, anon, authenticated;
revoke execute on function public.give_back_brand_tasks(uuid, text, int) from public, anon, authenticated;
