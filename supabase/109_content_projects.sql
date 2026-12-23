-- Content projects (docs/content-projects.md): the Content plan works like a project board.
-- Runs on its own from the app (README, Migrations run on their own). Safe to run twice.
--
-- calendar_items gains a task status (to do, doing, review, blocked, done), an assignee (a teammate or Zippie),
--   a reviewer, start date, priority, labels, the piece it waits on, a board rank, a blocked note, an approval and rev.
--   Every change bumps rev; the app saves with "where rev = the one I read", so a save never overwrites a change it
--   didn't see.
-- The writer moves pieces by itself: a brief or draft being written is Doing, a ready draft is Review, a failed one
--   is Blocked with the error as its note, and a published piece is Done.
-- content_comments, content_activity: a piece's comments and change history. Members read; editors comment.
--   The history is written only by triggers.
-- content_views: saved views of the Content plan (view, filters, grouping). Members read; editors save.
-- content_alerts: a person's alerts (assigned to you, mentioned, ready for review, blocked, late). Each person reads
--   and clears their own. Triggers and the daily late check write them.
-- content_clusters gains an owner, a launch date and a brief, so a cluster reads as a page.

alter table public.calendar_items add column if not exists task_status text not null default 'todo';
alter table public.calendar_items add column if not exists assignee_id uuid references auth.users (id) on delete set null;
alter table public.calendar_items add column if not exists assigned_zippie boolean not null default false;
alter table public.calendar_items add column if not exists reviewer_id uuid references auth.users (id) on delete set null;
alter table public.calendar_items add column if not exists start_date date;
alter table public.calendar_items add column if not exists priority text;
alter table public.calendar_items add column if not exists labels text[] not null default '{}';
alter table public.calendar_items add column if not exists waits_on uuid references public.calendar_items (id) on delete set null;
alter table public.calendar_items add column if not exists rank text not null default 'a0';
alter table public.calendar_items add column if not exists blocked_note text;
alter table public.calendar_items add column if not exists approved_at timestamptz;
alter table public.calendar_items add column if not exists approved_by uuid references auth.users (id) on delete set null;
alter table public.calendar_items add column if not exists rev int not null default 0;
alter table public.calendar_items add column if not exists task_at timestamptz;

