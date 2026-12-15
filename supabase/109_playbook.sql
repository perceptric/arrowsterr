-- Playbook lessons (src/lib/playbook.ts): two short emails a week, each with a Zippie prompt to run.
-- People can turn them off like the other notification emails. Run this once in Supabase → SQL Editor, after 108_visual_agent.sql.
-- They log to email_log as playbook:<lesson>, so nothing else is needed.

alter table public.notification_prefs add column if not exists playbook boolean not null default true; -- playbook lessons
