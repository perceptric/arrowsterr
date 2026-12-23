-- Checks 117 on a throwaway Postgres 16. Load order: 117_check_setup.sql, supabase/109_content_projects.sql, this file.
-- Run from this folder: \i reads 117_one_status.sql twice, first as one transaction (as src/lib/migrations.ts runs it),
-- then again, to prove it is safe to run twice.
\set ON_ERROR_STOP 1
insert into workspaces values ('00000000-0000-0000-0000-000000000001'); insert into sites values ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001');
insert into auth.users values ('00000000-0000-0000-0000-000000000003','a@x.com');
insert into workspace_members values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','A@x.com','editor');
create function p(k text,s text,t text,o text default null) returns void language sql as $$ insert into calendar_items(workspace_id,site_id,keyword,status,task_status,owner,created_by) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',k,s,t,o,'00000000-0000-0000-0000-000000000003') $$;
select p('a','review','todo','a@x.com'); select p('b','planned','review'); select p('c','planned','blocked'); select p('d','writing','done'); select p('e','published','todo'); select p('f','brief','todo'); select p('g','writing','doing','gone@x.com');
-- h: a published card someone moved to doing. i: assignee and reviewer who then leave the team.
select p('h','published','todo'); update calendar_items set task_status='doing' where keyword='h';
insert into auth.users values ('00000000-0000-0000-0000-000000000004','left@x.com'), ('00000000-0000-0000-0000-000000000005','gone-reviewer@x.com');
insert into workspace_members select '00000000-0000-0000-0000-000000000001', id, email, 'editor' from auth.users where email in ('left@x.com','gone-reviewer@x.com');
insert into calendar_items(workspace_id,site_id,keyword,status,task_status,assignee_id,reviewer_id) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','i','writing','review','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000005');
delete from workspace_members where email in ('left@x.com','gone-reviewer@x.com');
-- Every piece here is at rank 'a0'. c is due after d, and the rest have no date.
update calendar_items set due_date='2027-02-01' where keyword='c'; update calendar_items set due_date='2027-01-01' where keyword='d';
select count(*) as pieces, count(distinct rank) as ranks_before from calendar_items;
create table before_run as select keyword, rev from calendar_items;
begin;
\i 117_one_status.sql
commit;
select c.keyword,status,task_status,owner,assignee_id is not null as has,reviewer_id is not null as has_reviewer,c.rev - b.rev as rev_up,task_at is not null as task_at
from calendar_items c join before_run b using (keyword) order by c.keyword;
\echo --- ranks: d, c, then the rest as they were added
select keyword,due_date,rank from calendar_items order by rank;
create table ranks_run as select keyword, rank from calendar_items;
update before_run b set rev = c.rev from calendar_items c where c.keyword = b.keyword;
\i 117_one_status.sql
select sum(c.rev - b.rev) as rev_up_on_second_run from calendar_items c join before_run b using (keyword);
select count(*) as ranks_changed_on_second_run from calendar_items c join ranks_run r using (keyword) where c.rank <> r.rank;
select count(*) as alerts from content_alerts;
\echo --- new pieces in one statement
insert into calendar_items(workspace_id,site_id,keyword) select '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','new ' || lpad(n::text,3,'0') from generate_series(1,500) n;
select count(*) as added, count(distinct rank) as ranks, min(rank) > (select max(rank) from ranks_run) as after_the_others, bool_and(rank ~ '^b[0-9]{16}1$') as shape_ok,
  array_agg(keyword order by rank) = array_agg(keyword order by keyword) as in_order from calendar_items where keyword like 'new %';
delete from calendar_items where keyword like 'new %';
\echo --- after
insert into writer_drafts(item_id,status) select id,'generating' from calendar_items where keyword='f';
select keyword,status,task_status from calendar_items where keyword='f';
update writer_drafts set status='failed',error='No pages'; select keyword,status,task_status,blocked_note from calendar_items where keyword='f';
update writer_drafts set status='generating'; update writer_drafts set status='ready'; select keyword,status,task_status,blocked_note from calendar_items where keyword='f';
update calendar_items set status='published' where keyword='f'; select keyword,status,task_status from calendar_items where keyword='f';
update calendar_items set status='review' where keyword='f'; select keyword,status,task_status from calendar_items where keyword='f';
update calendar_items set task_status='todo' where keyword='f'; select keyword,status,task_status from calendar_items where keyword='f';
insert into calendar_items(workspace_id,site_id,keyword,status) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','m','review'); select status,task_status from calendar_items where keyword='m';
update calendar_items set assignee_id='00000000-0000-0000-0000-000000000003' where keyword='m'; select owner from calendar_items where keyword='m';
update calendar_items set assignee_id=null, assigned_zippie=true where keyword='m'; select owner from calendar_items where keyword='m';
\echo --- owner set alone, as the old Calendar does
insert into calendar_items(workspace_id,site_id,keyword) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','j');
update calendar_items set owner='a@X.com' where keyword='j'; select 'matched' as step,owner,assignee_id is not null as has,assigned_zippie from calendar_items where keyword='j';
update calendar_items set owner='nobody@x.com' where keyword='j'; select 'unmatched' as step,owner,assignee_id is not null as has,assigned_zippie from calendar_items where keyword='j';
update calendar_items set owner=null, assigned_zippie=true where keyword='j';
update calendar_items set owner='nobody@x.com' where keyword='j'; select 'unmatched on Zippie' as step,owner,assignee_id is not null as has,assigned_zippie from calendar_items where keyword='j';
update calendar_items set owner='a@x.com' where keyword='j'; select 'matched on Zippie' as step,owner,assignee_id is not null as has,assigned_zippie from calendar_items where keyword='j';
update calendar_items set assignee_id=null, owner=null where keyword='j';
update calendar_items set owner='a@x.com', assigned_zippie=true where keyword='j'; select 'handed to Zippie in the same save' as step,owner,assignee_id is not null as has,assigned_zippie from calendar_items where keyword='j';
\echo --- owner or assignee on insert
insert into calendar_items(workspace_id,site_id,keyword,owner) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','k','a@x.com');
insert into calendar_items(workspace_id,site_id,keyword,assignee_id) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','l','00000000-0000-0000-0000-000000000003');
select keyword,owner,assignee_id is not null as has from calendar_items where keyword in ('k','l') order by keyword;
\echo --- a published card moved to doing
update calendar_items set task_status='doing' where keyword='e'; select keyword,status,task_status from calendar_items where keyword='e';