do $$ begin
  alter table public.calendar_items add constraint calendar_items_task_status_check check (task_status in ('todo', 'doing', 'review', 'blocked', 'done'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.calendar_items add constraint calendar_items_priority_check check (priority is null or priority in ('high', 'medium', 'low'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.calendar_items add constraint calendar_items_one_assignee check (not (assigned_zippie and assignee_id is not null));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.calendar_items add constraint calendar_items_blocked_note_len check (blocked_note is null or char_length(blocked_note) <= 500);
exception when duplicate_object then null; end $$;

create index if not exists calendar_items_board_idx on public.calendar_items (site_id, task_status, rank);
create index if not exists calendar_items_assignee_idx on public.calendar_items (assignee_id) where assignee_id is not null;

-- Backfill once: where the writer stands today, then rank by due date. Only rows still at the defaults.
update public.calendar_items c set task_status = case
    when c.status = 'published' then 'done'
    when exists (select 1 from public.writer_drafts d where d.item_id = c.id and d.status = 'ready') then 'review'
    when exists (select 1 from public.writer_drafts d where d.item_id = c.id and d.status = 'failed') then 'blocked'
    when exists (select 1 from public.writer_drafts d where d.item_id = c.id and d.status = 'generating') then 'doing'
    when exists (select 1 from public.writer_briefs b where b.item_id = c.id and b.status = 'generating') then 'doing'
    when c.status in ('writing', 'brief') then 'doing'
    else 'todo' end,
  assigned_zippie = exists (select 1 from public.writer_briefs b where b.item_id = c.id) and c.owner is null
where c.task_at is null and c.rev = 0;
with r as (
  select id, 'a' || lpad(row_number() over (partition by site_id order by due_date nulls last, created_at)::text, 5, '0') as k
  from public.calendar_items where rank = 'a0'
)
update public.calendar_items c set rank = r.k from r where r.id = c.id;

-- Shape rules: the assignee and reviewer are members of the piece's workspace, a piece waits only on a piece of the
-- same site, and rev goes up on every change.
create or replace function public.calendar_item_shape() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null and not exists (select 1 from workspace_members m where m.workspace_id = new.workspace_id and m.user_id = new.assignee_id) then
    raise exception 'The assignee is not on this team.' using errcode = '23514';
  end if;
  if new.reviewer_id is not null and not exists (select 1 from workspace_members m where m.workspace_id = new.workspace_id and m.user_id = new.reviewer_id) then
    raise exception 'The reviewer is not on this team.' using errcode = '23514';
  end if;
  if new.waits_on is not null then
    if new.waits_on = new.id then raise exception 'A piece can''t wait on itself.' using errcode = '23514'; end if;
    if not exists (select 1 from calendar_items w where w.id = new.waits_on and w.site_id = new.site_id) then
      raise exception 'A piece can only wait on a piece of the same website.' using errcode = '23514';
    end if;
  end if;
  -- Published means done; a piece taken off Done goes back to the writer's own stage.
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    new.task_status := 'done';
  end if;
  if new.task_status <> 'blocked' then new.blocked_note := null; end if;
  if new.task_status <> 'done' and new.status <> 'published' then new.approved_at := null; new.approved_by := null; end if;
  if tg_op = 'UPDATE' then
    new.rev := old.rev + 1;
    if new.task_status is distinct from old.task_status then new.task_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists calendar_items_shape on public.calendar_items;
create trigger calendar_items_shape before insert or update on public.calendar_items for each row execute function public.calendar_item_shape();

-- ─────────────── comments, history, views, alerts ───────────────

create table if not exists public.content_comments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  item_id uuid not null references public.calendar_items (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null default auth.uid(),
  by_zippie boolean not null default false,
  body text not null check (char_length(body) between 1 and 4000),
  mentions uuid[] not null default '{}',
  mentions_zippie boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists content_comments_item_idx on public.content_comments (item_id, created_at);

create table if not exists public.content_activity (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  item_id uuid not null references public.calendar_items (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  kind text not null,                -- status, assignee, due, created, comment, approved
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index if not exists content_activity_item_idx on public.content_activity (item_id, at desc);

create table if not exists public.content_views (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  site_id uuid not null references public.sites (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  config jsonb not null default '{}',   -- { view, group, filters, sort }
  position int not null default 0,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists content_views_site_idx on public.content_views (site_id, position);

create table if not exists public.content_alerts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid references public.calendar_items (id) on delete cascade,
  kind text not null check (kind in ('assigned', 'mention', 'review', 'blocked', 'late')),
  text text not null,
  read_at timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists content_alerts_user_idx on public.content_alerts (user_id, created_at desc);
create unique index if not exists content_alerts_late_once on public.content_alerts (item_id, user_id, kind, ((created_at at time zone 'utc')::date)) where kind = 'late';

alter table public.content_comments enable row level security;
alter table public.content_activity enable row level security;
alter table public.content_views enable row level security;
alter table public.content_alerts enable row level security;

drop policy if exists "content comments read" on public.content_comments;
create policy "content comments read" on public.content_comments for select using (public.has_role(workspace_id, 'viewer'));
drop policy if exists "content comments add" on public.content_comments;
create policy "content comments add" on public.content_comments for insert with check (public.has_role(workspace_id, 'editor') and author_id = auth.uid() and not by_zippie);
drop policy if exists "content comments delete" on public.content_comments;
create policy "content comments delete" on public.content_comments for delete using (author_id = auth.uid());

drop policy if exists "content activity read" on public.content_activity;
create policy "content activity read" on public.content_activity for select using (public.has_role(workspace_id, 'viewer'));

drop policy if exists "content views read" on public.content_views;
create policy "content views read" on public.content_views for select using (public.has_role(workspace_id, 'viewer'));
drop policy if exists "content views add" on public.content_views;
create policy "content views add" on public.content_views for insert with check (public.has_role(workspace_id, 'editor'));
drop policy if exists "content views edit" on public.content_views;
create policy "content views edit" on public.content_views for update using (public.has_role(workspace_id, 'editor')) with check (public.has_role(workspace_id, 'editor'));
drop policy if exists "content views delete" on public.content_views;
create policy "content views delete" on public.content_views for delete using (public.has_role(workspace_id, 'editor'));

drop policy if exists "content alerts read" on public.content_alerts;
create policy "content alerts read" on public.content_alerts for select using (user_id = auth.uid());
drop policy if exists "content alerts clear" on public.content_alerts;
create policy "content alerts clear" on public.content_alerts for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- A comment's workspace is its piece's, whatever the client sent.
create or replace function public.content_comment_in() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select workspace_id into new.workspace_id from calendar_items where id = new.item_id;
  if new.workspace_id is null then raise exception 'Piece not found.' using errcode = '23503'; end if;
  new.mentions := array(select distinct m from unnest(new.mentions) m where exists (select 1 from workspace_members w where w.workspace_id = new.workspace_id and w.user_id = m));
  return new;
end $$;
drop trigger if exists content_comments_in on public.content_comments;
create trigger content_comments_in before insert on public.content_comments for each row execute function public.content_comment_in();

-- One alert for a person, never for the one who made the change.
create or replace function public.content_alert(p_ws uuid, p_user uuid, p_item uuid, p_kind text, p_text text) returns void
language sql security definer set search_path = public as $$
  insert into content_alerts (workspace_id, user_id, item_id, kind, text)
  select p_ws, p_user, p_item, p_kind, left(p_text, 300)
  where p_user is not null and p_user is distinct from auth.uid()
  on conflict do nothing;
$$;
revoke execute on function public.content_alert(uuid, uuid, uuid, text, text) from public, anon, authenticated;

create or replace function public.content_comment_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare m uuid; kw text;
begin
  select keyword into kw from calendar_items where id = new.item_id;
  insert into content_activity (workspace_id, item_id, actor_id, kind, detail)
  values (new.workspace_id, new.item_id, new.author_id, 'comment', jsonb_build_object('zippie', new.by_zippie));
  foreach m in array new.mentions loop
    perform content_alert(new.workspace_id, m, new.item_id, 'mention', 'You were mentioned on ' || kw);
  end loop;
  return new;
end $$;
drop trigger if exists content_comments_after on public.content_comments;
create trigger content_comments_after after insert on public.content_comments for each row execute function public.content_comment_after();

-- The history: who changed the status, assignee or due date, and alerts for the people it concerns.
create or replace function public.calendar_item_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare who uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    insert into content_activity (workspace_id, item_id, actor_id, kind, detail) values (new.workspace_id, new.id, who, 'created', '{}');
    return new;
  end if;
  if new.task_status is distinct from old.task_status then
    insert into content_activity (workspace_id, item_id, actor_id, kind, detail)
    values (new.workspace_id, new.id, who, 'status', jsonb_build_object('from', old.task_status, 'to', new.task_status, 'note', new.blocked_note));
    if new.task_status = 'review' then
      perform content_alert(new.workspace_id, coalesce(new.reviewer_id, new.assignee_id, new.created_by), new.id, 'review', new.keyword || ' is ready for review');
    elsif new.task_status = 'blocked' then
      perform content_alert(new.workspace_id, coalesce(new.reviewer_id, new.assignee_id, new.created_by), new.id, 'blocked', new.keyword || ' is blocked' || coalesce(': ' || new.blocked_note, ''));
    end if;
  end if;
  if new.assignee_id is distinct from old.assignee_id or new.assigned_zippie is distinct from old.assigned_zippie then
    insert into content_activity (workspace_id, item_id, actor_id, kind, detail)
    values (new.workspace_id, new.id, who, 'assignee', jsonb_build_object('to', new.assignee_id, 'zippie', new.assigned_zippie));
    if new.assignee_id is not null then
      perform content_alert(new.workspace_id, new.assignee_id, new.id, 'assigned', 'You were assigned ' || new.keyword);
    end if;
  end if;
  if new.due_date is distinct from old.due_date then
    insert into content_activity (workspace_id, item_id, actor_id, kind, detail)
    values (new.workspace_id, new.id, who, 'due', jsonb_build_object('from', old.due_date, 'to', new.due_date));
  end if;
  if new.approved_at is not null and old.approved_at is null then
    insert into content_activity (workspace_id, item_id, actor_id, kind, detail) values (new.workspace_id, new.id, who, 'approved', '{}');
  end if;
  return new;
end $$;
drop trigger if exists calendar_items_log on public.calendar_items;
create trigger calendar_items_log after insert or update on public.calendar_items for each row execute function public.calendar_item_log();

-- The writer moves its pieces: writing is Doing, a ready draft is Review, a failure is Blocked with its error.
-- A piece someone already marked Done stays there.
create or replace function public.writer_moves_item() returns trigger
language plpgsql security definer set search_path = public as $$
declare next text; note text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  next := case new.status when 'generating' then 'doing' when 'failed' then 'blocked' when 'ready' then (case when tg_table_name = 'writer_drafts' then 'review' else null end) else null end;
  if next is null then return new; end if;
  note := case when next = 'blocked' then left(coalesce(new.error, 'The writer stopped.'), 500) else null end;
  update calendar_items set task_status = next, blocked_note = note
  where id = new.item_id and task_status <> 'done' and task_status is distinct from next;
  return new;
end $$;
drop trigger if exists writer_briefs_move on public.writer_briefs;
create trigger writer_briefs_move after insert or update of status on public.writer_briefs for each row execute function public.writer_moves_item();
drop trigger if exists writer_drafts_move on public.writer_drafts;
create trigger writer_drafts_move after insert or update of status on public.writer_drafts for each row execute function public.writer_moves_item();

-- The daily late check (no AI): one alert a day for each late piece's assignee, or its creator when Zippie has it.
create or replace function public.content_late_check() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  for r in
    select id, workspace_id, keyword, due_date, coalesce(assignee_id, reviewer_id, created_by) as who
    from calendar_items
    where due_date < current_date and task_status not in ('done') and status <> 'published'
  loop
    insert into content_alerts (workspace_id, user_id, item_id, kind, text)
    select r.workspace_id, r.who, r.id, 'late', r.keyword || ' was due ' || to_char(r.due_date, 'Mon FMDD')
    where r.who is not null
    on conflict do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke execute on function public.content_late_check() from public, anon, authenticated;

-- Clusters as pages.
alter table public.content_clusters add column if not exists owner_id uuid references auth.users (id) on delete set null;
alter table public.content_clusters add column if not exists launch_on date;
alter table public.content_clusters add column if not exists brief text check (brief is null or char_length(brief) <= 20000);
