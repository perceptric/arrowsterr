-- One status and one owner for a Content plan piece (docs/content-plan-rebuild.md), its placeholder cover and its own rank.
-- Runs on its own from the app (README, Migrations run on their own). Safe to run twice, and safe with the old code.
-- `status` is the one the app reads. `task_status` follows it, and still carries 'blocked' (shown as Needs attention).

alter table public.calendar_items add column if not exists cover smallint;
do $$ begin
  alter table public.calendar_items add constraint calendar_items_cover_check check (cover is null or cover between 0 and 99);
exception when duplicate_object then null; end $$;
-- A new piece goes after the ones added before it: its rank is the time it was written, in microseconds. A card someone
-- dragged to the end of a column stays below it. clock_timestamp() moves on inside one statement, so pieces added
-- together differ. The keys follow src/lib/rank.ts.
alter table public.calendar_items alter column rank set default ('b' || lpad((extract(epoch from clock_timestamp()) * 1000000)::bigint::text, 16, '0') || '1');
create or replace function public.task_of_status(s text) returns text language sql immutable as
$$ select case s when 'published' then 'done' when 'review' then 'review' when 'writing' then 'doing' else 'todo' end $$;
-- Whichever of the two a writer changes, the other follows. Runs before calendar_items_shape (triggers go by name).
create or replace function public.calendar_item_one_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare status_moved boolean; task_moved boolean;
begin
  if tg_op = 'INSERT' then
    status_moved := new.status <> 'planned'; task_moved := new.task_status <> 'todo';
  else
    status_moved := new.status is distinct from old.status; task_moved := new.task_status is distinct from old.task_status;
  end if;
  if status_moved then
    if new.task_status <> 'blocked' or not task_moved then new.task_status := task_of_status(new.status); end if;
  elsif task_moved and new.status <> 'published' then
    new.status := case new.task_status
      when 'todo' then 'planned' when 'doing' then 'writing' when 'review' then 'review' when 'done' then 'review'
      else (case when new.status in ('planned', 'brief') then 'writing' else new.status end) end;
  end if;
  if new.status = 'published' then new.task_status := 'done'; end if;
  -- `owner` is the old email column and today's Calendar writes it alone. When both change, assignee_id wins.
  if tg_op = 'UPDATE' then
    if new.assignee_id is distinct from old.assignee_id then
      new.owner := (select m.email from workspace_members m where m.workspace_id = new.workspace_id and m.user_id = new.assignee_id limit 1);
    elsif new.owner is distinct from old.owner then
      -- A piece has one assignee: handing it to Zippie in the same save keeps the teammate off it.
      if new.assigned_zippie and not old.assigned_zippie then new.assignee_id := null;
      else
        new.assignee_id := (select m.user_id from workspace_members m where m.workspace_id = new.workspace_id and lower(m.email) = lower(new.owner) limit 1);
        if new.assignee_id is not null then new.assigned_zippie := false; end if;
      end if;
    end if;
  elsif new.assignee_id is null and not new.assigned_zippie then
    new.assignee_id := (select m.user_id from workspace_members m where m.workspace_id = new.workspace_id and lower(m.email) = lower(new.owner) limit 1);
  elsif new.owner is null then
    new.owner := (select m.email from workspace_members m where m.workspace_id = new.workspace_id and m.user_id = new.assignee_id limit 1);
  end if;
  return new;
end $$;
drop trigger if exists calendar_items_one_status on public.calendar_items;
create trigger calendar_items_one_status before insert or update on public.calendar_items for each row execute function public.calendar_item_one_status();
-- Backfill: the further along of the two wins. The log is off, so nobody gets an alert about it. Shape is off too:
-- it refuses any change to a piece whose assignee or reviewer has left the team, so rev and task_at are set here.
alter table public.calendar_items disable trigger calendar_items_log;
alter table public.calendar_items disable trigger calendar_items_one_status;
alter table public.calendar_items disable trigger calendar_items_shape;
update public.calendar_items c set status = n.status, task_status = n.task_status, rev = c.rev + 1,
  task_at = case when n.task_status <> c.task_status then now() else c.task_at end
from (
  select id,
    case when 'review' in (status, task_status) or task_status = 'done' then 'review'
         when status = 'writing' or task_status in ('doing', 'blocked') then 'writing' else 'planned' end as status,
    case when task_status in ('blocked', 'done') then task_status when 'review' in (status, task_status) then 'review'
         when status = 'writing' or task_status = 'doing' then 'doing' else 'todo' end as task_status
  from public.calendar_items
  where status <> 'published' and task_status <> task_of_status(status)
    and not (task_status = 'blocked' and status in ('writing', 'review')) and not (task_status = 'done' and status = 'review')
) n where n.id = c.id;
update public.calendar_items set task_status = 'done', blocked_note = null, rev = rev + 1, task_at = now()
where status = 'published' and task_status <> 'done';
update public.calendar_items c set assignee_id = m.user_id, rev = c.rev + 1 from public.workspace_members m
where m.workspace_id = c.workspace_id and lower(m.email) = lower(c.owner) and c.assignee_id is null and not c.assigned_zippie;
-- Pieces still at the old default share one rank, so nothing could go between them. They get one each, by due date.
update public.calendar_items c set rank = r.k, rev = c.rev + 1
from (
  select id, 'b' || lpad(row_number() over (partition by site_id order by due_date nulls last, created_at, id)::text, 16, '0') || '1' as k
  from public.calendar_items where rank = 'a0'
) r where r.id = c.id;
alter table public.calendar_items enable trigger calendar_items_shape;
alter table public.calendar_items enable trigger calendar_items_one_status;
alter table public.calendar_items enable trigger calendar_items_log;
