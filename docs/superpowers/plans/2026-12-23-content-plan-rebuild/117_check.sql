-- Checks 117 on a throwaway Postgres 16. Load order: 117_check_setup.sql, supabase/109_content_projects.sql, this file.
-- Run from this folder: \i reads 117_one_status.sql twice, to prove it is safe to run twice.
\set ON_ERROR_STOP 1
insert into workspaces values ('00000000-0000-0000-0000-000000000001'); insert into sites values ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001');
insert into auth.users values ('00000000-0000-0000-0000-000000000003','a@x.com');
insert into workspace_members values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','A@x.com','editor');
create function p(k text,s text,t text,o text default null) returns void language sql as $$ insert into calendar_items(workspace_id,site_id,keyword,status,task_status,owner,created_by) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',k,s,t,o,'00000000-0000-0000-0000-000000000003') $$;
select p('a','review','todo','a@x.com'); select p('b','planned','review'); select p('c','planned','blocked'); select p('d','writing','done'); select p('e','published','todo'); select p('f','brief','todo'); select p('g','writing','doing','gone@x.com');
\i 117_one_status.sql
\i 117_one_status.sql
select keyword,status,task_status,owner,assignee_id is not null as has from calendar_items order by keyword;
select count(*) as alerts from content_alerts;
\echo --- after
insert into writer_drafts(item_id,status) select id,'generating' from calendar_items where keyword='f';
select keyword,status,task_status from calendar_items where keyword='f';
update writer_drafts set status='failed',error='No pages'; select keyword,status,task_status,blocked_note from calendar_items where keyword='f';
update writer_drafts set status='generating'; update writer_drafts set status='ready'; select keyword,status,task_status,blocked_note from calendar_items where keyword='f';
update calendar_items set status='published' where keyword='f'; select keyword,status,task_status from calendar_items where keyword='f';
update calendar_items set status='review' where keyword='f'; select keyword,status,task_status from calendar_items where keyword='f';
update calendar_items set task_status='todo' where keyword='f'; select keyword,status,task_status from calendar_items where keyword='f';
insert into calendar_items(workspace_id,site_id,keyword,status) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','h','review'); select status,task_status from calendar_items where keyword='h';
update calendar_items set assignee_id='00000000-0000-0000-0000-000000000003' where keyword='h'; select owner from calendar_items where keyword='h';
update calendar_items set assignee_id=null, assigned_zippie=true where keyword='h'; select owner from calendar_items where keyword='h';
